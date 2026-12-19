import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import type { JobTask } from '../../contracts/content.contracts.js';
import type {
  IngestTranscriptDto,
  JobsQueryDto,
  JobView,
  MaterialRef,
  SourceDetail,
} from '../../contracts/studio.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Material, Notebook, OutlineNode, ProcessingJob, Source } from '../entities.js';
import { keepsSourceStatus } from '../processing/processing-rules.js';
import { releaseExpiredJobs } from '../processing/processing.service.js';
import { ownedJob, ownedNode, ownedSource, templateOf } from './ownership.js';
import { assertJobMove, assertSourceMove } from './state-rules.js';
import { levelIndex, textSourceKind } from './template-rules.js';
import { cleanTranscript } from './text-rules.js';

const ACTIVE_JOB = In(['queued', 'claimed'] as const);

/**
 * Deja un trabajo en cola para el recurso, salvo que ya tenga uno activo (`queued` o
 * `claimed`; el índice único parcial lo garantiza también en la base). La tarea sale del
 * nivel de la plantilla; por omisión, `format_and_summarize`.
 */
export async function enqueueSummary(
  m: EntityManager,
  source: Source,
  task: JobTask = 'format_and_summarize',
): Promise<ProcessingJob> {
  const active = await m.findOne(ProcessingJob, { where: { sourceId: source.id, status: ACTIVE_JOB } });
  if (active) return active;
  return m.save(
    m.create(ProcessingJob, {
      materialId: source.materialId,
      sourceId: source.id,
      nodeId: source.nodeId,
      task,
      processor: 'claude_code',
      status: 'queued',
    }),
  );
}

/** Cancela el trabajo en cola del recurso (uno tomado por un procesador no se toca). */
export async function cancelQueuedJob(m: EntityManager, sourceId: string, reason: string): Promise<void> {
  await m.update(
    ProcessingJob,
    { sourceId, status: 'queued' },
    { status: 'cancelled', error: reason, finishedAt: new Date() },
  );
}

/**
 * Recursos y cola de trabajos. Una transcripción cargada (web o CLI) queda en `pending` con
 * su trabajo en cola; desde la fase 3 los toma Claude Code por MCP (`processing/`).
 */
@Injectable()
export class QueueService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Carga o reemplaza el texto de un nodo (transcripción, Markdown o texto, según lo que acepte
   * su nivel en la plantilla). Idempotente: el mismo texto no cambia nada.
   */
  ingestTranscript(ownerId: string, nodeId: string, dto: IngestTranscriptDto) {
    return this.dataSource.transaction(async (m) => {
      const { node, material } = await ownedNode(m, ownerId, nodeId);
      const template = await templateOf(m, material);
      const level = template.levels[levelIndex(template.levels, node.kind)];
      const kind = textSourceKind(level);
      if (!kind) {
        const accepting = template.levels.filter((l) => textSourceKind(l)).map((l) => l.plural.toLowerCase());
        throw rpcError(
          400,
          accepting.length
            ? `Los textos se cargan en ${accepting.join(' o ')}, no en ${level?.plural.toLowerCase() ?? 'este nodo'}.`
            : `La plantilla «${template.name}» no acepta textos en ningún nivel.`,
        );
      }
      const task = level?.tasks?.[0] ?? null;
      const text = kind === 'transcript' ? cleanTranscript(dto.text, dto.filename) : dto.text.trim();
      if (!text) throw rpcError(400, 'El texto quedó vacío después de limpiarlo.');
      const checksum = sha256(text);

      const existing = await m.findOne(Source, {
        where: { materialId: node.materialId, nodeId: node.id, kind },
        order: { createdAt: 'ASC' },
      });
      if (existing && existing.checksum === checksum && existing.status !== 'discarded') {
        const job = await m.findOne(ProcessingJob, { where: { sourceId: existing.id }, order: { createdAt: 'DESC' } });
        return { sourceId: existing.id, status: existing.status, jobId: job?.id ?? null, changed: false };
      }
      if (existing?.status === 'processing') {
        throw rpcError(409, 'Esta transcripción se está procesando; espera a que termine para reemplazarla.');
      }

      const source =
        existing ??
        m.create(Source, { materialId: node.materialId, nodeId: node.id, kind, channel: 'web', status: 'pending' });
      if (existing) assertSourceMove(existing.status, 'pending');
      Object.assign(source, {
        title: node.title,
        rawText: text,
        checksum,
        status: 'pending',
        statusReason: null,
        fetchedAt: new Date(),
      });
      const saved = await m.save(source);
      // Sin tarea en el nivel, el recurso queda guardado y pendiente, sin trabajo en cola.
      const job = task ? await enqueueSummary(m, saved, task) : null;
      return { sourceId: saved.id, status: saved.status, jobId: job?.id ?? null, changed: true };
    });
  }

  async getSource(ownerId: string, id: string): Promise<SourceDetail> {
    const source = await ownedSource(this.dataSource.manager, ownerId, id);
    return {
      id: source.id,
      title: source.title,
      status: source.status,
      statusReason: source.statusReason,
      rawText: source.rawText ?? '',
      updatedAt: source.updatedAt.toISOString(),
    };
  }

  /** Vuelve a dejar el recurso pendiente, con un trabajo nuevo en cola. */
  reprocess(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const source = await ownedSource(m, ownerId, id);
      if (source.status === 'processing') throw rpcError(409, 'Esta transcripción se está procesando.');
      assertSourceMove(source.status, 'pending');
      source.status = 'pending';
      source.statusReason = null;
      await m.save(source);
      const job = await enqueueSummary(m, source, await this.taskOf(m, source));
      return { sourceId: source.id, status: source.status, jobId: job.id };
    });
  }

  /** Marca el recurso como descartado (no se procesará) y cancela su trabajo en cola. */
  discard(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const source = await ownedSource(m, ownerId, id);
      assertSourceMove(source.status, 'discarded');
      source.status = 'discarded';
      source.statusReason = 'Descartado a mano';
      await m.save(source);
      await cancelQueuedJob(m, source.id, 'Recurso descartado');
      return { sourceId: source.id, status: source.status };
    });
  }

  async listJobs(ownerId: string, query: JobsQueryDto): Promise<JobView[]> {
    const m = this.dataSource.manager;
    const refs = await materialRefs(m, ownerId, query);
    if (refs.size === 0) return [];
    // Un trabajo tomado con el lease vencido vuelve a la cola antes de mostrarlo.
    await this.dataSource.transaction((tx) => releaseExpiredJobs(tx));
    const jobs = await m.find(ProcessingJob, {
      where: { materialId: In([...refs.keys()]), ...(query.status ? { status: query.status } : {}) },
      order: { createdAt: 'DESC' },
      take: 500,
    });
    const nodeIds = [...new Set(jobs.map((j) => j.nodeId).filter((id): id is string => id !== null))];
    const nodes = nodeIds.length ? await m.find(OutlineNode, { where: { id: In(nodeIds) } }) : [];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    return jobs.map((job) => {
      const node = job.nodeId ? nodeById.get(job.nodeId) : undefined;
      return {
        id: job.id,
        task: job.task,
        processor: job.processor,
        status: job.status,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        error: job.error,
        createdAt: job.createdAt.toISOString(),
        startedAt: job.startedAt?.toISOString() ?? null,
        finishedAt: job.finishedAt?.toISOString() ?? null,
        material: refs.get(job.materialId)!,
        node: node ? { id: node.id, number: node.number, title: node.title } : null,
        sourceId: job.sourceId,
      };
    });
  }

  /** Reintento manual de un trabajo fallido o cancelado: vuelve a la cola con los intentos en cero. */
  retryJob(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const job = await ownedJob(m, ownerId, id);
      assertJobMove(job.status, 'queued');
      if (job.sourceId && keepsSourceStatus(job.task)) {
        const active = await m.findOne(ProcessingJob, { where: { sourceId: job.sourceId, status: ACTIVE_JOB } });
        if (active) throw rpcError(409, 'El texto de ese capítulo ya tiene otro trabajo en cola.');
      } else if (job.sourceId) {
        const active = await m.findOne(ProcessingJob, { where: { sourceId: job.sourceId, status: ACTIVE_JOB } });
        if (active) throw rpcError(409, 'Esa transcripción ya tiene otro trabajo en cola.');
        const source = await m.findOneOrFail(Source, { where: { id: job.sourceId } });
        if (source.status !== 'pending') {
          assertSourceMove(source.status, 'pending');
          source.status = 'pending';
          source.statusReason = null;
          await m.save(source);
        }
      } else if (job.nodeId) {
        // Sin recurso (preguntas desde el texto escrito, D14): uno por capítulo.
        const active = await m.findOne(ProcessingJob, { where: { nodeId: job.nodeId, task: job.task, status: ACTIVE_JOB } });
        if (active) throw rpcError(409, 'Ese capítulo ya tiene este trabajo en cola.');
      }
      Object.assign(job, { status: 'queued', attempts: 0, error: null, lockedBy: null, leaseUntil: null, startedAt: null, finishedAt: null });
      await m.save(job);
      return { id: job.id, status: job.status };
    });
  }

  /** Tarea del nivel del nodo del recurso (por omisión, formatear y sintetizar). */
  private async taskOf(m: EntityManager, source: Source): Promise<JobTask> {
    const node = source.nodeId ? await m.findOne(OutlineNode, { where: { id: source.nodeId } }) : null;
    const material = await m.findOneByOrFail(Material, { id: source.materialId });
    const template = await templateOf(m, material);
    const level = node ? template.levels[levelIndex(template.levels, node.kind)] : undefined;
    return level?.tasks?.[0] ?? 'format_and_summarize';
  }

  /** Cancela un trabajo en cola. Su recurso queda descartado: ya no hay nada que lo procese. */
  cancelJob(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const job = await ownedJob(m, ownerId, id);
      assertJobMove(job.status, 'cancelled');
      Object.assign(job, { status: 'cancelled', error: 'Cancelado a mano', finishedAt: new Date() });
      await m.save(job);
      if (job.sourceId && !keepsSourceStatus(job.task)) {
        const source = await m.findOneOrFail(Source, { where: { id: job.sourceId } });
        if (source.status === 'pending') {
          source.status = 'discarded';
          source.statusReason = 'Trabajo cancelado';
          await m.save(source);
        }
      }
      return { id: job.id, status: job.status };
    });
  }
}

/** Materiales del dueño (filtrados por material o cuaderno) con el título de su cuaderno. */
export async function materialRefs(
  m: EntityManager,
  ownerId: string,
  filter: { materialId?: string; notebookId?: string },
): Promise<Map<string, MaterialRef>> {
  const materials = await m.find(Material, {
    where: {
      ownerId,
      ...(filter.materialId ? { id: filter.materialId } : {}),
      ...(filter.notebookId ? { notebookId: filter.notebookId } : {}),
    },
    select: { id: true, code: true, title: true, notebookId: true },
  });
  const notebooks = materials.length
    ? await m.find(Notebook, { where: { id: In([...new Set(materials.map((x) => x.notebookId))]) }, select: { id: true, title: true } })
    : [];
  const titles = new Map(notebooks.map((n) => [n.id, n.title]));
  return new Map(
    materials.map((x) => [
      x.id,
      { id: x.id, code: x.code, title: x.title, notebookId: x.notebookId, notebookTitle: titles.get(x.notebookId) ?? '' },
    ]),
  );
}
