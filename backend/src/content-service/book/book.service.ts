import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, Not } from 'typeorm';
import type {
  BookChapterDraft,
  BookConfirmResult,
  BookOutline,
  BookQueueResult,
  BookSourceRole,
  BookTaskState,
  BookView,
  ConfirmBookDto,
  GuidingQuestionsDto,
  ParsedToc,
  ParseTocDto,
  WorkerClaim,
  WorkerCompletePdf,
  RebuildBookDto,
  WorkerPage,
  WorkerPageImage,
} from '../../contracts/book.contracts.js';
import type { JobTask, SourceKind } from '../../contracts/content.contracts.js';
import type { ResolvedFile } from '../../contracts/studio.contracts.js';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact, Material, type MaterialTemplate, OutlineNode, ProcessingJob, Source, SourcePage, SourcePageImage, StoredFile } from '../entities.js';
import { leaseUntil } from '../processing/processing-rules.js';
import { releaseExpiredJobs, releaseJob } from '../processing/processing.service.js';
import { artifactView } from '../studio/chapter.service.js';
import { freeSlug } from '../studio/outline.service.js';
import { ownedMaterial, templateOf } from '../studio/ownership.js';
import { enqueueSummary } from '../studio/queue.service.js';
import { assertJobMove, assertSourceMove } from '../studio/state-rules.js';
import { levelIndex, textSourceKind } from '../studio/template-rules.js';
import { nodeSlug } from '../studio/text-rules.js';
import { chapterText, outlineErrors, outlineRequestText, type PageImageRef, parseBookToc, replaceBlockedMessage, type ReplaceBlocker, studyGuideText } from './book-rules.js';

const DEFAULT_LEASE_SECONDS = 900;
const WORKER_TASKS = ['extract_pdf_outline'] as const;
const NO_TEXT = 'El PDF no tiene texto extraíble (parece escaneado): requiere OCR, que todavía no está disponible.';
const ACTIVE = In(['queued', 'claimed'] as const);
const CHAPTER_TEXT_KINDS = In(['text', 'markdown', 'transcript'] as SourceKind[]);
const ROLE_TITLES: Record<BookSourceRole, string> = {
  study_guide: 'Guía de estudio',
  outline_request: 'Índice del libro (para Claude Code)',
};
const emptyResult = (): BookConfirmResult => ({
  removed: 0,
  parts: { created: 0, updated: 0 },
  chapters: { created: 0, updated: 0 },
  sources: { created: 0, updated: 0, unchanged: 0, kept: 0 },
  jobs: 0,
  studyGuide: false,
  warnings: [],
});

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
      const replacedStorageKeys: string[] = [];
      if (previous) {
        if (previous.status === 'processing') throw rpcError(409, 'El PDF anterior se está leyendo; espera a que termine para reemplazarlo.');
        await m.update(ProcessingJob, { sourceId: previous.id, status: 'queued' }, { status: 'cancelled', error: 'Se subió otro PDF.', finishedAt: new Date() });
        await m.delete(SourcePage, { sourceId: previous.id });
        replacedStorageKeys.push(...(await dropImages(m, previous.id)));
        const oldFileId = previous.fileId;
        await m.update(Source, { id: previous.id }, { status: 'discarded', statusReason: 'Reemplazado por otro PDF.', fileId: null });
        if (oldFileId) {
          const old = await m.findOne(StoredFile, { where: { id: oldFileId } });
          const stillUsed = await m.query(
            `SELECT 1 FROM "content"."attachments" WHERE "file_id" = $1 UNION ALL SELECT 1 FROM "content"."sources" WHERE "file_id" = $1 LIMIT 1`,
            [oldFileId],
          );
          if (old && stillUsed.length === 0) {
            replacedStorageKeys.push(old.storageKey);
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
      return { sourceId: source.id, jobId: job.id, replacedStorageKeys };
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
    const roles = pdf ? await roleSources(m, pdf.id) : new Map<BookSourceRole, Source>();
    const studyArtifact = await m.findOne(Artifact, { where: { materialId: material.id, kind: 'study_guide', nodeId: IsNull(), isCurrent: true } });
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
              images: await m.count(SourcePageImage, { where: { sourceId: pdf.id } }),
              extractedAt: pdf.metadata.extractedAt ?? null,
              warnings: pdf.metadata.warnings ?? [],
            }
          : null,
      job: job ? { id: job.id, status: job.status, attempts: job.attempts, maxAttempts: job.maxAttempts, error: job.error } : null,
      proposal: pdf?.metadata.outline ?? null,
      proposalBy: pdf?.metadata.outline ? (pdf.metadata.outlineBy ?? 'bookmarks') : null,
      outlineRequest: await lastTask(m, roles.get('outline_request')),
      studyGuide: { task: await lastTask(m, roles.get('study_guide')), artifact: artifactView(studyArtifact ?? undefined) },
      guidingQuestions: await this.questionsSummary(m, material.id, child),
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
   * se procesó no se toca. Los nodos que no vienen en la lista se conservan, salvo con `replace`:
   * ahí se borra antes toda la estructura (sirve para un índice mal importado), sin volver al PDF.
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

      if (dto.replace && !outline.chapters.length && !outline.parts.some((p) => p.chapters.length)) {
        throw rpcError(400, 'La estructura nueva no tiene capítulos.');
      }

      const result = emptyResult();
      if (dto.replace) result.removed = await this.clearOutline(m, material.id);
      const nodes = await m.find(OutlineNode, { where: { materialId: material.id } });
      const byKindNumber = new Map(nodes.map((n) => [`${n.kind}:${n.number}`, n]));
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

      const ctx = await this.chapterContext(m, material.id, pdf, kind, task);
      const chapterSource = (node: OutlineNode, draft: BookChapterDraft) => this.writeChapterSource(m, ctx, node, draft, result, false);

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
      // Iteración 2: la guía de estudio sale de la estructura confirmada (con los nodos que ya había).
      const guide = await this.writeStudyGuideSource(m, ctx, await currentOutline(m, material.id, top, child), dto.replace === true);
      result.studyGuide = guide === 'queued';
      return result;
    });
  }

  /**
   * Borra la estructura del material con los textos de sus capítulos y sus trabajos en cola. Esos
   * textos se vuelven a armar desde `source_pages`; lo demás no, así que se niega (409) si algún
   * nodo tiene algo propio: artefactos, adjuntos, lecturas, preguntas o un texto procesado o ajeno
   * al PDF. Los trabajos se bloquean primero para que nadie tome uno mientras se borra.
   */
  private async clearOutline(m: EntityManager, materialId: string): Promise<number> {
    await m.query(`SELECT "id" FROM "content"."processing_jobs" WHERE "material_id" = $1 ORDER BY "id" FOR UPDATE`, [materialId]);
    const blockers: ReplaceBlocker[] = await m.query(
      `SELECT * FROM (
         SELECT n."title", n."number", CASE
           WHEN EXISTS (SELECT 1 FROM "content"."processing_jobs" j WHERE j."node_id" = n."id" AND j."status" = 'claimed') THEN 'se está procesando'
           WHEN EXISTS (SELECT 1 FROM "content"."artifacts" a WHERE a."node_id" = n."id") THEN 'tiene artefactos o notas'
           WHEN EXISTS (SELECT 1 FROM "content"."attachments" t WHERE t."node_id" = n."id") THEN 'tiene adjuntos'
           WHEN n."read_at" IS NOT NULL
             OR EXISTS (SELECT 1 FROM "content"."reading_sessions" r WHERE r."node_id" = n."id") THEN 'tiene avance de lectura'
           WHEN EXISTS (SELECT 1 FROM "content"."questions" q WHERE q."node_id" = n."id")
             OR EXISTS (SELECT 1 FROM "content"."concepts" c WHERE c."node_id" = n."id") THEN 'tiene preguntas o conceptos'
           WHEN EXISTS (SELECT 1 FROM "content"."sources" s WHERE s."node_id" = n."id"
             AND (s."parent_source_id" IS NULL OR s."status" IN ('processing', 'processed', 'approved'))) THEN 'tiene un recurso procesado o cargado a mano'
         END AS "reason"
         FROM "content"."outline_nodes" n WHERE n."material_id" = $1
       ) x WHERE x."reason" IS NOT NULL ORDER BY x."number"`,
      [materialId],
    );
    const blocked = replaceBlockedMessage(blockers);
    if (blocked) throw rpcError(409, blocked);
    const ids = (await m.find(OutlineNode, { where: { materialId }, select: { id: true } })).map((n) => n.id);
    if (!ids.length) return 0;
    // Los trabajos de un recurso se van con él (FK en cascada); los demás del nodo, aparte.
    await m.delete(ProcessingJob, { nodeId: In(ids) });
    await m.delete(Source, { nodeId: In(ids) });
    await m.delete(OutlineNode, { id: In(ids) });
    return ids.length;
  }

  /**
   * Rearma el texto de capítulos ya confirmados desde las páginas (e imágenes) actuales del PDF y
   * los vuelve a poner en cola, **aunque ya se hayan procesado** (sus artefactos se conservan
   * hasta que el trabajo nuevo guarde una versión). Sin números, todos los capítulos con páginas.
   */
  rebuild(ownerId: string, materialId: string, dto: RebuildBookDto): Promise<BookConfirmResult> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const template = await templateOf(m, material);
      const { child } = bookLevels(template);
      const pdf = await extractedPdf(m, material.id);
      const kind = textSourceKind(template.levels[levelIndex(template.levels, child.kind)]) ?? 'text';
      const ctx = await this.chapterContext(m, material.id, pdf, kind, child.tasks?.[0] ?? null);
      const wanted = new Set(dto.chapters ?? []);
      const nodes = (await m.find(OutlineNode, { where: { materialId: material.id, kind: child.kind }, order: { number: 'ASC' } })).filter(
        (n) => n.pageStart !== null && n.pageEnd !== null && (wanted.size === 0 || wanted.has(n.number ?? -1)),
      );
      if (wanted.size && nodes.length < wanted.size) {
        const found = new Set(nodes.map((n) => n.number));
        throw rpcError(404, `No hay ${child.label.toLowerCase()} con páginas con el número: ${[...wanted].filter((n) => !found.has(n)).join(', ')}.`);
      }
      const result = emptyResult();
      for (const node of nodes) {
        const draft = { number: node.number ?? 0, title: node.title, pageStart: node.pageStart!, pageEnd: node.pageEnd! };
        await this.writeChapterSource(m, ctx, node, draft, result, true);
      }
      return result;
    });
  }

  /** Vuelve a leer el PDF con el worker (p. ej. para sacar sus imágenes); la estructura no cambia. */
  reextract(ownerId: string, materialId: string) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const pdf = await currentPdf(m, material.id);
      if (!pdf) throw rpcError(409, 'Primero sube el PDF del libro.');
      const active = await m.count(ProcessingJob, { where: { sourceId: pdf.id, status: In(['queued', 'claimed']) } });
      if (active) throw rpcError(409, 'El PDF ya se está leyendo.');
      assertSourceMove(pdf.status, 'pending');
      await m.update(Source, { id: pdf.id }, { status: 'pending', statusReason: null });
      const job = await m.save(
        m.create(ProcessingJob, { materialId: material.id, sourceId: pdf.id, nodeId: null, task: 'extract_pdf_outline', processor: 'worker_local', status: 'queued' }),
      );
      return { jobId: job.id };
    });
  }

  // ---------- Estudio del libro (iteración 2) ----------

  /** Vuelve a armar el texto de la guía de estudio desde la estructura y la pone en cola, aunque ya exista. */
  studyGuide(ownerId: string, materialId: string): Promise<BookQueueResult> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const { top, child } = bookLevels(await templateOf(m, material));
      const pdf = await extractedPdf(m, material.id);
      const ctx = await this.chapterContext(m, material.id, pdf, 'text', null);
      const outline = await currentOutline(m, material.id, top, child);
      const state = await this.writeStudyGuideSource(m, ctx, outline, true);
      if (state === 'empty') throw rpcError(409, 'Primero confirma la estructura del libro: la guía sale de sus capítulos.');
      if (state === 'busy') throw rpcError(409, 'La guía de estudio ya está en la cola o se está generando.');
      return { queued: 1, skipped: [] };
    });
  }

  /**
   * Pone en cola las preguntas guía (`generate_guiding_questions`) de capítulos que ya tienen su
   * texto procesado. Sin números, los que todavía no las tienen; con números, esos, aunque las
   * tengan. Un capítulo con un trabajo activo se salta: su traducción ya trae las preguntas.
   */
  guidingQuestions(ownerId: string, materialId: string, dto: GuidingQuestionsDto): Promise<BookQueueResult> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const { child } = bookLevels(await templateOf(m, material));
      const wanted = new Set(dto.chapters ?? []);
      const nodes = (await m.find(OutlineNode, { where: { materialId: material.id, kind: child.kind }, order: { number: 'ASC' } })).filter(
        (n) => wanted.size === 0 || wanted.has(n.number ?? -1),
      );
      if (wanted.size && nodes.length < wanted.size) {
        const found = new Set(nodes.map((n) => n.number));
        throw rpcError(404, `No hay ${child.label.toLowerCase()} con el número: ${[...wanted].filter((n) => !found.has(n)).join(', ')}.`);
      }
      const withQuestions = new Set(
        (await m.find(Artifact, { where: { materialId: material.id, kind: 'guiding_questions', isCurrent: true }, select: { nodeId: true } })).map(
          (a) => a.nodeId,
        ),
      );
      const result: BookQueueResult = { queued: 0, skipped: [] };
      const name = (n: OutlineNode) => `${child.label} ${n.number ?? '–'}`;
      for (const node of nodes) {
        if (wanted.size === 0 && withQuestions.has(node.id)) continue;
        const source = await m.findOne(Source, { where: { nodeId: node.id, kind: CHAPTER_TEXT_KINDS }, order: { createdAt: 'ASC' } });
        if (!source?.rawText?.trim()) {
          result.skipped.push(`${name(node)}: no tiene texto.`);
          continue;
        }
        if (await m.exists(ProcessingJob, { where: { sourceId: source.id, status: ACTIVE } })) {
          result.skipped.push(`${name(node)}: ya está en la cola.`);
          continue;
        }
        if (source.status !== 'processed' && source.status !== 'approved') {
          result.skipped.push(`${name(node)}: su texto todavía no se procesa (${source.status}).`);
          continue;
        }
        // El recurso conserva su estado: sigue traducido mientras se generan las preguntas guía.
        await enqueueSummary(m, source, 'generate_guiding_questions');
        result.queued++;
      }
      return result;
    });
  }

  /**
   * Pide a Claude Code que proponga el índice (D12-d, opción 2): un recurso con las primeras
   * páginas y el comienzo de las demás, y un trabajo `propose_book_outline`. La propuesta llega
   * por `aula_proponer_estructura` y se revisa y confirma como la de los bookmarks.
   */
  requestOutline(ownerId: string, materialId: string): Promise<{ jobId: string }> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const pdf = await extractedPdf(m, material.id);
      const existing = (await roleSources(m, pdf.id)).get('outline_request');
      if (existing && (await m.exists(ProcessingJob, { where: { sourceId: existing.id, status: ACTIVE } }))) {
        throw rpcError(409, 'Ya se le pidió el índice a Claude Code: está en la cola.');
      }
      const pages = await m.find(SourcePage, { where: { sourceId: pdf.id }, order: { page: 'ASC' } });
      const text = outlineRequestText(pages);
      const source = await saveRoleSource(m, material.id, pdf, 'outline_request', text, existing);
      const job = await enqueueSummary(m, source, 'propose_book_outline');
      return { jobId: job.id };
    });
  }

  /** Capítulos con texto, cuántos tienen preguntas guía vigentes y cuántos esperan un trabajo que las genera. */
  private async questionsSummary(m: EntityManager, materialId: string, child: TemplateLevel): Promise<BookView['guidingQuestions']> {
    const nodes = await m.find(OutlineNode, { where: { materialId, kind: child.kind }, select: { id: true } });
    if (!nodes.length) return { chapters: 0, withQuestions: 0, queued: 0 };
    const ids = nodes.map((n) => n.id);
    const chapters = await m.count(Source, { where: { nodeId: In(ids), kind: CHAPTER_TEXT_KINDS } });
    const withQuestions = await m.count(Artifact, { where: { nodeId: In(ids), kind: 'guiding_questions', isCurrent: true } });
    const tasks: JobTask[] = ['generate_guiding_questions', 'translate_book_chapter'];
    const queued = await m.count(ProcessingJob, { where: { nodeId: In(ids), status: ACTIVE, task: In(tasks) } });
    return { chapters, withQuestions, queued };
  }

  /**
   * Texto de la guía de estudio (recurso hijo del PDF, sin nodo) y su trabajo en cola. Sin
   * `force`, como un capítulo: si el texto no cambió o ya se procesó, no se toca.
   */
  private async writeStudyGuideSource(
    m: EntityManager,
    ctx: ChapterContext,
    outline: BookOutline,
    force: boolean,
  ): Promise<'queued' | 'unchanged' | 'kept' | 'busy' | 'empty'> {
    const text = studyGuideText(outline, ctx.pages);
    if (!text) return 'empty';
    const existing = (await roleSources(m, ctx.pdf.id)).get('study_guide');
    if (existing && (await m.exists(ProcessingJob, { where: { sourceId: existing.id, status: ACTIVE } }))) {
      // En cola: el trabajo leerá el texto nuevo al tomarlo. Tomado: no se cambia.
      if (existing.status === 'pending' && !force) {
        if (existing.checksum !== sha256(text)) await m.update(Source, { id: existing.id }, { rawText: text, checksum: sha256(text) });
        return 'unchanged';
      }
      return 'busy';
    }
    if (!force && existing && existing.status !== 'discarded' && existing.checksum === sha256(text) && existing.status !== 'failed') return 'unchanged';
    if (!force && existing && (existing.status === 'processed' || existing.status === 'approved')) return 'kept';
    const source = await saveRoleSource(m, ctx.materialId, ctx.pdf, 'study_guide', text, existing);
    await enqueueSummary(m, source, 'generate_study_guide');
    return 'queued';
  }

  /** Imagen de una página del PDF del libro, para que el gateway la sirva (404 si no es del dueño). */
  async resolveImage(ownerId: string, materialId: string, imageId: string): Promise<ResolvedFile> {
    const m = this.dataSource.manager;
    const material = await ownedMaterial(m, ownerId, materialId);
    const rows: { storage_key: string; filename: string }[] = await m.query(
      `SELECT f."storage_key", f."filename" FROM "content"."source_page_images" i
         JOIN "content"."sources" s ON s."id" = i."source_id"
         JOIN "content"."files" f ON f."id" = i."file_id"
        WHERE i."id" = $1 AND s."material_id" = $2`,
      [imageId, material.id],
    );
    if (!rows.length) throw rpcError(404, 'Imagen no encontrada.');
    return { storageKey: rows[0].storage_key, filename: rows[0].filename, inline: true };
  }

  /** Páginas e imágenes del PDF, y cómo se encola un capítulo. */
  private async chapterContext(m: EntityManager, materialId: string, pdf: Source, kind: SourceKind, task: JobTask | null): Promise<ChapterContext> {
    const pages = await m.find(SourcePage, { where: { sourceId: pdf.id }, order: { page: 'ASC' } });
    const images = (await m.find(SourcePageImage, { where: { sourceId: pdf.id } })).map((i) => ({
      page: i.page,
      position: i.position,
      url: bookImageUrl(materialId, i.id),
    }));
    return { materialId, pdf, pages, images, kind, task };
  }

  /**
   * El recurso de texto de un capítulo (hijo del PDF) y su trabajo en cola. Sin `force`, un
   * capítulo que ya se procesó conserva su texto (confirmar la estructura otra vez no lo pisa).
   */
  private async writeChapterSource(m: EntityManager, ctx: ChapterContext, node: OutlineNode, draft: BookChapterDraft, result: BookConfirmResult, force: boolean) {
    const inRange = (page: number) => page >= draft.pageStart && page <= draft.pageEnd;
    const text = chapterText(ctx.pages.filter((p) => inRange(p.page)), ctx.images.filter((i) => inRange(i.page)));
    if (!text) {
      result.warnings.push(`El capítulo ${draft.number} no tiene texto en sus páginas (${draft.pageStart}–${draft.pageEnd}).`);
      return;
    }
    const checksum = sha256(text);
    const existing = await m.findOne(Source, { where: { materialId: ctx.materialId, nodeId: node.id, kind: ctx.kind }, order: { createdAt: 'ASC' } });
    if (!force && existing && existing.checksum === checksum && existing.status !== 'discarded') {
      result.sources.unchanged++;
      return;
    }
    if (existing?.status === 'processing') {
      result.sources.kept++;
      result.warnings.push(`El capítulo ${draft.number} se está procesando: no se cambió su texto.`);
      return;
    }
    if (!force && existing && ['processed', 'approved'].includes(existing.status)) {
      result.sources.kept++;
      result.warnings.push(`El capítulo ${draft.number} ya se procesó: no se cambió su texto.`);
      return;
    }
    const source = existing ?? m.create(Source, { materialId: ctx.materialId, nodeId: node.id, kind: ctx.kind, channel: 'web', status: 'pending' });
    if (existing && existing.status !== 'pending') assertSourceMove(existing.status, 'pending');
    Object.assign(source, {
      parentSourceId: ctx.pdf.id,
      title: node.title,
      rawText: text,
      checksum,
      status: 'pending',
      statusReason: null,
      fetchedAt: new Date(),
    });
    const saved = await m.save(source);
    result.sources[existing ? 'updated' : 'created']++;
    if (ctx.task) {
      const before = await m.count(ProcessingJob, { where: { sourceId: saved.id, status: In(['queued', 'claimed']) } });
      await enqueueSummary(m, saved, ctx.task);
      if (!before) result.jobs++;
    }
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
      // Una lectura nueva reemplaza las imágenes de la anterior: el worker borra sus archivos.
      // Sus ids se guardan para reutilizarlos (las URL ya están en los textos y las traducciones).
      const previous = await m.find(SourcePageImage, { where: { sourceId: source.id } });
      if (previous.length) {
        const previousImageIds = { ...source.metadata.previousImageIds, ...imageIdsByPosition(previous) };
        await m.update(Source, { id: source.id }, { metadata: { ...source.metadata, previousImageIds } });
      }
      const staleStorageKeys = await dropImages(m, source.id);
      return {
        jobId: job.id,
        task: job.task,
        sourceId: source.id,
        materialId: job.materialId,
        storageKey: file.storageKey,
        filename: file.filename,
        staleStorageKeys,
      };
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

  /** Registra las imágenes que el worker ya guardó en el almacén (PNG), con el dueño del material. */
  savePageImages(jobId: string, workerId: string, images: WorkerPageImage[]) {
    return this.dataSource.transaction(async (m) => {
      const job = await claimedJob(m, jobId, workerId);
      const material = await m.findOneByOrFail(Material, { id: job.materialId });
      const { previousImageIds = {} } = (await m.findOneByOrFail(Source, { id: job.sourceId! })).metadata;
      for (const image of images) {
        await m.save(
          m.create(StoredFile, {
            id: image.fileId,
            ownerId: material.ownerId,
            storageKey: image.storageKey,
            filename: `p${image.page}-${image.position}.png`,
            contentType: 'image/png',
            sizeBytes: String(image.sizeBytes),
            sha256: null,
          }),
        );
        await m
          .createQueryBuilder()
          .insert()
          .into(SourcePageImage)
          .values({
            // El id de la lectura anterior, si la imagen ya existía (ver `previousImageIds`).
            ...(previousImageIds[imageKey(image)] ? { id: previousImageIds[imageKey(image)] } : {}),
            sourceId: job.sourceId!,
            page: image.page,
            position: image.position,
            fileId: image.fileId,
            width: image.width,
            height: image.height,
          })
          .orUpdate(['file_id', 'width', 'height'], ['source_id', 'page', 'position'])
          .execute();
      }
      await m.update(ProcessingJob, { id: job.id }, { leaseUntil: leaseUntil(new Date(), this.leaseSeconds) });
      return { saved: images.length };
    });
  }

  /** Cierra la extracción: guarda páginas, propuesta y avisos. Sin texto, falla sin reintentos (OCR). */
  completePdf(dto: WorkerCompletePdf) {
    return this.dataSource.transaction(async (m) => {
      const job = await claimedJob(m, dto.jobId, dto.workerId);
      const source = await m.findOneByOrFail(Source, { id: job.sourceId! });
      // Páginas de una lectura anterior más larga (no debería pasar: el archivo no cambia).
      await m.query(`DELETE FROM "content"."source_pages" WHERE "source_id" = $1 AND "page" > $2`, [source.id, dto.pageCount]);
      // Sin bookmarks se conserva el índice que ya había propuesto Claude Code (iteración 2).
      const keepProposal = !dto.outline && source.metadata.outlineBy === 'claude_code' && source.metadata.outline;
      source.metadata = {
        pageCount: dto.pageCount,
        textPages: dto.textPages,
        outline: keepProposal ? source.metadata.outline : dto.outline,
        outlineBy: keepProposal ? 'claude_code' : dto.outline ? 'bookmarks' : undefined,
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

/** Recursos hijos del PDF que no son capítulos (guía de estudio, pedido del índice), por su papel. */
async function roleSources(m: EntityManager, pdfId: string): Promise<Map<BookSourceRole, Source>> {
  const rows = await m.find(Source, { where: { parentSourceId: pdfId, nodeId: IsNull() }, order: { createdAt: 'ASC' } });
  const byRole = new Map<BookSourceRole, Source>();
  for (const row of rows) if (row.metadata.bookRole && !byRole.has(row.metadata.bookRole)) byRole.set(row.metadata.bookRole, row);
  return byRole;
}

/** Crea o actualiza el recurso de un papel con su texto, pendiente (listo para encolarlo). */
async function saveRoleSource(m: EntityManager, materialId: string, pdf: Source, role: BookSourceRole, text: string, existing?: Source): Promise<Source> {
  const source =
    existing ?? m.create(Source, { materialId, nodeId: null, parentSourceId: pdf.id, kind: 'text', channel: 'web', status: 'pending', metadata: { bookRole: role } });
  if (existing && existing.status !== 'pending') assertSourceMove(existing.status, 'pending');
  Object.assign(source, { title: ROLE_TITLES[role], rawText: text, checksum: sha256(text), status: 'pending', statusReason: null, fetchedAt: new Date() });
  return m.save(source);
}

/** El último trabajo de un recurso, como estado de una tarea del libro. */
async function lastTask(m: EntityManager, source: Source | undefined): Promise<BookTaskState | null> {
  if (!source) return null;
  const job = await m.findOne(ProcessingJob, { where: { sourceId: source.id }, order: { createdAt: 'DESC' } });
  return job ? { jobId: job.id, status: job.status, error: job.error } : null;
}

/** La URL con que el gateway sirve una imagen del libro (va dentro del texto del capítulo). */
export const bookImageUrl = (materialId: string, imageId: string) => `/api/materials/${materialId}/book/images/${imageId}`;

interface ChapterContext {
  materialId: string;
  pdf: Source;
  pages: SourcePage[];
  images: PageImageRef[];
  kind: SourceKind;
  task: JobTask | null;
}

const imageKey = (image: { page: number; position: number }) => `${image.page}:${image.position}`;

/** El id de cada imagen por `página:posición`, para que una lectura nueva del PDF lo reutilice. */
const imageIdsByPosition = (images: readonly SourcePageImage[]): Record<string, string> =>
  Object.fromEntries(images.map((i) => [imageKey(i), i.id]));

/** Borra las imágenes de una lectura del PDF y sus archivos; devuelve las claves para borrarlas del disco. */
async function dropImages(m: EntityManager, sourceId: string): Promise<string[]> {
  const images = await m.find(SourcePageImage, { where: { sourceId } });
  if (!images.length) return [];
  const fileIds = images.map((i) => i.fileId);
  await m.delete(SourcePageImage, { sourceId });
  const files = await m.find(StoredFile, { where: { id: In(fileIds) } });
  await m.delete(StoredFile, { id: In(fileIds) });
  return files.map((f) => f.storageKey);
}
