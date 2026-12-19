import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, Not } from 'typeorm';
import { CONTENT_SCHEMA } from '../../contracts/content.contracts.js';
import type { ReviewQueryDto } from '../../contracts/studio.contracts.js';
import type {
  BankStatus,
  EditableQuestion,
  EditQuestionDto,
  GenerateQuestionsDto,
  QuestionBankContext,
  QuestionBankView,
  QuestionQueueResult,
  QuestionReviewResult,
  ReviewQuestionGroup,
  SavedQuestionsView,
  SaveQuestionsDto,
} from '../../contracts/study.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Artifact, Concept, Material, OutlineNode, ProcessingJob, Question, QuestionConcept, QuestionOption, Source } from '../entities.js';
import { ownedMaterial, templateOf } from '../studio/ownership.js';
import { materialRefs } from '../studio/queue.service.js';
import { cleanConcept, cleanQuestion, cleanRefs, conceptKey, questionCount, questionEditErrors, stemChecksum, validateQuestionBatch } from './question-rules.js';

const ACTIVE = In(['queued', 'claimed'] as const);
/** Un recurso ya procesado (o aprobado) tiene el texto que sirve para preguntar. */
const READY = ['processed', 'approved'] as const;

/**
 * Banco de preguntas (fase 6, iteración 1; doc/as-to-be/14-pruebas-y-dominio.md). Claude Code
 * genera conceptos y preguntas de un capítulo (`generate_quiz`); quedan en borrador hasta que
 * se aprueban en Revisión. Las pruebas (iteración 2) solo sortean las aprobadas.
 *
 * `generate_quiz` usa el texto del capítulo, pero **no cambia el estado de su recurso**: el
 * recurso ya se procesó y su estado es el que muestra el avance del capítulo.
 *
 * Un capítulo sin recurso procesado, pero con su texto escrito y aprobado (D14), también sirve:
 * el trabajo no lleva recurso, sino la versión del texto (`payload.artifactId`).
 */
@Injectable()
export class QuestionBankService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Pone en cola `generate_quiz` para capítulos con el texto ya procesado. Sin números, los
   * que todavía no tienen preguntas; con números, esos, aunque ya tengan (el agente agrega
   * preguntas nuevas sin repetir las del banco).
   */
  generate(ownerId: string, materialId: string, dto: GenerateQuestionsDto): Promise<QuestionQueueResult> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const { kinds, label } = await textLevels(m, material);
      const wanted = new Set(dto.chapters ?? []);
      const nodes = (await m.find(OutlineNode, { where: { materialId: material.id, kind: In(kinds) }, order: { number: 'ASC', position: 'ASC' } })).filter(
        (n) => wanted.size === 0 || wanted.has(n.number ?? -1),
      );
      if (wanted.size) {
        const found = new Set(nodes.map((n) => n.number));
        const missing = [...wanted].filter((n) => !found.has(n));
        if (missing.length) throw rpcError(404, `No hay ${label.toLowerCase()} con el número: ${missing.join(', ')}.`);
      }
      const withQuestions = new Set(
        (await m.find(Question, { where: { materialId: material.id, reviewStatus: Not('retired') }, select: { nodeId: true } })).map((q) => q.nodeId),
      );
      const count = questionCount(dto.count);
      const result: QuestionQueueResult = { queued: 0, skipped: [] };
      const name = (n: OutlineNode) => `${label} ${n.number ?? '–'}`;
      for (const node of nodes) {
        if (wanted.size === 0 && withQuestions.has(node.id)) continue;
        const source = await chapterText(m, node.id);
        const ready = source !== null && (READY as readonly string[]).includes(source.status);
        const own = ready ? null : await ownText(m, node.id);
        if (!ready && !own) {
          result.skipped.push(source ? `${name(node)}: su texto todavía no se procesa (${source.status}).` : `${name(node)}: no tiene texto.`);
          continue;
        }
        // Un solo trabajo activo por recurso (índice único): también lo bloquea una traducción en
        // curso. Sin recurso, uno por capítulo: se bloquea el nodo para que dos pedidos a la vez no encolen dos.
        if (own) await m.findOne(OutlineNode, { where: { id: node.id }, lock: { mode: 'pessimistic_write' } });
        const active = await m.findOne(ProcessingJob, {
          where: own ? { nodeId: node.id, task: 'generate_quiz', status: ACTIVE } : { sourceId: source!.id, status: ACTIVE },
        });
        if (active) {
          result.skipped.push(`${name(node)}: ${active.task === 'generate_quiz' ? 'sus preguntas ya están en la cola' : 'su texto tiene otro trabajo en la cola'}.`);
          continue;
        }
        await m.save(
          m.create(ProcessingJob, {
            materialId: material.id,
            sourceId: own ? null : source!.id,
            nodeId: node.id,
            task: 'generate_quiz',
            processor: 'claude_code',
            status: 'queued',
            payload: { count, ...(own ? { artifactId: own.id } : {}) },
          }),
        );
        result.queued++;
      }
      return result;
    });
  }

  /** Cuántas preguntas y conceptos tiene cada capítulo, y cuáles esperan un `generate_quiz`. */
  bank(ownerId: string, materialId: string): Promise<QuestionBankView> {
    return this.dataSource.transaction(async (m) => bankSummary(m, await ownedMaterial(m, ownerId, materialId)));
  }

  /** Preguntas en borrador, agrupadas por el trabajo que las generó (un capítulo por grupo). */
  async reviewList(ownerId: string, query: ReviewQueryDto = {}): Promise<ReviewQuestionGroup[]> {
    const m = this.dataSource.manager;
    const refs = await materialRefs(m, ownerId, query);
    if (refs.size === 0) return [];
    const drafts = await m.find(Question, {
      where: { materialId: In([...refs.keys()]), reviewStatus: 'draft' },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    if (drafts.length === 0) return [];
    const ids = drafts.map((q) => q.id);
    const options = await m.find(QuestionOption, { where: { questionId: In(ids) }, order: { position: 'ASC' } });
    const links = await m.find(QuestionConcept, { where: { questionId: In(ids) } });
    const concepts = links.length ? await m.find(Concept, { where: { id: In([...new Set(links.map((l) => l.conceptId))]) } }) : [];
    const conceptById = new Map(concepts.map((c) => [c.id, c]));
    const nodeIds = [...new Set(drafts.map((q) => q.nodeId).filter((id): id is string => id !== null))];
    const nodes = nodeIds.length ? await m.find(OutlineNode, { where: { id: In(nodeIds) } }) : [];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));

    const groups = new Map<string, ReviewQuestionGroup>();
    for (const q of drafts) {
      const key = q.jobId ?? `node:${q.nodeId}`;
      let group = groups.get(key);
      if (!group) {
        const node = q.nodeId ? nodeById.get(q.nodeId) : undefined;
        group = {
          jobId: q.jobId,
          createdAt: q.createdAt.toISOString(),
          material: refs.get(q.materialId) ?? null,
          node: node ? { id: node.id, number: node.number, title: node.title } : null,
          newConcepts: [],
          questions: [],
        };
        groups.set(key, group);
      }
      const own = links.filter((l) => l.questionId === q.id).map((l) => conceptById.get(l.conceptId)).filter((c): c is Concept => !!c);
      for (const c of own) {
        if (c.reviewStatus === 'draft' && !group.newConcepts.some((x) => x.id === c.id)) {
          group.newConcepts.push({ id: c.id, name: c.name, description: c.description, sourceRefs: c.sourceRefs });
        }
      }
      group.questions.push({
        id: q.id,
        type: q.type,
        stem: q.stem,
        difficulty: q.difficulty,
        explanation: q.explanation,
        sourceRefs: q.sourceRefs,
        concepts: own.map((c) => c.name),
        options: options.filter((o) => o.questionId === q.id).map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect, feedback: o.feedback })),
      });
    }
    return [...groups.values()];
  }

  /** Aprueba preguntas en borrador; sus conceptos en borrador se aprueban con ellas. */
  approve(ownerId: string, ids: string[]): Promise<QuestionReviewResult> {
    return this.dataSource.transaction(async (m) => {
      const questions = await ownedDrafts(m, ownerId, ids);
      await m.update(Question, { id: In(questions.map((q) => q.id)) }, { reviewStatus: 'approved' });
      const conceptIds = (await m.find(QuestionConcept, { where: { questionId: In(questions.map((q) => q.id)) } })).map((l) => l.conceptId);
      const { affected } = conceptIds.length
        ? await m.update(Concept, { id: In([...new Set(conceptIds)]), reviewStatus: 'draft' }, { reviewStatus: 'approved' })
        : { affected: 0 };
      return { approved: questions.length, conceptsApproved: affected ?? 0 };
    });
  }

  /** Descarta preguntas en borrador: se borran (nunca se usaron), y con ellas los conceptos en borrador que quedan sin preguntas. */
  discard(ownerId: string, ids: string[]): Promise<QuestionReviewResult> {
    return this.dataSource.transaction(async (m) => {
      const questions = await ownedDrafts(m, ownerId, ids);
      const conceptIds = (await m.find(QuestionConcept, { where: { questionId: In(questions.map((q) => q.id)) } })).map((l) => l.conceptId);
      await m.delete(Question, { id: In(questions.map((q) => q.id)) });
      const removed = await pruneDraftConcepts(m, { ids: [...new Set(conceptIds)] });
      return { discarded: questions.length, conceptsRemoved: removed };
    });
  }
}

// ---------- Editar y retirar ----------

/**
 * Edición a mano de las preguntas del banco (en borrador, aprobadas o retiradas) y retiro de
 * las aprobadas. Una pregunta retirada no entra en las pruebas, pero sus respuestas siguen en
 * la estadística; se puede restaurar.
 */
@Injectable()
export class QuestionEditService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  get(ownerId: string, id: string): Promise<EditableQuestion> {
    return this.dataSource.transaction(async (m) => editableView(m, await ownedQuestion(m, ownerId, id)));
  }

  /**
   * Cambia el enunciado, la dificultad, la explicación, las referencias y las alternativas (las
   * mismas: texto, feedback y cuál es correcta). Sube la versión de la pregunta. 400 con los
   * errores si no cumple las reglas del banco; 409 si el enunciado repite otra pregunta.
   */
  edit(ownerId: string, id: string, dto: EditQuestionDto): Promise<EditableQuestion> {
    return this.dataSource
      .transaction(async (m) => {
        const question = await ownedQuestion(m, ownerId, id);
        const options = await m.find(QuestionOption, { where: { questionId: question.id }, order: { position: 'ASC' } });
        const concepts = await conceptNames(m, question.id);
        const errors = questionEditErrors({ type: question.type, concepts, optionIds: options.map((o) => o.id) }, dto);
        if (errors.length) throw rpcError(400, errors.join(' '));
        await m.update(
          Question,
          { id: question.id },
          {
            stem: dto.stem.trim(),
            difficulty: dto.difficulty,
            explanation: dto.explanation.trim(),
            sourceRefs: cleanRefs(dto.sourceRefs),
            checksum: stemChecksum(dto.stem),
            version: question.version + 1,
          },
        );
        for (const o of dto.options) {
          await m.update(QuestionOption, { id: o.id, questionId: question.id }, { text: o.text.trim(), isCorrect: o.isCorrect, feedback: o.feedback.trim() });
        }
        return editableView(m, await m.findOneByOrFail(Question, { id: question.id }));
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) throw rpcError(409, 'Ya hay otra pregunta con ese enunciado en el material.');
        throw error;
      });
  }

  /** Retira una pregunta aprobada: deja de salir en las pruebas. 409 si no está aprobada. */
  retire(ownerId: string, id: string): Promise<EditableQuestion> {
    return this.move(ownerId, id, 'approved', 'retired', 'Solo se retira una pregunta aprobada.');
  }

  /** Vuelve a aprobar una pregunta retirada. 409 si no está retirada o si su enunciado ya existe. */
  restore(ownerId: string, id: string): Promise<EditableQuestion> {
    return this.move(ownerId, id, 'retired', 'approved', 'Solo se restaura una pregunta retirada.');
  }

  private move(ownerId: string, id: string, from: BankStatus, to: BankStatus, wrong: string): Promise<EditableQuestion> {
    return this.dataSource
      .transaction(async (m) => {
        const question = await ownedQuestion(m, ownerId, id);
        const { affected } = await m.update(Question, { id: question.id, reviewStatus: from }, { reviewStatus: to });
        if (!affected) throw rpcError(409, wrong);
        question.reviewStatus = to;
        return editableView(m, question);
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) throw rpcError(409, 'Ya hay otra pregunta con ese enunciado: edítala o retírala antes.');
        throw error;
      });
  }
}

/** Una pregunta del dueño, en cualquier estado; 404 si no existe o es de otro. */
async function ownedQuestion(m: EntityManager, ownerId: string, id: string): Promise<Question> {
  const question = await m.findOne(Question, { where: { id } });
  const owned = question && (await m.exists(Material, { where: { id: question.materialId, ownerId } }));
  if (!question || !owned) throw rpcError(404, 'No se encontró la pregunta.');
  return question;
}

async function conceptNames(m: EntityManager, questionId: string): Promise<string[]> {
  const links = await m.find(QuestionConcept, { where: { questionId } });
  if (!links.length) return [];
  return (await m.find(Concept, { where: { id: In(links.map((l) => l.conceptId)) } })).map((c) => c.name);
}

async function editableView(m: EntityManager, q: Question): Promise<EditableQuestion> {
  const options = await m.find(QuestionOption, { where: { questionId: q.id }, order: { position: 'ASC' } });
  return {
    id: q.id,
    materialId: q.materialId,
    nodeId: q.nodeId,
    reviewStatus: q.reviewStatus,
    version: q.version,
    type: q.type,
    stem: q.stem,
    difficulty: q.difficulty,
    explanation: q.explanation,
    sourceRefs: q.sourceRefs,
    concepts: await conceptNames(m, q.id),
    options: options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect, feedback: o.feedback })),
  };
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}

/** Preguntas y conceptos por capítulo, si tiene el texto listo y si espera un `generate_quiz` (también lo usa Pruebas). */
export async function bankSummary(m: EntityManager, material: Material): Promise<QuestionBankView> {
  const { kinds, label } = await textLevels(m, material);
  const nodes = await m.find(OutlineNode, { where: { materialId: material.id, kind: In(kinds) }, order: { number: 'ASC', position: 'ASC' } });
  const questions = await m.find(Question, { where: { materialId: material.id }, select: { nodeId: true, reviewStatus: true } });
  const concepts = await m.find(Concept, { where: { materialId: material.id, reviewStatus: Not('retired') }, select: { nodeId: true } });
  const ready = await m
    .createQueryBuilder(Source, 's')
    .select('s.nodeId', 'nodeId')
    .where('s.materialId = :id', { id: material.id })
    .andWhere('s.status IN (:...ready)', { ready: [...READY] })
    .andWhere('s.rawText IS NOT NULL')
    .getRawMany<{ nodeId: string | null }>();
  const queued = await m.find(ProcessingJob, { where: { materialId: material.id, task: 'generate_quiz', status: ACTIVE }, select: { nodeId: true } });
  // Otro trabajo activo en el texto del capítulo (traducción, preguntas guía) bloquea `generate_quiz`.
  const busy = await m.find(ProcessingJob, { where: { materialId: material.id, task: Not('generate_quiz'), sourceId: Not(IsNull()), status: ACTIVE }, select: { nodeId: true, task: true } });
  const busyWith = new Map(busy.filter((j) => j.nodeId).map((j) => [j.nodeId!, j.task]));
  const written = await m.find(Artifact, {
    where: { materialId: material.id, kind: 'summary', isCurrent: true, reviewStatus: 'approved', nodeId: Not(IsNull()) },
    select: { nodeId: true },
  });
  const readyIds = new Set([...ready, ...written].map((r) => r.nodeId));
  const queuedIds = new Set(queued.map((j) => j.nodeId));
  const tally = (nodeId: string, status: string) => questions.filter((q) => q.nodeId === nodeId && q.reviewStatus === status).length;
  const chapters = nodes.map((n) => ({
    nodeId: n.id,
    number: n.number,
    title: n.title,
    hasText: readyIds.has(n.id),
    approved: tally(n.id, 'approved'),
    draft: tally(n.id, 'draft'),
    concepts: concepts.filter((c) => c.nodeId === n.id).length,
    queued: queuedIds.has(n.id),
    busyWith: busyWith.get(n.id) ?? null,
  }));
  return {
    materialId: material.id,
    chapterLabel: label,
    chapters,
    totals: {
      approved: questions.filter((q) => q.reviewStatus === 'approved').length,
      draft: questions.filter((q) => q.reviewStatus === 'draft').length,
      concepts: concepts.length,
      queued: queued.length,
    },
  };
}

// ---------- Lo que usa el procesamiento de la cola (processing.service.ts) ----------

/** Lo que el agente necesita saber del banco al tomar un `generate_quiz`: qué no repetir. */
export async function bankContext(m: EntityManager, job: ProcessingJob): Promise<QuestionBankContext> {
  const scope = { materialId: job.materialId, nodeId: job.nodeId ?? IsNull(), reviewStatus: Not('retired' as const) };
  const concepts = await m.find(Concept, { where: scope, order: { position: 'ASC', createdAt: 'ASC' } });
  const questions = await m.find(Question, { where: scope, select: { stem: true }, order: { createdAt: 'ASC' } });
  return {
    requested: questionCount(typeof job.payload.count === 'number' ? job.payload.count : undefined),
    concepts: concepts.map((c) => ({ name: c.name, description: c.description, status: c.reviewStatus })),
    stems: questions.map((q) => q.stem),
  };
}

/**
 * Guarda lo que entrega `aula_guardar_preguntas` en borrador. Si la entrega tiene errores de
 * forma no guarda nada (400 con la lista). Las preguntas que ya están en el banco se omiten.
 */
export async function saveJobQuestions(m: EntityManager, job: ProcessingJob, dto: SaveQuestionsDto): Promise<SavedQuestionsView> {
  if (dto.replace) await discardJobQuestions(m, job.id);
  const existing = await m.find(Concept, { where: { materialId: job.materialId, nodeId: job.nodeId ?? IsNull() } });
  const byKey = new Map(existing.map((c) => [conceptKey(c.name), c]));
  const known = new Set(existing.filter((c) => c.reviewStatus !== 'retired').map((c) => conceptKey(c.name)));
  const errors = validateQuestionBatch(dto.concepts, dto.questions, known);
  if (errors.length) {
    const shown = errors.slice(0, 30);
    const more = errors.length > shown.length ? `\n- …y ${errors.length - shown.length} más.` : '';
    throw rpcError(400, `No se guardó nada. Corrige y vuelve a llamar:\n- ${shown.join('\n- ')}${more}`);
  }

  let conceptsCreated = 0;
  let position = existing.reduce((max, c) => Math.max(max, c.position + 1), 0);
  for (const input of dto.concepts.map(cleanConcept)) {
    const found = byKey.get(conceptKey(input.name));
    if (found) {
      // Uno retirado que el agente vuelve a proponer se revisa otra vez.
      if (found.reviewStatus === 'retired') {
        await m.update(Concept, { id: found.id }, { reviewStatus: 'draft', jobId: job.id });
        found.reviewStatus = 'draft';
      }
      continue;
    }
    const saved = await m.save(
      m.create(Concept, { materialId: job.materialId, nodeId: job.nodeId, jobId: job.id, ...input, reviewStatus: 'draft', position: position++ }),
    );
    byKey.set(conceptKey(saved.name), saved);
    conceptsCreated++;
  }

  const cleaned = dto.questions.map(cleanQuestion);
  const taken = new Set(
    (
      await m.find(Question, {
        where: { materialId: job.materialId, checksum: In(cleaned.map((q) => q.checksum)), reviewStatus: Not('retired') },
        select: { checksum: true },
      })
    ).map((q) => q.checksum),
  );
  const skipped: string[] = [];
  let saved = 0;
  for (const q of cleaned) {
    if (taken.has(q.checksum)) {
      skipped.push(q.stem.length > 120 ? `${q.stem.slice(0, 117)}…` : q.stem);
      continue;
    }
    taken.add(q.checksum);
    const row = await m.save(
      m.create(Question, {
        materialId: job.materialId,
        nodeId: job.nodeId,
        jobId: job.id,
        type: q.type,
        stem: q.stem,
        difficulty: q.difficulty,
        explanation: q.explanation,
        sourceRefs: q.sourceRefs,
        reviewStatus: 'draft',
        version: 1,
        checksum: q.checksum,
      }),
    );
    await m.insert(
      QuestionOption,
      q.options.map((o) => ({ questionId: row.id, ...o })),
    );
    await m.insert(
      QuestionConcept,
      q.concepts.map((key) => ({ questionId: row.id, conceptId: byKey.get(key)!.id, weight: 1 })),
    );
    saved++;
  }
  return { jobId: job.id, saved, skipped, conceptsCreated, jobDrafts: await countJobDrafts(m, job.id) };
}

export const countJobDrafts = (m: EntityManager, jobId: string) => m.count(Question, { where: { jobId, reviewStatus: 'draft' } });

/** Borra los borradores de un trabajo que se libera sin terminar (o que pide reemplazarlos). */
export async function discardJobQuestions(m: EntityManager, jobId: string): Promise<void> {
  await m.delete(Question, { jobId, reviewStatus: 'draft' });
  await pruneDraftConcepts(m, { jobId });
}

/** Borra conceptos en borrador que ya no evalúa ninguna pregunta. */
async function pruneDraftConcepts(m: EntityManager, where: { jobId: string } | { ids: string[] }): Promise<number> {
  if ('ids' in where && where.ids.length === 0) return 0;
  const [filter, param] = 'jobId' in where ? ['c."job_id" = $1', where.jobId] : ['c."id" = ANY($1::uuid[])', where.ids];
  const rows: unknown[] = await m.query(
    `DELETE FROM "${CONTENT_SCHEMA}"."concepts" c
      WHERE c."review_status" = 'draft' AND ${filter}
        AND NOT EXISTS (SELECT 1 FROM "${CONTENT_SCHEMA}"."question_concepts" qc WHERE qc."concept_id" = c."id")
      RETURNING c."id"`,
    [param],
  );
  // node-postgres devuelve [filas, cantidad] en un DELETE … RETURNING a través de TypeORM.
  const list = Array.isArray(rows[0]) ? (rows[0] as unknown[]) : rows;
  return list.length;
}

/** Preguntas en borrador del dueño; 404 si alguna no existe o es de otro, 409 si ya no es borrador. */
async function ownedDrafts(m: EntityManager, ownerId: string, ids: string[]): Promise<Question[]> {
  const unique = [...new Set(ids)];
  const questions = await m.find(Question, { where: { id: In(unique) } });
  const materials = questions.length
    ? new Set((await m.find(Material, { where: { id: In([...new Set(questions.map((q) => q.materialId))]), ownerId }, select: { id: true } })).map((x) => x.id))
    : new Set<string>();
  const owned = questions.filter((q) => materials.has(q.materialId));
  if (owned.length !== unique.length) throw rpcError(404, 'No se encontró alguna de las preguntas.');
  const done = owned.filter((q) => q.reviewStatus !== 'draft');
  if (done.length) throw rpcError(409, `${done.length} de las preguntas ya no están en borrador.`);
  return owned;
}

/** Niveles de la plantilla que reciben texto (los capítulos) y la etiqueta del primero. */
export async function textLevels(m: EntityManager, material: Material): Promise<{ kinds: string[]; label: string }> {
  const template = await templateOf(m, material);
  const levels = template.levels.filter((l) => l.sources?.length);
  if (levels.length === 0) throw rpcError(409, 'La plantilla de este material no tiene niveles con texto: no hay de dónde sacar preguntas.');
  return { kinds: levels.map((l) => l.kind), label: levels[0].label };
}

/** El primer recurso con texto del capítulo (en un libro, el texto extraído del PDF). */
/** El texto vigente y aprobado del capítulo (lo escribió la persona o se importó): sirve cuando no hay recurso procesado. */
const ownText = (m: EntityManager, nodeId: string): Promise<Artifact | null> =>
  m.findOne(Artifact, { where: { nodeId, kind: 'summary', isCurrent: true, reviewStatus: 'approved' } });

async function chapterText(m: EntityManager, nodeId: string): Promise<Source | null> {
  return m
    .createQueryBuilder(Source, 's')
    .where('s.nodeId = :nodeId', { nodeId })
    .andWhere('s.rawText IS NOT NULL')
    .andWhere("btrim(s.rawText) <> ''")
    .orderBy('s.createdAt', 'ASC')
    .getOne();
}
