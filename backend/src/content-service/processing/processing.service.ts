import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, LessThan } from 'typeorm';
import type { ArtifactKind, SourceKind, SourceStatus } from '../../contracts/content.contracts.js';
import type {
  ClaimedJobView,
  ClaimJobDto,
  CompletedJobView,
  CompleteJobDto,
  FailedJobView,
  FailJobDto,
  ListPendingQuery,
  PendingJobsView,
  ProposedOutlineView,
  ProposeOutlineDto,
  ReadPartDto,
  RenewLeaseDto,
  SaveArtifactDto,
  SavedArtifactView,
  TextPartView,
  TaskTemplate,
} from '../../contracts/processing.contracts.js';
import type { SavedQuestionsView, SaveQuestionsDto } from '../../contracts/study.contracts.js';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import { isNoOutlineWarning, outlineFromProposal } from '../book/book-rules.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact, Material, MaterialTemplate, Notebook, OutlineNode, ProcessingJob, Source } from '../entities.js';
import { ownedJob } from '../studio/ownership.js';
import { mergeTranslation, originalForJob } from '../studio/text.service.js';
import { markBlocks, parseSegments, ranges, splitBlocks, translationTarget, type TranslationBase, translationJson } from '../studio/translation-rules.js';
import { assertJobMove, assertSourceMove } from '../studio/state-rules.js';
import { bankContext, countJobDrafts, discardJobQuestions, saveJobQuestions } from '../study/question-bank.service.js';
import {
  appendBase,
  artifactTitle,
  assertOutputKind,
  cleanArtifactMarkdown,
  keepsSourceStatus,
  leaseUntil,
  splitText,
  missingOutputs,
  nodeLabel,
  nodePath,
  statusAfterFailure,
} from './processing-rules.js';
import { AGENT_TASKS, taskTemplate, translateTextTemplate, taskTemplates } from './task-catalog.js';

const DEFAULT_LEASE_SECONDS = 900;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const LEASE_EXPIRED = 'Venció el lease: el procesador no terminó a tiempo.';

/**
 * Procesamiento de la cola por un agente (fase 3, ADR-02 y ADR-03): Claude Code, por las
 * herramientas MCP del gateway, lista los trabajos en cola, toma uno (con lease), guarda sus
 * artefactos en borrador y lo completa o reporta un error. Las transiciones de estado son
 * las de `state-rules.ts`; los trabajos con el lease vencido vuelven a la cola (o fallan si
 * agotaron los intentos) la próxima vez que alguien mira la cola.
 */
@Injectable()
export class ProcessingService {
  private readonly logger = new Logger(ProcessingService.name);
  private readonly leaseSeconds: number;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    config: ConfigService,
  ) {
    const seconds = Number(config.get('JOB_LEASE_SECONDS', DEFAULT_LEASE_SECONDS));
    this.leaseSeconds = Number.isFinite(seconds) && seconds >= 60 ? seconds : DEFAULT_LEASE_SECONDS;
  }

  tasks(): readonly TaskTemplate[] {
    return taskTemplates();
  }

  listPending(ownerId: string, query: ListPendingQuery = {}): Promise<PendingJobsView> {
    return this.dataSource.transaction(async (m) => {
      await releaseExpiredJobs(m);
      const materials = await this.ownMaterials(m, ownerId, query.material);
      if (materials.length === 0) return { total: 0, jobs: [] };
      const where = {
        materialId: In(materials.map((x) => x.id)),
        status: 'queued' as const,
        processor: 'claude_code' as const,
        task: query.task ? query.task : In([...AGENT_TASKS]),
      };
      const limit = Math.min(Math.max(Math.trunc(query.limit ?? DEFAULT_LIMIT), 1), MAX_LIMIT);
      const [jobs, total] = await m.findAndCount(ProcessingJob, {
        where,
        order: { priority: 'DESC', createdAt: 'ASC' },
        take: limit,
      });
      const context = await this.contextFor(m, materials, jobs);
      const sources = await this.sourcesOf(m, jobs);
      return {
        total,
        jobs: jobs.map((job) => {
          const material = context.materials.get(job.materialId)!;
          return {
            jobId: job.id,
            task: job.task,
            taskLabel: taskTemplate(job.task)?.label ?? job.task,
            attempts: job.attempts,
            maxAttempts: job.maxAttempts,
            createdAt: job.createdAt.toISOString(),
            material: { code: material.code, title: material.title },
            notebook: context.notebooks.get(material.notebookId) ?? '',
            path: job.nodeId ? context.path(job.nodeId, material) : '',
            sourceTitle: job.sourceId ? (sources.get(job.sourceId)?.title ?? null) : null,
          };
        }),
      };
    });
  }

  /**
   * Toma un trabajo en cola (`FOR UPDATE SKIP LOCKED`): pasa a `claimed` con un lease y su
   * recurso a `processing`. Devuelve el texto, el contexto y la plantilla de la tarea.
   */
  claim(ownerId: string, dto: ClaimJobDto, lockedBy: string): Promise<ClaimedJobView> {
    return this.dataSource.transaction(async (m) => {
      await releaseExpiredJobs(m);
      const materials = await this.ownMaterials(m, ownerId, dto.material);
      if (dto.jobId) {
        const job = await ownedJob(m, ownerId, dto.jobId);
        if (job.status !== 'queued') throw rpcError(409, `Ese trabajo no está en cola (estado: ${job.status}).`);
        if (!taskTemplate(job.task)) throw rpcError(409, `La tarea ${job.task} todavía no la procesa un agente.`);
      }
      if (materials.length === 0) throw rpcError(404, 'No hay trabajos en cola con ese filtro.');

      const qb = m
        .createQueryBuilder(ProcessingJob, 'j')
        .where('j.materialId IN (:...ids)', { ids: materials.map((x) => x.id) })
        .andWhere('j.status = :status', { status: 'queued' })
        .andWhere('j.processor = :processor', { processor: 'claude_code' })
        .andWhere('j.task IN (:...tasks)', { tasks: dto.task ? [dto.task] : [...AGENT_TASKS] });
      if (dto.jobId) qb.andWhere('j.id = :id', { id: dto.jobId });
      const job = await qb
        .orderBy('j.priority', 'DESC')
        .addOrderBy('j.createdAt', 'ASC')
        .limit(1)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!job) {
        throw rpcError(dto.jobId ? 409 : 404, dto.jobId ? 'Otro procesador acaba de tomar ese trabajo.' : 'No hay trabajos en cola con ese filtro.');
      }
      const template = taskTemplate(job.task)!;

      const source = await jobText(m, job);
      if (!source?.rawText?.trim()) {
        // Sin texto no hay nada que procesar: el trabajo falla en vez de quedar dando vueltas.
        Object.assign(job, { status: 'failed', error: 'El recurso no tiene texto.', finishedAt: new Date() });
        await m.save(job);
        throw rpcError(409, 'El recurso de ese trabajo no tiene texto; el trabajo quedó fallido.');
      }

      const now = new Date();
      assertJobMove(job.status, 'claimed');
      Object.assign(job, {
        status: 'claimed',
        attempts: job.attempts + 1,
        lockedBy: lockedBy.slice(0, 120),
        leaseUntil: leaseUntil(now, this.leaseSeconds),
        startedAt: now,
        finishedAt: null,
        error: null,
        // El avance de un intento anterior ya no vale: sus borradores se descartaron.
        payload: { ...job.payload, progress: undefined },
      });
      await m.save(job);
      if (source.status !== null && !keepsSourceStatus(job.task)) {
        assertSourceMove(source.status, 'processing');
        await m.update(Source, { id: source.id }, { status: 'processing', statusReason: null });
      }

      const material = materials.find((x) => x.id === job.materialId)!;
      const template_ = await m.findOneByOrFail(MaterialTemplate, { id: material.templateId });
      const context = await this.contextFor(m, [material], [job]);
      const node = job.nodeId ? context.nodes.get(job.nodeId) : undefined;
      const siblings = node
        ? await m.find(OutlineNode, {
            where: { materialId: node.materialId, kind: node.kind, parentId: node.parentId ?? IsNull() },
            order: { position: 'ASC', number: 'ASC' },
            select: { id: true, number: true, title: true },
          })
        : [];
      return {
        job: {
          id: job.id,
          task: job.task,
          attempts: job.attempts,
          maxAttempts: job.maxAttempts,
          leaseUntil: job.leaseUntil!.toISOString(),
        },
        material: { code: material.code, title: material.title, template: template_.name },
        notebook: context.notebooks.get(material.notebookId) ?? '',
        node: node
          ? {
              id: node.id,
              level: nodeLabel(template_.levels, { kind: node.kind, number: null, title: node.title }),
              number: node.number,
              title: node.title,
              path: context.path(node.id, material),
              siblings: siblings.filter((s) => s.id !== node.id).map((s) => ({ number: s.number, title: s.title })),
            }
          : null,
        source: (() => {
          const parts = splitText(source.rawText);
          return { id: source.id, kind: source.kind, title: source.title, text: parts[0], characters: source.rawText.length, part: 1, parts: parts.length };
        })(),
        template: job.task === 'translate_text' ? translateTextTemplate(translationTarget(source.rawText)) : template,
        bank: job.task === 'generate_quiz' ? await bankContext(m, job) : null,
      };
    });
  }

  /**
   * Guarda un artefacto del trabajo en borrador. Si el trabajo ya había guardado uno del mismo
   * tipo, lo reemplaza; si no, crea la versión siguiente del artefacto del nodo y la anterior
   * deja de ser la vigente (descartar el borrador en la revisión la recupera).
   */
  saveArtifact(ownerId: string, dto: SaveArtifactDto): Promise<SavedArtifactView> {
    return this.dataSource.transaction(async (m) => {
      const job = await this.activeJob(m, ownerId, dto.jobId);
      const template = taskTemplate(job.task)!;
      assertOutputKind(template, dto.kind);
      if (job.task === 'translate_text') return this.saveTranslation(m, job, dto);
      let contentMd = cleanArtifactMarkdown(dto.contentMd);
      const node = job.nodeId ? await m.findOne(OutlineNode, { where: { id: job.nodeId } }) : null;
      const source = job.sourceId ? await m.findOne(Source, { where: { id: job.sourceId } }) : null;
      const fallback = node?.title ?? source?.title ?? template.label;
      // El título de una síntesis es el del capítulo (como en la migración); el del resto, su primer `# `.
      const title = dto.kind === 'summary' ? artifactTitle(dto.title, '', fallback) : artifactTitle(dto.title, contentMd, fallback);

      // Guardar es señal de vida: renueva el lease (un texto largo se guarda por partes).
      await m.update(ProcessingJob, { id: job.id }, { leaseUntil: leaseUntil(new Date(), this.leaseSeconds) });
      const own = await m.findOne(Artifact, { where: { jobId: job.id, kind: dto.kind, isCurrent: true, reviewStatus: 'draft' } });
      if (own) {
        const merged = dto.append ? cleanArtifactMarkdown(`${(own.contentMd ?? "").trimEnd()}\n\n${contentMd}`) : contentMd;
        await m.update(Artifact, { id: own.id }, { contentMd: merged, title: dto.append ? own.title : title, checksum: sha256(merged) });
        return { id: own.id, kind: own.kind, version: own.version, reviewStatus: 'draft', replaced: !dto.append, characters: merged.length };
      }

      const scope = { materialId: job.materialId, kind: dto.kind, nodeId: job.nodeId ?? IsNull() };
      // Agregar cuando el borrador de este trabajo ya se aprobó (o editó) en la web a mitad del
      // trabajo: la versión nueva parte de la vigente, para no perder las partes ya guardadas.
      if (dto.append) {
        const lastOfJob = await m.findOne(Artifact, { where: { jobId: job.id, kind: dto.kind }, order: { version: 'DESC' } });
        const current = lastOfJob ? await m.findOne(Artifact, { where: { ...scope, isCurrent: true } }) : null;
        const base = appendBase(current, lastOfJob);
        if (base) contentMd = cleanArtifactMarkdown(`${base.trimEnd()}\n\n${contentMd}`);
      }

      const last = await m.findOne(Artifact, { where: scope, order: { version: 'DESC' } });
      await m.update(Artifact, { ...scope, isCurrent: true }, { isCurrent: false });
      const saved = await m.save(
        m.create(Artifact, {
          materialId: job.materialId,
          notebookId: null,
          nodeId: job.nodeId,
          sourceId: job.sourceId,
          jobId: job.id,
          kind: dto.kind,
          slug: node?.slug ?? last?.slug ?? null,
          title,
          contentMd,
          contentJson: null,
          version: (last?.version ?? 0) + 1,
          isCurrent: true,
          reviewStatus: 'draft',
          generatedBy: 'claude_code',
          sourceRefs: null,
          originPath: null,
          checksum: sha256(contentMd),
        }),
      );
      return { id: saved.id, kind: saved.kind, version: saved.version, reviewStatus: 'draft', replaced: false, characters: contentMd.length };
    });
  }

  /**
   * `translate_text` (D15): la entrega son párrafos con su marca `[¶12]`. Se suman a los ya
   * guardados y el sistema arma el texto, copiando lo que no se traduce. Cada párrafo queda
   * calzado con el suyo del original.
   */
  private async saveTranslation(m: EntityManager, job: ProcessingJob, dto: SaveArtifactDto): Promise<SavedArtifactView> {
    const base = await baseText(m, job);
    if (!base) throw rpcError(409, 'El texto de ese trabajo ya no existe.');
    const { segments, errors, short } = parseSegments(cleanArtifactMarkdown(dto.contentMd), splitBlocks(base.rawText ?? ''));
    if (errors.length) throw rpcError(400, `No se guardó nada. Corrige y vuelve a llamar:\n- ${errors.slice(0, 30).join('\n- ')}`);

    const own = await m.findOne(Artifact, { where: { jobId: job.id, kind: 'translation', isCurrent: true, reviewStatus: 'draft' } });
    const origin: TranslationBase =
      job.payload.from === 'original' ? { from: 'original', sourceId: base.id } : { from: job.payload.from === 'formatted' ? 'formatted' : 'text', artifactId: base.id };
    const merged = mergeTranslation(base.rawText ?? '', own?.contentJson, origin, segments);
    const content = { contentMd: merged.contentMd, contentJson: merged.json, checksum: sha256(merged.contentMd) };
    await m.update(ProcessingJob, { id: job.id }, {
      leaseUntil: leaseUntil(new Date(), this.leaseSeconds),
      payload: { ...job.payload, progress: { done: merged.total - merged.missing.length, total: merged.total } } as object,
    });
    const notice = [
      merged.missing.length ? `Faltan ${merged.missing.length} párrafo(s): ${ranges(merged.missing)}.` : 'Están todos los párrafos: ya puedes completar el trabajo.',
      ...(short.length ? [`Revisa que no estén resumidos: ${ranges(short)} quedaron mucho más cortos que el original.`] : []),
    ].join(' ');
    if (own) {
      await m.update(Artifact, { id: own.id }, content as object);
      return { id: own.id, kind: 'translation', version: own.version, reviewStatus: 'draft', replaced: false, characters: merged.contentMd.length, notice };
    }
    const scope = { materialId: job.materialId, kind: 'translation' as const, nodeId: job.nodeId ?? IsNull() };
    const last = await m.findOne(Artifact, { where: scope, order: { version: 'DESC' } });
    await m.update(Artifact, { ...scope, isCurrent: true }, { isCurrent: false });
    const node = job.nodeId ? await m.findOne(OutlineNode, { where: { id: job.nodeId } }) : null;
    const saved = await m.save(
      m.create(Artifact, {
        ...content,
        materialId: job.materialId,
        notebookId: null,
        nodeId: job.nodeId,
        sourceId: null,
        jobId: job.id,
        kind: 'translation',
        slug: node?.slug ?? last?.slug ?? null,
        title: artifactTitle(dto.title, '', node?.title ?? base.title),
        version: (last?.version ?? 0) + 1,
        isCurrent: true,
        reviewStatus: 'draft',
        generatedBy: 'claude_code',
        sourceRefs: null,
        originPath: null,
      }),
    );
    return { id: saved.id, kind: 'translation', version: saved.version, reviewStatus: 'draft', replaced: false, characters: merged.contentMd.length, notice };
  }

  /** Comprueba que no falte ningún párrafo y guarda las filas con que se compara. */
  private async finishTranslation(m: EntityManager, job: ProcessingJob, draft: Artifact): Promise<void> {
    const base = await baseText(m, job);
    const json = translationJson(draft.contentJson);
    if (!base || !json?.segments) throw rpcError(409, 'La traducción de ese trabajo ya no está completa: vuelve a guardarla.');
    const merged = mergeTranslation(base.rawText ?? '', json, json.base, {});
    if (merged.missing.length) throw rpcError(409, `Faltan por traducir ${merged.missing.length} párrafo(s): ${ranges(merged.missing)}.`);
    await m.update(Artifact, { id: draft.id }, { contentMd: merged.contentMd, contentJson: { base: json.base, rows: merged.rows } as object, checksum: sha256(merged.contentMd) });
  }

  /** Cierra el trabajo si guardó todos los artefactos obligatorios; el recurso queda por revisar. */
  complete(ownerId: string, dto: CompleteJobDto): Promise<CompletedJobView> {
    return this.dataSource.transaction(async (m) => {
      const job = await this.activeJob(m, ownerId, dto.jobId);
      const template = taskTemplate(job.task)!;
      if (job.task === 'propose_book_outline' && job.payload.proposed !== true) {
        throw rpcError(409, 'Primero entrega la estructura con aula_proponer_estructura.');
      }
      if (job.task === 'generate_quiz' && (await countJobDrafts(m, job.id)) === 0) {
        throw rpcError(409, 'Primero guarda las preguntas con aula_guardar_preguntas.');
      }
      const artifacts = await m.find(Artifact, { where: { jobId: job.id, isCurrent: true, reviewStatus: 'draft' } });
      const missing = missingOutputs(template, artifacts.map((a) => a.kind));
      if (job.task === 'translate_text' && artifacts[0]) await this.finishTranslation(m, job, artifacts[0]);
      if (missing.length) {
        throw rpcError(409, `Faltan artefactos antes de completar el trabajo: ${missing.join(', ')}.`);
      }
      assertJobMove(job.status, 'completed');
      Object.assign(job, {
        status: 'completed',
        leaseUntil: null,
        finishedAt: new Date(),
        error: null,
        payload: { ...job.payload, ...(dto.summary?.trim() ? { summary: dto.summary.trim().slice(0, 2000) } : {}) },
      });
      await m.save(job);
      const touchesSource = job.sourceId !== null && !keepsSourceStatus(job.task);
      if (touchesSource) {
        const source = await m.findOneByOrFail(Source, { id: job.sourceId! });
        assertSourceMove(source.status, 'processed');
        await m.update(Source, { id: source.id }, { status: 'processed', statusReason: null });
      }
      const remaining = await m.count(ProcessingJob, {
        where: { materialId: job.materialId, task: job.task, status: 'queued' },
      });
      return {
        jobId: job.id,
        status: 'completed',
        sourceStatus: touchesSource ? 'processed' : null,
        artifacts: artifacts.map((a) => ({ id: a.id, kind: a.kind, version: a.version })),
        remaining,
      };
    });
  }

  /**
   * El agente no pudo terminar: se descartan sus borradores y el trabajo vuelve a la cola, o
   * queda fallido (con su recurso en error) si agotó los intentos.
   */
  fail(ownerId: string, dto: FailJobDto): Promise<FailedJobView> {
    return this.dataSource.transaction(async (m) => {
      const job = await ownedJob(m, ownerId, dto.jobId);
      if (job.status !== 'claimed') throw rpcError(409, `Ese trabajo no está tomado (estado: ${job.status}).`);
      const message = dto.message.trim().slice(0, 2000) || 'Error sin detalle';
      const status = await releaseJob(m, job, message);
      return { jobId: job.id, status, attempts: job.attempts, maxAttempts: job.maxAttempts };
    });
  }

  /**
   * `propose_book_outline` (fase 4, iteración 2): guarda la estructura que propone Claude Code en
   * el PDF del libro, como si viniera de sus bookmarks, para revisarla y confirmarla en la web.
   * Se puede volver a llamar (reemplaza la propuesta); después se completa el trabajo.
   */
  proposeOutline(ownerId: string, dto: ProposeOutlineDto): Promise<ProposedOutlineView> {
    return this.dataSource.transaction(async (m) => {
      const job = await this.activeJob(m, ownerId, dto.jobId);
      if (job.task !== 'propose_book_outline') throw rpcError(409, `Ese trabajo es de la tarea ${job.task}: no propone un índice.`);
      const source = job.sourceId ? await m.findOne(Source, { where: { id: job.sourceId } }) : null;
      const pdf = source?.parentSourceId ? await m.findOne(Source, { where: { id: source.parentSourceId } }) : null;
      if (!pdf || pdf.kind !== 'pdf') throw rpcError(409, 'El trabajo no está ligado al PDF de un libro.');
      const pageCount = pdf.metadata.pageCount ?? 0;
      const { outline, errors } = outlineFromProposal(dto.parts, dto.chapters, pageCount);
      if (errors.length) throw rpcError(400, errors.join(' '));

      const notes = (dto.warnings ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 20).map((w) => `Claude Code: ${w.slice(0, 500)}`);
      // Los avisos de una propuesta anterior y el de «sin índice» ya no valen.
      const extraction = (pdf.metadata.warnings ?? []).filter((w) => !w.startsWith('Claude Code: ') && !isNoOutlineWarning(w));
      pdf.metadata = { ...pdf.metadata, outline, outlineBy: 'claude_code', warnings: [...extraction, ...notes] };
      await m.save(pdf);
      job.payload = { ...job.payload, proposed: true };
      job.leaseUntil = leaseUntil(new Date(), this.leaseSeconds);
      await m.save(job);
      const chapters = [...outline.parts.flatMap((p) => p.chapters), ...outline.chapters];
      return {
        jobId: job.id,
        parts: outline.parts.length,
        chapters: chapters.length,
        ranges: chapters.map(({ number, title, pageStart, pageEnd }) => ({ number, title, pageStart, pageEnd })),
        warnings: notes,
      };
    });
  }

  /**
   * `generate_quiz` (fase 6, iteración 1): guarda conceptos y preguntas en borrador. Se puede
   * llamar varias veces (suma preguntas) o con `replace` (reemplaza las de este trabajo).
   */
  saveQuestions(ownerId: string, dto: SaveQuestionsDto): Promise<SavedQuestionsView> {
    return this.dataSource.transaction(async (m) => {
      const job = await this.activeJob(m, ownerId, dto.jobId);
      if (job.task !== 'generate_quiz') throw rpcError(409, `Ese trabajo es de la tarea ${job.task}: no guarda preguntas.`);
      job.leaseUntil = leaseUntil(new Date(), this.leaseSeconds);
      await m.save(job);
      return saveJobQuestions(m, job, dto);
    });
  }

  /** Otra parte del texto de un trabajo tomado (la 1 llega con el trabajo); renueva el lease. */
  readPart(ownerId: string, dto: ReadPartDto): Promise<TextPartView> {
    return this.dataSource.transaction(async (m) => {
      const job = await this.activeJob(m, ownerId, dto.jobId);
      const source = await jobText(m, job);
      const parts = splitText(source?.rawText ?? '');
      if (!Number.isInteger(dto.part) || dto.part < 1 || dto.part > parts.length) {
        throw rpcError(400, `El texto tiene ${parts.length} parte(s); pide un número del 1 al ${parts.length}.`);
      }
      job.leaseUntil = leaseUntil(new Date(), this.leaseSeconds);
      await m.save(job);
      return { jobId: job.id, task: job.task, part: dto.part, parts: parts.length, text: parts[dto.part - 1], characters: parts[dto.part - 1].length, leaseUntil: job.leaseUntil.toISOString() };
    });
  }

  /** Extiende el lease de un trabajo largo. */
  renewLease(ownerId: string, dto: RenewLeaseDto) {
    return this.dataSource.transaction(async (m) => {
      const job = await this.activeJob(m, ownerId, dto.jobId);
      job.leaseUntil = leaseUntil(new Date(), this.leaseSeconds);
      await m.save(job);
      return { jobId: job.id, leaseUntil: job.leaseUntil.toISOString() };
    });
  }

  /** Trabajo tomado, del dueño y con el lease vigente (bloqueado hasta el fin de la transacción). */
  private async activeJob(m: EntityManager, ownerId: string, jobId: string): Promise<ProcessingJob> {
    await ownedJob(m, ownerId, jobId);
    const job = await m.findOneOrFail(ProcessingJob, { where: { id: jobId }, lock: { mode: 'pessimistic_write' } });
    if (job.status !== 'claimed') throw rpcError(409, `Ese trabajo no está tomado (estado: ${job.status}).`);
    if (!job.leaseUntil || job.leaseUntil.getTime() < Date.now()) {
      const status = await releaseJob(m, job, LEASE_EXPIRED);
      this.logger.warn(`Trabajo ${job.id}: lease vencido (${status})`);
      throw rpcError(409, `Venció el lease del trabajo; quedó ${status === 'queued' ? 'otra vez en cola' : 'fallido'}. Vuelve a tomarlo.`);
    }
    return job;
  }

  private ownMaterials(m: EntityManager, ownerId: string, code?: string) {
    return m.find(Material, { where: { ownerId, ...(code ? { code } : {}) } });
  }

  private async sourcesOf(m: EntityManager, jobs: ProcessingJob[]) {
    const ids = [...new Set(jobs.map((j) => j.sourceId).filter((id): id is string => id !== null))];
    const rows = ids.length ? await m.find(Source, { where: { id: In(ids) }, select: { id: true, title: true } }) : [];
    return new Map(rows.map((s) => [s.id, s]));
  }

  /** Nodos (con sus ancestros), plantillas y cuadernos de los trabajos, para armar las rutas. */
  private async contextFor(m: EntityManager, materials: Material[], jobs: ProcessingJob[]) {
    const nodes = new Map<string, OutlineNode>();
    let pending = [...new Set(jobs.map((j) => j.nodeId).filter((id): id is string => id !== null))];
    // Las plantillas tienen a lo sumo 4 niveles: pocas vueltas.
    while (pending.length) {
      const rows = await m.find(OutlineNode, { where: { id: In(pending) } });
      for (const row of rows) nodes.set(row.id, row);
      pending = [...new Set(rows.map((r) => r.parentId).filter((id): id is string => id !== null && !nodes.has(id)))];
    }
    const used = materials.filter((x) => jobs.some((j) => j.materialId === x.id));
    const templateIds = [...new Set(used.map((x) => x.templateId))];
    const templates = templateIds.length ? await m.find(MaterialTemplate, { where: { id: In(templateIds) } }) : [];
    const levelsOf = new Map<string, TemplateLevel[]>(templates.map((t) => [t.id, t.levels]));
    const notebookIds = [...new Set(used.map((x) => x.notebookId))];
    const notebooks = notebookIds.length
      ? await m.find(Notebook, { where: { id: In(notebookIds) }, select: { id: true, title: true } })
      : [];
    return {
      nodes,
      materials: new Map(materials.map((x) => [x.id, x])),
      notebooks: new Map(notebooks.map((n) => [n.id, n.title])),
      path(nodeId: string, material: Material) {
        const chain: OutlineNode[] = [];
        for (let node = nodes.get(nodeId); node; node = node.parentId ? nodes.get(node.parentId) : undefined) {
          chain.unshift(node);
        }
        return nodePath(levelsOf.get(material.templateId) ?? [], chain);
      },
    };
  }
}

/**
 * Devuelve a la cola (o marca fallidos) los trabajos tomados cuyo lease venció: el procesador
 * se cerró o se colgó. Se llama al listar y al tomar trabajos, y al mirar la cola en la web.
 */
export async function releaseExpiredJobs(m: EntityManager): Promise<number> {
  const expired = await m
    .createQueryBuilder(ProcessingJob, 'j')
    .where('j.status = :status', { status: 'claimed' })
    .andWhere('j.leaseUntil < now()')
    .setLock('pessimistic_write')
    .setOnLocked('skip_locked')
    .getMany();
  for (const job of expired) await releaseJob(m, job, LEASE_EXPIRED);
  return expired.length;
}

/**
 * Libera un trabajo tomado que no terminó: descarta los borradores que guardó (la versión
 * anterior vuelve a ser la vigente) y lo deja en cola o fallido según sus intentos.
 */
export async function releaseJob(m: EntityManager, job: ProcessingJob, message: string): Promise<'queued' | 'failed'> {
  await discardJobDrafts(m, job.id);
  await discardJobQuestions(m, job.id);
  const status = statusAfterFailure(job.attempts, job.maxAttempts);
  assertJobMove(job.status, status);
  Object.assign(job, {
    status,
    error: message,
    lockedBy: null,
    leaseUntil: null,
    finishedAt: status === 'failed' ? new Date() : null,
  });
  await m.save(job);
  if (job.sourceId) {
    const source = await m.findOne(Source, { where: { id: job.sourceId } });
    if (source?.status === 'processing') {
      const next = status === 'queued' ? 'pending' : 'failed';
      await m.update(Source, { id: source.id }, { status: next, statusReason: next === 'failed' ? message : null });
    }
  }
  return status;
}

/** El texto que procesa un trabajo. */
interface JobText {
  id: string;
  kind: SourceKind;
  title: string;
  rawText: string | null;
  /** null si no es un recurso: es el texto que escribió la persona. */
  status: SourceStatus | null;
}

/**
 * El recurso del trabajo o, si no tiene, la versión del capítulo con que se encoló
 * (`payload.artifactId`, D14). Es esa versión aunque después se edite: las partes de un texto
 * largo no cambian a mitad del trabajo.
 */
async function jobText(m: EntityManager, job: ProcessingJob): Promise<JobText | null> {
  const text = await baseText(m, job);
  // Para traducir, cada párrafo lleva su marca (D15).
  return text && job.task === 'translate_text' ? { ...text, rawText: markBlocks(splitBlocks(text.rawText ?? '')) } : text;
}

async function baseText(m: EntityManager, job: ProcessingJob): Promise<JobText | null> {
  if (job.payload.from === 'original') {
    const original = await originalForJob(m, job);
    return original && { id: original.id, kind: 'markdown', title: original.title, rawText: original.contentMd, status: null };
  }
  if (job.sourceId) return m.findOne(Source, { where: { id: job.sourceId } });
  const id = job.payload.artifactId;
  const own = typeof id === 'string' ? await m.findOne(Artifact, { where: { id, materialId: job.materialId } }) : null;
  return own && { id: own.id, kind: 'markdown', title: own.title, rawText: own.contentMd, status: null };
}

async function discardJobDrafts(m: EntityManager, jobId: string): Promise<void> {
  const drafts = await m.find(Artifact, { where: { jobId, isCurrent: true, reviewStatus: 'draft' } });
  for (const draft of drafts) {
    await m.update(Artifact, { id: draft.id }, { reviewStatus: 'discarded', isCurrent: false });
    const previous = await m.findOne(Artifact, {
      where: {
        materialId: draft.materialId ?? IsNull(),
        kind: draft.kind as ArtifactKind,
        nodeId: draft.nodeId ?? IsNull(),
        version: LessThan(draft.version),
      },
      order: { version: 'DESC' },
    });
    if (previous && previous.reviewStatus !== 'discarded') {
      await m.update(Artifact, { id: previous.id }, { isCurrent: true });
    }
  }
}

