import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, LessThan } from 'typeorm';
import type { ReviewItem, ReviewQueryDto } from '../../contracts/studio.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact, Material, Notebook, OutlineNode, Source } from '../entities.js';
import { materialRefs } from './queue.service.js';
import { assertSourceMove } from './state-rules.js';
import { carryTranslation, translationJson } from './translation-rules.js';

/**
 * Revisión de lo generado: los artefactos en borrador (`draft`) se aprueban, con o sin
 * edición, o se descartan. Cuando todos los artefactos vigentes de un recurso quedan
 * aprobados, el recurso pasa a `approved`.
 */
@Injectable()
export class ReviewService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(ownerId: string, query: ReviewQueryDto = {}): Promise<ReviewItem[]> {
    const m = this.dataSource.manager;
    const refs = await materialRefs(m, ownerId, query);
    if (refs.size === 0) return [];
    const found = await m.find(Artifact, {
      where: { materialId: In([...refs.keys()]), reviewStatus: 'draft', isCurrent: true },
      order: { createdAt: 'ASC' },
    });
    // Una traducción que Claude Code todavía está haciendo no se revisa (D15).
    const drafts = found.filter((a) => !translationJson(a.contentJson)?.segments);
    const nodeIds = [...new Set(drafts.map((a) => a.nodeId).filter((id): id is string => id !== null))];
    const nodes = nodeIds.length ? await m.find(OutlineNode, { where: { id: In(nodeIds) } }) : [];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const replaced = await Promise.all(drafts.map((a) => previousVersion(m, a)));
    return drafts.map((a, i) => {
      const node = a.nodeId ? nodeById.get(a.nodeId) : undefined;
      const previous = replaced[i];
      return {
        id: a.id,
        kind: a.kind,
        title: a.title,
        version: a.version,
        generatedBy: a.generatedBy,
        contentMd: a.contentMd ?? '',
        createdAt: a.createdAt.toISOString(),
        material: a.materialId ? (refs.get(a.materialId) ?? null) : null,
        node: node ? { id: node.id, number: node.number, title: node.title } : null,
        replaces: previous ? { version: previous.version, generatedBy: previous.generatedBy } : null,
      };
    });
  }

  approve(ownerId: string, id: string, contentMd?: string, contentJson?: unknown) {
    return this.dataSource.transaction(async (m) => {
      const artifact = await this.ownedDraft(m, ownerId, id);
      if (translationJson(artifact.contentJson)?.segments) {
        throw rpcError(409, 'La traducción todavía se está haciendo: espera a que termine para aprobarla.');
      }
      let approved = artifact;
      if (contentMd !== undefined && contentMd !== artifact.contentMd) {
        // Editar = versión nueva; la generada queda en el historial.
        await m.update(Artifact, { id: artifact.id }, { isCurrent: false });
        approved = await m.save(
          m.create(Artifact, {
            materialId: artifact.materialId,
            notebookId: artifact.notebookId,
            nodeId: artifact.nodeId,
            sourceId: artifact.sourceId,
            jobId: artifact.jobId,
            kind: artifact.kind,
            slug: artifact.slug,
            title: artifact.title,
            contentMd,
            contentJson: contentJson ?? carryTranslation(artifact.contentJson, artifact.contentMd ?? '', contentMd),
            version: artifact.version + 1,
            isCurrent: true,
            reviewStatus: 'approved',
            generatedBy: 'user',
            sourceRefs: artifact.sourceRefs,
            originPath: artifact.originPath,
            checksum: sha256(contentMd),
          }),
        );
      } else {
        await m.update(Artifact, { id: artifact.id }, { reviewStatus: 'approved' });
      }
      await this.settleSource(m, artifact.sourceId);
      return { id: approved.id, version: approved.version };
    });
  }

  /** Descarta el borrador; si había una versión anterior, vuelve a ser la vigente. */
  discard(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const artifact = await this.ownedDraft(m, ownerId, id);
      await m.update(Artifact, { id: artifact.id }, { reviewStatus: 'discarded', isCurrent: false });
      const previous = await previousVersion(m, artifact);
      if (previous) {
        await m.update(Artifact, { id: previous.id }, { isCurrent: true });
      }
      await this.settleSource(m, artifact.sourceId);
      return { ok: true };
    });
  }

  private async ownedDraft(m: EntityManager, ownerId: string, id: string): Promise<Artifact> {
    const artifact = await m.findOne(Artifact, { where: { id } });
    const owned =
      artifact &&
      (artifact.materialId
        ? await m.exists(Material, { where: { id: artifact.materialId, ownerId } })
        : await m.exists(Notebook, { where: { id: artifact.notebookId ?? '', ownerId } }));
    if (!artifact || !owned) throw rpcError(404, 'No se encontró el artefacto.');
    if (!artifact.isCurrent || artifact.reviewStatus !== 'draft') {
      throw rpcError(409, 'Solo se revisa la versión vigente de un artefacto en borrador.');
    }
    return artifact;
  }

  /**
   * Cierra la revisión de una fuente procesada cuando ya no le quedan borradores vigentes:
   * queda aprobada si conserva algún artefacto aprobado; si se descartó todo, queda descartada
   * (desde ahí se puede reprocesar).
   */
  private async settleSource(m: EntityManager, sourceId: string | null) {
    if (!sourceId) return;
    const source = await m.findOne(Source, { where: { id: sourceId } });
    if (!source || source.status !== 'processed') return;
    const drafts = await m.count(Artifact, { where: { sourceId, isCurrent: true, reviewStatus: 'draft' } });
    if (drafts > 0) return;
    const approved = await m.count(Artifact, { where: { sourceId, isCurrent: true, reviewStatus: 'approved' } });
    const next = approved > 0 ? 'approved' : 'discarded';
    assertSourceMove(source.status, next);
    await m.update(
      Source,
      { id: source.id },
      { status: next, statusReason: next === 'discarded' ? 'Se descartó lo generado; usa Reprocesar para pedirlo otra vez.' : null },
    );
  }
}

/**
 * La versión anterior de un artefacto que no se descartó: la que vuelve a ser vigente si se
 * descarta el borrador, y la que el borrador reemplaza si se aprueba.
 */
async function previousVersion(m: EntityManager, artifact: Artifact): Promise<Artifact | null> {
  const previous = await m.findOne(Artifact, {
    where: {
      materialId: artifact.materialId ?? IsNull(),
      notebookId: artifact.notebookId ?? IsNull(),
      kind: artifact.kind,
      nodeId: artifact.nodeId ?? IsNull(),
      ...(artifact.nodeId ? {} : { slug: artifact.slug ?? IsNull() }),
      version: LessThan(artifact.version),
    },
    order: { version: 'DESC' },
  });
  return previous && previous.reviewStatus !== 'discarded' ? previous : null;
}
