import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, QueryFailedError } from 'typeorm';
import type {
  ChapterArtifactView,
  ChapterDetail,
  ChapterEditableKind,
  ChapterNoteView,
} from '../../contracts/studio.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact, Source } from '../entities.js';
import { artifactTitle, cleanArtifactMarkdown } from '../processing/processing-rules.js';
import { AttachmentService } from './attachment.service.js';
import { chapterSaveAction, noteCreationDates } from './chapter-rules.js';
import { ownedNode, templateOf } from './ownership.js';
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
      where: { nodeId: node.id, isCurrent: true, kind: In(['summary', 'formatted_transcript', 'note']) },
    });
    const noteVersions = await m.find(Artifact, { where: { nodeId: node.id, kind: 'note' }, select: { slug: true, createdAt: true } });
    const createdAt = noteCreationDates(noteVersions);
    const source = await m.findOne(Source, {
      where: { nodeId: node.id, kind: In(['transcript', 'markdown', 'text']) },
      order: { createdAt: 'ASC' },
    });

    const notes: ChapterNoteView[] = current
      .filter((a) => a.kind === 'note')
      .map((a) => ({
        slug: a.slug ?? '',
        title: a.title,
        contentMd: a.contentMd ?? '',
        version: a.version,
        createdAt: (createdAt.get(a.slug ?? '') ?? a.createdAt).toISOString(),
        updatedAt: a.createdAt.toISOString(),
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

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
      notes,
      source: source ? { id: source.id, status: source.status } : null,
      attachments: await this.attachments.listForNode(m, node.id),
    };
  }

  /** Guarda la síntesis o la transcripción formateada editadas a mano (reglas en `chapterSaveAction`). */
  async saveArtifact(ownerId: string, nodeId: string, kind: ChapterEditableKind, contentMd: string) {
    const text = cleanArtifactMarkdown(contentMd);
    const checksum = sha256(text);
    const { node } = await ownedNode(this.dataSource.manager, ownerId, nodeId);
    const found = await this.dataSource.manager.findOne(Artifact, { where: { nodeId: node.id, kind, isCurrent: true } });
    const action = chapterSaveAction(found, checksum);

    if (found && action === 'approveDraft') {
      const approved = await this.review.approve(ownerId, found.id, text);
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
            title: current?.title ?? (kind === 'summary' ? node.title : artifactTitle(undefined, text, node.title)),
            contentMd: text,
            contentJson: null,
            version: (current?.version ?? 0) + 1,
            isCurrent: true,
            reviewStatus: 'approved',
            generatedBy: 'user',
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
}

function artifactView(a: Artifact | undefined): ChapterArtifactView | null {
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
