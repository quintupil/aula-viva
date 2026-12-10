import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import type { IngestTranscriptDto, JobsQueryDto, JobView, SourceDetail } from '../../contracts/studio.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Notebook, OutlineNode, ProcessingJob, Source } from '../entities.js';
import { ownedJob, ownedNode, ownedSource } from './ownership.js';
import { assertJobMove, assertSourceMove } from './state-rules.js';
import { cleanTranscript } from './text-rules.js';

const ACTIVE_JOB = In(['queued', 'claimed'] as const);

/**
 * Deja un trabajo `format_and_summarize` en cola para el recurso, salvo que ya tenga uno
 * activo (`queued` o `claimed`; el índice único parcial lo garantiza también en la base).
 */
export async function enqueueSummary(m: EntityManager, source: Source): Promise<ProcessingJob> {
  const active = await m.findOne(ProcessingJob, { where: { sourceId: source.id, status: ACTIVE_JOB } });
  if (active) return active;
  return m.save(
    m.create(ProcessingJob, {
      notebookId: source.notebookId,
      sourceId: source.id,
      nodeId: source.nodeId,
      task: 'format_and_summarize',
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
 * su trabajo en cola; la fase 3 agrega quién los toma (Claude Code por MCP).
 */
@Injectable()
export class QueueService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Carga o reemplaza la transcripción de un capítulo. Idempotente: el mismo texto no cambia nada. */
  ingestTranscript(ownerId: string, nodeId: string, dto: IngestTranscriptDto) {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, nodeId);
      if (node.kind !== 'chapter') throw rpcError(400, 'Las transcripciones se cargan en un capítulo, no en una sección.');
      const text = cleanTranscript(dto.text, dto.filename);
      if (!text) throw rpcError(400, 'La transcripción quedó vacía después de limpiarla.');
      const checksum = sha256(text);

      const existing = await m.findOne(Source, {
        where: { notebookId: node.notebookId, nodeId: node.id, kind: 'transcript' },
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
        m.create(Source, { notebookId: node.notebookId, nodeId: node.id, kind: 'transcript', channel: 'web', status: 'pending' });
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
      const job = await enqueueSummary(m, saved);
      return { sourceId: saved.id, status: saved.status, jobId: job.id, changed: true };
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
      const job = await enqueueSummary(m, source);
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
    const notebooks = await m.find(Notebook, {
      where: query.notebookId ? { ownerId, id: query.notebookId } : { ownerId },
      select: { id: true, code: true, title: true },
    });
    if (notebooks.length === 0) return [];
    const jobs = await m.find(ProcessingJob, {
      where: { notebookId: In(notebooks.map((n) => n.id)), ...(query.status ? { status: query.status } : {}) },
      order: { createdAt: 'DESC' },
      take: 500,
    });
    const nodeIds = [...new Set(jobs.map((j) => j.nodeId).filter((id): id is string => id !== null))];
    const nodes = nodeIds.length ? await m.find(OutlineNode, { where: { id: In(nodeIds) } }) : [];
    const notebookById = new Map(notebooks.map((n) => [n.id, n]));
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    return jobs.map((job) => {
      const notebook = notebookById.get(job.notebookId)!;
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
        notebook: { id: notebook.id, code: notebook.code, title: notebook.title },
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
      if (job.sourceId) {
        const active = await m.findOne(ProcessingJob, { where: { sourceId: job.sourceId, status: ACTIVE_JOB } });
        if (active) throw rpcError(409, 'Esa transcripción ya tiene otro trabajo en cola.');
        const source = await m.findOneOrFail(Source, { where: { id: job.sourceId } });
        if (source.status !== 'pending') {
          assertSourceMove(source.status, 'pending');
          source.status = 'pending';
          source.statusReason = null;
          await m.save(source);
        }
      }
      Object.assign(job, { status: 'queued', attempts: 0, error: null, lockedBy: null, leaseUntil: null, startedAt: null, finishedAt: null });
      await m.save(job);
      return { id: job.id, status: job.status };
    });
  }

  /** Cancela un trabajo en cola. Su recurso queda descartado: ya no hay nada que lo procese. */
  cancelJob(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const job = await ownedJob(m, ownerId, id);
      assertJobMove(job.status, 'cancelled');
      Object.assign(job, { status: 'cancelled', error: 'Cancelado a mano', finishedAt: new Date() });
      await m.save(job);
      if (job.sourceId) {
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
