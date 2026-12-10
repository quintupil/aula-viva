import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, Not } from 'typeorm';
import type {
  BookChapterDraft,
  BookConfirmResult,
  BookOutline,
  BookView,
  ConfirmBookDto,
  ParsedToc,
  ParseTocDto,
  WorkerClaim,
  WorkerCompletePdf,
  WorkerPage,
} from '../../contracts/book.contracts.js';
import type { ResolvedFile } from '../../contracts/studio.contracts.js';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { type MaterialTemplate, OutlineNode, ProcessingJob, Source, SourcePage, StoredFile } from '../entities.js';
import { leaseUntil } from '../processing/processing-rules.js';
import { releaseExpiredJobs, releaseJob } from '../processing/processing.service.js';
import { freeSlug } from '../studio/outline.service.js';
import { ownedMaterial, templateOf } from '../studio/ownership.js';
import { enqueueSummary } from '../studio/queue.service.js';
import { assertJobMove, assertSourceMove } from '../studio/state-rules.js';
import { levelIndex, textSourceKind } from '../studio/template-rules.js';
import { nodeSlug } from '../studio/text-rules.js';
import { chapterText, outlineErrors, parseBookToc } from './book-rules.js';

const DEFAULT_LEASE_SECONDS = 900;
const WORKER_TASKS = ['extract_pdf_outline'] as const;
const NO_TEXT = 'El PDF no tiene texto extraíble (parece escaneado): requiere OCR, que todavía no está disponible.';

export interface AttachPdfPayload {
  fileId: string;
  storageKey: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

/** Niveles de un libro: el primero (parte) y el que acepta PDF (capítulo). */
function bookLevels(template: MaterialTemplate): { top: TemplateLevel | null; child: TemplateLevel } {
  const index = template.levels.findIndex((l) => l.sources?.includes('pdf'));
  if (index < 0) throw rpcError(400, `La plantilla «${template.name}» no acepta PDF en ningún nivel.`);
  return { top: index > 0 ? template.levels[0] : null, child: template.levels[index] };
}

/**
 * Libros en PDF (fase 4, doc/as-to-be/13-libros-pdf.md): el PDF del material, la extracción
 * que hace el worker (trabajos `worker_local`) y la estructura que la persona confirma.
 */
@Injectable()
export class BookService {
  private readonly leaseSeconds: number;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    config: ConfigService,
  ) {
    const seconds = Number(config.get('JOB_LEASE_SECONDS', DEFAULT_LEASE_SECONDS));
    this.leaseSeconds = Number.isFinite(seconds) && seconds >= 60 ? seconds : DEFAULT_LEASE_SECONDS;
  }

  /**
   * El PDF del libro (uno por material): guarda el archivo, crea su recurso `pdf` y encola la
   * extracción para el worker. Si ya tenía uno, lo reemplaza: el anterior queda descartado y
   * sin archivo, y se devuelve su `storageKey` para que el gateway lo borre del disco.
   */
  attachPdf(ownerId: string, materialId: string, file: AttachPdfPayload) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      bookLevels(await templateOf(m, material));
      const previous = await currentPdf(m, material.id);
      let replacedStorageKey: string | null = null;
      if (previous) {
        if (previous.status === 'processing') throw rpcError(409, 'El PDF anterior se está leyendo; espera a que termine para reemplazarlo.');
        await m.update(ProcessingJob, { sourceId: previous.id, status: 'queued' }, { status: 'cancelled', error: 'Se subió otro PDF.', finishedAt: new Date() });
        await m.delete(SourcePage, { sourceId: previous.id });
        const oldFileId = previous.fileId;
        await m.update(Source, { id: previous.id }, { status: 'discarded', statusReason: 'Reemplazado por otro PDF.', fileId: null });
        if (oldFileId) {
          const old = await m.findOne(StoredFile, { where: { id: oldFileId } });
          const stillUsed = await m.query(
            `SELECT 1 FROM "content"."attachments" WHERE "file_id" = $1 UNION ALL SELECT 1 FROM "content"."sources" WHERE "file_id" = $1 LIMIT 1`,
            [oldFileId],
          );
          if (old && stillUsed.length === 0) {
            replacedStorageKey = old.storageKey;
            await m.delete(StoredFile, { id: old.id });
          }
        }
      }
      await m.save(
        m.create(StoredFile, {
          id: file.fileId,
          ownerId,
          storageKey: file.storageKey,
          filename: file.filename.slice(0, 255),
          contentType: file.contentType,
          sizeBytes: String(file.sizeBytes),
          sha256: null,
        }),
      );
      const source = await m.save(
        m.create(Source, {
          materialId: material.id,
          nodeId: null,
          kind: 'pdf',
          channel: 'web',
          title: file.filename.slice(0, 300),
          fileId: file.fileId,
          status: 'pending',
          metadata: {},
          fetchedAt: new Date(),
        }),
      );
      const job = await m.save(
        m.create(ProcessingJob, {
          materialId: material.id,
          sourceId: source.id,
          nodeId: null,
          task: 'extract_pdf_outline',
          processor: 'worker_local',
          status: 'queued',
        }),
      );
      return { sourceId: source.id, jobId: job.id, replacedStorageKey };
    });
  }

  /** Estado del libro: su PDF, la extracción, la propuesta y la estructura que ya existe. */
  async view(ownerId: string, materialId: string): Promise<BookView> {
    const m = this.dataSource.manager;
    const material = await ownedMaterial(m, ownerId, materialId);
    const { top, child } = bookLevels(await templateOf(m, material));
    const pdf = await currentPdf(m, material.id);
    const file = pdf?.fileId ? await m.findOne(StoredFile, { where: { id: pdf.fileId } }) : null;
    const job = pdf ? await m.findOne(ProcessingJob, { where: { sourceId: pdf.id }, order: { createdAt: 'DESC' } }) : null;
    const labels = pdf ? await pageLabels(m, pdf.id) : [];
    return {
      materialId: material.id,
      levels: { top: top?.label ?? '', child: child.label },
      pdf:
        pdf && file
          ? {
              sourceId: pdf.id,
              fileId: file.id,
              filename: file.filename,
              sizeBytes: Number(file.sizeBytes),
              status: pdf.status,
              statusReason: pdf.statusReason,
              pageCount: pdf.metadata.pageCount ?? null,
              textPages: pdf.metadata.textPages ?? null,
              extractedAt: pdf.metadata.extractedAt ?? null,
              warnings: pdf.metadata.warnings ?? [],
            }
          : null,
      job: job ? { id: job.id, status: job.status, attempts: job.attempts, maxAttempts: job.maxAttempts, error: job.error } : null,
      proposal: pdf?.metadata.outline ?? null,
      current: await currentOutline(m, material.id, top, child),
      labels: labels.some((l) => l !== null) ? labels : [],
    };
  }

  /** Índice pegado (D12-d) → estructura, con las páginas impresas pasadas a páginas del archivo. */
  async parseToc(ownerId: string, materialId: string, dto: ParseTocDto): Promise<ParsedToc> {
    const m = this.dataSource.manager;
    const material = await ownedMaterial(m, ownerId, materialId);
    const pdf = await extractedPdf(m, material.id);
    const parsed = parseBookToc(dto.text, await pageLabels(m, pdf.id), pdf.metadata.pageCount ?? 0, dto.offset ?? 0);
    const total = parsed.outline.parts.reduce((n, p) => n + p.chapters.length, 0) + parsed.outline.chapters.length;
    if (total === 0) throw rpcError(400, 'No se reconoció ningún capítulo con página («3. Título ..... 45»).');
    return parsed;
  }

  /**
   * Confirma la estructura (D12-c): crea o actualiza las partes y los capítulos (se combinan por
   * número, como el temario pegado), les pone sus páginas y arma el texto de cada capítulo desde
   * `source_pages`, en un recurso hijo del PDF con su trabajo en cola. Un capítulo cuyo texto ya
   * se procesó no se toca. Los nodos que no vienen en la lista se conservan.
   */
  confirm(ownerId: string, materialId: string, dto: ConfirmBookDto): Promise<BookConfirmResult> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const template = await templateOf(m, material);
      const { top, child } = bookLevels(template);
      const pdf = await extractedPdf(m, material.id);
      const pageCount = pdf.metadata.pageCount ?? 0;
      const outline: BookOutline = { parts: dto.parts, chapters: dto.chapters };
      if (!top && outline.parts.length) throw rpcError(400, `La plantilla «${template.name}» no tiene un nivel para las partes.`);
      const errors = outlineErrors(outline, pageCount);
      if (errors.length) throw rpcError(400, errors.join(' '));

      const result: BookConfirmResult = {
        parts: { created: 0, updated: 0 },
        chapters: { created: 0, updated: 0 },
        sources: { created: 0, updated: 0, unchanged: 0, kept: 0 },
        jobs: 0,
        warnings: [],
      };
      const nodes = await m.find(OutlineNode, { where: { materialId: material.id } });
      const byKindNumber = new Map(nodes.map((n) => [`${n.kind}:${n.number}`, n]));
      const pages = await m.find(SourcePage, { where: { sourceId: pdf.id }, order: { page: 'ASC' } });
      const kind = textSourceKind(template.levels[levelIndex(template.levels, child.kind)]) ?? 'text';
      const task = child.tasks?.[0] ?? null;

      const upsertNode = async (
        level: TemplateLevel,
        number: number,
        title: string,
        parentId: string | null,
        pageStart: number,
        pageEnd: number,
      ): Promise<OutlineNode> => {
        const counter = level === child ? result.chapters : result.parts;
        const existing = byKindNumber.get(`${level.kind}:${number}`);
        if (existing) {
          Object.assign(existing, { title, parentId, pageStart, pageEnd });
          counter.updated++;
          return m.save(existing);
        }
        const slug = await freeSlug(m, material.id, level.kind, nodeSlug(number, title));
        const created = await m.save(
          m.create(OutlineNode, { materialId: material.id, parentId, kind: level.kind, number, title, slug, position: number, pageStart, pageEnd }),
        );
        byKindNumber.set(`${level.kind}:${number}`, created);
        counter.created++;
        return created;
      };

      const chapterSource = async (node: OutlineNode, draft: BookChapterDraft) => {
        const text = chapterText(pages.filter((p) => p.page >= draft.pageStart && p.page <= draft.pageEnd));
        if (!text) {
          result.warnings.push(`El capítulo ${draft.number} no tiene texto en sus páginas (${draft.pageStart}–${draft.pageEnd}).`);
          return;
        }
        const checksum = sha256(text);
        const existing = await m.findOne(Source, { where: { materialId: material.id, nodeId: node.id, kind }, order: { createdAt: 'ASC' } });
        if (existing && existing.checksum === checksum && existing.status !== 'discarded') {
          result.sources.unchanged++;
          return;
        }
        if (existing && ['processing', 'processed', 'approved'].includes(existing.status)) {
          result.sources.kept++;
          result.warnings.push(`El capítulo ${draft.number} ya se procesó: no se cambió su texto.`);
          return;
        }
        const source = existing ?? m.create(Source, { materialId: material.id, nodeId: node.id, kind, channel: 'web', status: 'pending' });
        if (existing) assertSourceMove(existing.status, 'pending');
        Object.assign(source, {
          parentSourceId: pdf.id,
          title: node.title,
          rawText: text,
          checksum,
          status: 'pending',
          statusReason: null,
          fetchedAt: new Date(),
        });
        const saved = await m.save(source);
        result.sources[existing ? 'updated' : 'created']++;
        if (task) {
          const before = await m.count(ProcessingJob, { where: { sourceId: saved.id, status: In(['queued', 'claimed']) } });
          await enqueueSummary(m, saved, task);
          if (!before) result.jobs++;
        }
      };

      for (const part of outline.parts) {
        const start = Math.min(...part.chapters.map((c) => c.pageStart));
        const end = Math.max(...part.chapters.map((c) => c.pageEnd));
        const partNode = await upsertNode(top!, part.number, part.title, null, start, end);
        for (const chapter of part.chapters) {
          const node = await upsertNode(child, chapter.number, chapter.title, partNode.id, chapter.pageStart, chapter.pageEnd);
          await chapterSource(node, chapter);
        }
      }
      for (const chapter of outline.chapters) {
        const node = await upsertNode(child, chapter.number, chapter.title, null, chapter.pageStart, chapter.pageEnd);
        await chapterSource(node, chapter);
      }
      return result;
    });
  }

  /** Archivo del PDF del libro, para que el gateway lo sirva (404 si no tiene). */
  async resolvePdf(ownerId: string, materialId: string): Promise<ResolvedFile> {
    const m = this.dataSource.manager;
    const material = await ownedMaterial(m, ownerId, materialId);
    const pdf = await currentPdf(m, material.id);
    const file = pdf?.fileId ? await m.findOne(StoredFile, { where: { id: pdf.fileId } }) : null;
    if (!file) throw rpcError(404, 'Este material no tiene PDF.');
    return { storageKey: file.storageKey, filename: file.filename, inline: true };
  }

  // ---------- Worker (TCP interno) ----------

  /** Toma el siguiente trabajo `worker_local` (con lease), o null si no hay. */
  claim(workerId: string): Promise<WorkerClaim | null> {
    return this.dataSource.transaction(async (m) => {
      await releaseExpiredJobs(m);
      const job = await m
        .createQueryBuilder(ProcessingJob, 'j')
        .where('j.status = :status', { status: 'queued' })
        .andWhere('j.processor = :processor', { processor: 'worker_local' })
        .andWhere('j.task IN (:...tasks)', { tasks: [...WORKER_TASKS] })
        .orderBy('j.priority', 'DESC')
        .addOrderBy('j.createdAt', 'ASC')
        .limit(1)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!job) return null;
      const source = job.sourceId ? await m.findOne(Source, { where: { id: job.sourceId } }) : null;
      const file = source?.fileId ? await m.findOne(StoredFile, { where: { id: source.fileId } }) : null;
      if (!source || !file) {
        Object.assign(job, { status: 'failed', error: 'El recurso no tiene archivo.', finishedAt: new Date() });
        await m.save(job);
        return null;
      }
      const now = new Date();
      assertJobMove(job.status, 'claimed');
      Object.assign(job, {
        status: 'claimed',
        attempts: job.attempts + 1,
        lockedBy: workerId.slice(0, 120),
        leaseUntil: leaseUntil(now, this.leaseSeconds),
        startedAt: now,
        finishedAt: null,
        error: null,
      });
      await m.save(job);
      assertSourceMove(source.status, 'processing');
      await m.update(Source, { id: source.id }, { status: 'processing', statusReason: null });
      return { jobId: job.id, task: job.task, sourceId: source.id, materialId: job.materialId, storageKey: file.storageKey, filename: file.filename };
    });
  }

  /** Guarda (o reemplaza) el texto de un lote de páginas y renueva el lease. */
  savePages(jobId: string, workerId: string, pages: WorkerPage[]) {
    return this.dataSource.transaction(async (m) => {
      const job = await claimedJob(m, jobId, workerId);
      if (pages.length) {
        await m
          .createQueryBuilder()
          .insert()
          .into(SourcePage)
          .values(pages.map((p) => ({ sourceId: job.sourceId!, page: p.page, label: p.label?.slice(0, 40) ?? null, text: p.text })))
          .orUpdate(['label', 'text'], ['source_id', 'page'])
          .execute();
      }
      await m.update(ProcessingJob, { id: job.id }, { leaseUntil: leaseUntil(new Date(), this.leaseSeconds) });
      return { saved: pages.length };
    });
  }

  /** Cierra la extracción: guarda páginas, propuesta y avisos. Sin texto, falla sin reintentos (OCR). */
  completePdf(dto: WorkerCompletePdf) {
    return this.dataSource.transaction(async (m) => {
      const job = await claimedJob(m, dto.jobId, dto.workerId);
      const source = await m.findOneByOrFail(Source, { id: job.sourceId! });
      // Páginas de una lectura anterior más larga (no debería pasar: el archivo no cambia).
      await m.query(`DELETE FROM "content"."source_pages" WHERE "source_id" = $1 AND "page" > $2`, [source.id, dto.pageCount]);
      source.metadata = {
        pageCount: dto.pageCount,
        textPages: dto.textPages,
        outline: dto.outline,
        warnings: dto.warnings,
        extractedAt: new Date().toISOString(),
      };
      const scanned = dto.textPages === 0;
      assertSourceMove(source.status, scanned ? 'failed' : 'processed');
      source.status = scanned ? 'failed' : 'processed';
      source.statusReason = scanned ? NO_TEXT : null;
      await m.save(source);
      Object.assign(job, {
        status: scanned ? 'failed' : 'completed',
        error: scanned ? NO_TEXT : null,
        lockedBy: null,
        leaseUntil: null,
        finishedAt: new Date(),
        ...(scanned ? { attempts: job.maxAttempts } : {}),
      });
      await m.save(job);
      return { status: job.status };
    });
  }

  /** El worker no pudo leer el PDF: a la cola o fallido según sus intentos. */
  fail(jobId: string, workerId: string, message: string) {
    return this.dataSource.transaction(async (m) => {
      const job = await claimedJob(m, jobId, workerId);
      return { status: await releaseJob(m, job, message.slice(0, 2000)) };
    });
  }
}

async function currentPdf(m: EntityManager, materialId: string): Promise<Source | null> {
  return m.findOne(Source, {
    where: { materialId, kind: 'pdf', nodeId: IsNull(), fileId: Not(IsNull()), status: Not('discarded') },
    order: { createdAt: 'DESC' },
  });
}

/** El PDF del material, ya leído por el worker (si no, 409 con el motivo). */
async function extractedPdf(m: EntityManager, materialId: string): Promise<Source> {
  const pdf = await currentPdf(m, materialId);
  if (!pdf) throw rpcError(409, 'Primero sube el PDF del libro.');
  if (pdf.status !== 'processed' && pdf.status !== 'approved') {
    throw rpcError(409, pdf.status === 'failed' ? (pdf.statusReason ?? 'No se pudo leer el PDF.') : 'El PDF todavía se está leyendo.');
  }
  return pdf;
}

/** Etiqueta impresa de cada página (`labels[0]` = página 1). */
async function pageLabels(m: EntityManager, sourceId: string): Promise<(string | null)[]> {
  const rows = await m.find(SourcePage, { where: { sourceId }, select: { page: true, label: true }, order: { page: 'ASC' } });
  const labels: (string | null)[] = [];
  for (const row of rows) labels[row.page - 1] = row.label;
  return Array.from(labels, (l) => l ?? null);
}

async function claimedJob(m: EntityManager, jobId: string, workerId: string): Promise<ProcessingJob> {
  const job = await m.findOne(ProcessingJob, { where: { id: jobId }, lock: { mode: 'pessimistic_write' } });
  if (!job || job.status !== 'claimed' || job.lockedBy !== workerId.slice(0, 120) || !job.sourceId) {
    throw rpcError(409, 'Ese trabajo ya no está tomado por este worker (venció el lease o se canceló).');
  }
  return job;
}

/** La estructura que ya existe, en la forma de la propuesta (solo los capítulos con páginas). */
async function currentOutline(m: EntityManager, materialId: string, top: TemplateLevel | null, child: TemplateLevel): Promise<BookOutline> {
  const nodes = await m.find(OutlineNode, { where: { materialId }, order: { number: 'ASC', position: 'ASC' } });
  const chapterOf = (n: OutlineNode): BookChapterDraft | null =>
    n.pageStart !== null && n.pageEnd !== null ? { number: n.number ?? 0, title: n.title, pageStart: n.pageStart, pageEnd: n.pageEnd } : null;
  const chapters = nodes.filter((n) => n.kind === child.kind);
  const parts = top
    ? nodes
        .filter((n) => n.kind === top.kind)
        .map((p) => ({
          number: p.number ?? 0,
          title: p.title,
          chapters: chapters
            .filter((c) => c.parentId === p.id)
            .map(chapterOf)
            .filter((c): c is BookChapterDraft => c !== null),
        }))
        .filter((p) => p.chapters.length)
    : [];
  const loose = chapters
    .filter((c) => !c.parentId)
    .map(chapterOf)
    .filter((c): c is BookChapterDraft => c !== null);
  return { parts, chapters: loose };
}

