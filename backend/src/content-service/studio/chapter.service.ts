import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, QueryFailedError } from 'typeorm';
import type {
  ChapterArtifactVersionView,
  ChapterArtifactView,
  ChapterDetail,
  ChapterEditableKind,
  ChapterNoteView,
  ChapterOriginalView,
} from '../../contracts/studio.contracts.js';
import { PERSONAL_KINDS, type PersonalKind } from '../../contracts/content.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact, Source } from '../entities.js';
import { artifactTitle, cleanArtifactMarkdown } from '../processing/processing-rules.js';
import { AttachmentService } from './attachment.service.js';
import { type ChapterAuthor, chapterSaveAction, noteCreationDates, originalSaveError } from './chapter-rules.js';
import { hasPageMarks, originalToMarkdown } from './original-rules.js';
import { carryTranslation, translationJson } from './translation-rules.js';
import { ownedNode, templateOf } from './ownership.js';
import { chapterReading } from './reading.service.js';
import { ReviewService } from './review.service.js';

const PG_UNIQUE_VIOLATION = '23505';

/**
 * El capítulo (un nodo de la estructura) como espacio de trabajo (D10): su detalle para la
 * página y la edición de la síntesis y la transcripción formateada. Las notas del capítulo
 * las guarda `NoteService` con el nodo como alcance.
 */
@Injectable()
export class ChapterService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly review: ReviewService,
    private readonly attachments: AttachmentService,
  ) {}

  async detail(ownerId: string, nodeId: string): Promise<ChapterDetail> {
    const m = this.dataSource.manager;
    const { node, material } = await ownedNode(m, ownerId, nodeId);
    const template = await templateOf(m, material);
    const current = await m.find(Artifact, {
      where: { nodeId: node.id, isCurrent: true, kind: In(['summary', 'formatted_transcript', 'guiding_questions', ...PERSONAL_KINDS]) },
    });
    const noteVersions = await m.find(Artifact, { where: { nodeId: node.id, kind: In([...PERSONAL_KINDS]) }, select: { kind: true, slug: true, createdAt: true } });
    const source = await m.findOne(Source, {
      where: { nodeId: node.id, kind: In(['transcript', 'markdown', 'text']) },
      order: { createdAt: 'ASC' },
    });

    const personal = (kind: PersonalKind): ChapterNoteView[] => {
      const createdAt = noteCreationDates(noteVersions.filter((v) => v.kind === kind));
      return current
        .filter((a) => a.kind === kind)
        .map((a) => ({
          slug: a.slug ?? '',
          title: a.title,
          contentMd: a.contentMd ?? '',
          version: a.version,
          createdAt: (createdAt.get(a.slug ?? '') ?? a.createdAt).toISOString(),
          updatedAt: a.createdAt.toISOString(),
        }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    };

    return {
      node: {
        id: node.id,
        number: node.number,
        title: node.title,
        kind: node.kind,
        label: template.levels.find((l) => l.kind === node.kind)?.label ?? node.kind,
      },
      material: { id: material.id, code: material.code, title: material.title },
      summary: artifactView(current.find((a) => a.kind === 'summary')),
      formattedTranscript: artifactView(current.find((a) => a.kind === 'formatted_transcript')),
      guidingQuestions: artifactView(current.find((a) => a.kind === 'guiding_questions')),
      notes: personal('note'),
      labs: personal('lab'),
      source: source ? { id: source.id, status: source.status } : null,
      attachments: await this.attachments.listForNode(m, node),
      reading: await chapterReading(m, node.id),
      pdf:
        node.pageStart !== null &&
        (await m.exists(Source, { where: { materialId: material.id, kind: 'pdf', nodeId: IsNull(), fileId: Not(IsNull()), status: Not('discarded') } }))
          ? { page: node.pageStart, pageEnd: node.pageEnd }
          : null,
    };
  }

  /**
   * «Usar el texto original» (D14): el texto cargado o extraído del PDF, en Markdown y sin
   * pasar por el modelo. No guarda nada: la persona lo revisa en el editor. Sirve aunque el
   * recurso se haya descartado, que es como se saca un capítulo de la cola.
   */
  async original(ownerId: string, nodeId: string): Promise<ChapterOriginalView> {
    const m = this.dataSource.manager;
    const { node } = await ownedNode(m, ownerId, nodeId);
    const source = await m.findOne(Source, {
      where: { nodeId: node.id, kind: In(['transcript', 'markdown', 'text']) },
      order: { createdAt: 'ASC' },
    });
    if (!source?.rawText?.trim()) throw rpcError(404, 'Este capítulo no tiene un texto original cargado.');
    return { contentMd: originalToMarkdown(source.rawText, node.title), fromPdf: hasPageMarks(source.rawText) };
  }

  /** Guarda la síntesis o la transcripción formateada editadas a mano (reglas en `chapterSaveAction`). */
  async saveArtifact(
    ownerId: string,
    nodeId: string,
    kind: ChapterEditableKind,
    contentMd: string,
    contentJson?: unknown,
    author: ChapterAuthor = 'user',
  ) {
    const text = cleanArtifactMarkdown(contentMd);
    const checksum = sha256(text);
    const { node } = await ownedNode(this.dataSource.manager, ownerId, nodeId);
    const found = await this.dataSource.manager.findOne(Artifact, { where: { nodeId: node.id, kind, isCurrent: true } });
    const action = chapterSaveAction(found, checksum);
    const rejected = author === 'original' ? originalSaveError(kind, action) : null;
    if (rejected) throw rpcError(rejected.statusCode, rejected.message);

    if (found && action === 'approveDraft') {
      const approved = await this.review.approve(ownerId, found.id, text, contentJson);
      return { id: approved.id, version: approved.version, action };
    }
    if (found && action === 'unchanged') return { id: found.id, version: found.version, action };

    try {
      return await this.dataSource.transaction(async (m) => {
        // Se vuelve a leer dentro de la transacción: otra pestaña pudo guardar mientras tanto.
        const current = await m.findOne(Artifact, { where: { nodeId: node.id, kind, isCurrent: true } });
        if ((current?.id ?? null) !== (found?.id ?? null)) {
          throw rpcError(409, 'El capítulo cambió mientras lo editabas. Recarga la página y vuelve a intentarlo.');
        }
        if (current) await m.update(Artifact, { id: current.id }, { isCurrent: false });
        const saved = await m.save(
          m.create(Artifact, {
            materialId: node.materialId,
            notebookId: null,
            nodeId: node.id,
            sourceId: current?.sourceId ?? null,
            jobId: null,
            kind,
            slug: current?.slug ?? node.slug,
            // La síntesis lleva el título del capítulo (como en la migración y en la cola).
            title: current?.title ?? (['summary', 'formatted_text', 'translation', 'synthesis', 'digest'].includes(kind) ? node.title : artifactTitle(undefined, text, node.title)),
            contentMd: text,
            contentJson: contentJson ?? carryTranslation(current?.contentJson ?? null, current?.contentMd ?? '', text),
            version: (current?.version ?? 0) + 1,
            isCurrent: true,
            reviewStatus: 'approved',
            generatedBy: author,
            sourceRefs: current?.sourceRefs ?? null,
            originPath: current?.originPath ?? null,
            checksum,
          }),
        );
        return { id: saved.id, version: saved.version, action };
      });
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string } | undefined)?.code === PG_UNIQUE_VIOLATION) {
        throw rpcError(409, 'El capítulo cambió mientras lo editabas. Recarga la página y vuelve a intentarlo.');
      }
      throw error;
    }
  }

  /** Historial de la síntesis o de la transcripción formateada (D10, iteración 3). */
  async versions(ownerId: string, nodeId: string, kind: ChapterEditableKind): Promise<ChapterArtifactVersionView[]> {
    const m = this.dataSource.manager;
    const { node } = await ownedNode(m, ownerId, nodeId);
    const rows = await m.find(Artifact, { where: { nodeId: node.id, kind }, order: { version: 'DESC' } });
    // Una traducción a medias todavía no es una versión.
    return rows.filter((a) => !translationJson(a.contentJson)?.segments).map(versionView);
  }

  /**
   * Restaura una versión: su contenido pasa a ser una versión nueva, aprobada y editada por la
   * persona; la que estaba vigente queda en el historial. Con un borrador pendiente responde
   * 409: primero se revisa (aprobarlo o descartarlo), para no aprobarlo sin querer.
   */
  async restore(ownerId: string, nodeId: string, kind: ChapterEditableKind, version: number) {
    const m = this.dataSource.manager;
    const { node } = await ownedNode(m, ownerId, nodeId);
    const target = await m.findOne(Artifact, { where: { nodeId: node.id, kind, version } });
    if (!target) throw rpcError(404, `No existe la versión ${version}.`);
    const current = await m.findOne(Artifact, { where: { nodeId: node.id, kind, isCurrent: true } });
    if (current?.reviewStatus === 'draft') {
      throw rpcError(409, 'Hay un borrador pendiente de revisión: apruébalo o descártalo antes de restaurar otra versión.');
    }
    if (translationJson(target.contentJson)?.segments) throw rpcError(409, 'Esa traducción quedó a medias: no se puede restaurar.');
    return this.saveArtifact(ownerId, nodeId, kind, target.contentMd ?? '', target.contentJson ?? undefined, target.generatedBy === 'original' ? 'original' : 'user');
  }
}

/** Historial: todas las versiones, de la más nueva a la más antigua. */
function versionView(a: Artifact): ChapterArtifactVersionView {
  return { ...(artifactView(a) as ChapterArtifactView), isCurrent: a.isCurrent };
}

export function artifactView(a: Artifact | undefined): ChapterArtifactView | null {
  if (!a) return null;
  return {
    id: a.id,
    title: a.title,
    contentMd: a.contentMd ?? '',
    version: a.version,
    reviewStatus: a.reviewStatus,
    generatedBy: a.generatedBy,
    updatedAt: a.createdAt.toISOString(),
  };
}
