import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, LessThan } from 'typeorm';
import type {
  AnswerQuizItemDto,
  QuizAnswerView,
  QuizBlueprintDto,
  QuizBlueprintView,
  QuizConfig,
  QuizConfigDto,
  QuizItemView,
  QuizOverview,
  QuizSessionStatus,
  QuizSessionSummary,
  QuizSessionView,
  QuizStats,
  QuestionBankQuality,
  StartQuizDto,
} from '../../contracts/study.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Concept, OutlineNode, Question, QuestionConcept, QuestionOption, QuizBlueprint, QuizSession, QuizSessionItem } from '../entities.js';
import { ownedMaterial } from '../studio/ownership.js';
import { bankSummary } from './question-bank.service.js';
import {
  answerErrors,
  byQualityConcern,
  DEADLINE_GRACE_MS,
  deadlineFor,
  isCorrectAnswer,
  isPastDeadline,
  mastery,
  type AnswerRecord,
  type QuestionHistory,
  type QualityItem,
  questionQuality,
  pickByStrategy,
  revealsResult,
  quizConfig,
  quizDuration,
  quizScore,
  quizSettings,
  recipeOf,
  recipeStats,
  shuffle,
  strategyWarnings,
  timeSpent,
  weekStart,
  weeklyStats,
} from './quiz-rules.js';

const QUICK_NAME = 'Prueba rápida';
const HISTORY_LIMIT = 30;

/**
 * Pruebas (fase 6, iteración 2; doc/as-to-be/14-pruebas-y-dominio.md). Una receta dice qué
 * prueba quieres; al empezar se sortean preguntas aprobadas del banco y se guarda una sesión con
 * la copia de la configuración. El servidor controla el plazo (D13-e): una respuesta fuera de
 * tiempo se rechaza y la sesión se cierra como `expired` la próxima vez que alguien la mira.
 */
@Injectable()
export class QuizService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Recetas, capítulos con preguntas aprobadas, historial y estadística de dominio del material.
   * `timeZone` (la del navegador) arma las semanas de la evolución.
   */
  overview(ownerId: string, materialId: string, timeZone = 'UTC'): Promise<QuizOverview> {
    assertTimeZone(timeZone);
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      await expireDue(m, { ownerId, materialId: material.id });
      const bank = await bankSummary(m, material);
      const blueprints = await m.find(QuizBlueprint, { where: { materialId: material.id, ownerId }, order: { createdAt: 'ASC' } });
      const sessions = await m.find(QuizSession, { where: { materialId: material.id, ownerId }, order: { startedAt: 'DESC' }, take: HISTORY_LIMIT });
      const answered = await answeredCounts(m, sessions.map((s) => s.id));
      return {
        materialId: material.id,
        chapterLabel: bank.chapterLabel,
        approvedQuestions: bank.totals.approved,
        chapters: bank.chapters.map((c) => ({
          nodeId: c.nodeId,
          number: c.number,
          title: c.title,
          approved: c.approved,
          draft: c.draft,
          hasText: c.hasText,
          queued: c.queued,
          busyWith: c.busyWith,
        })),
        blueprints: blueprints.map(blueprintView),
        sessions: sessions.map((s) => sessionSummary(s, answered.get(s.id) ?? 0)),
        stats: await quizStats(m, ownerId, material.id, bank.chapters, timeZone),
      };
    });
  }

  /**
   * Calidad del banco: cada pregunta aprobada que salió en pruebas cerradas, con su acierto,
   * cuántas veces se marcó cada alternativa y sus avisos (`questionQuality`).
   */
  quality(ownerId: string, materialId: string): Promise<QuestionBankQuality> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      await expireDue(m, { ownerId, materialId: material.id });
      const questions = await m.find(Question, {
        where: { materialId: material.id, reviewStatus: 'approved' },
        select: { id: true, stem: true, nodeId: true },
      });
      const items = questions.length
        ? await m
            .createQueryBuilder(QuizSessionItem, 'i')
            .innerJoin(QuizSession, 's', 's.id = i.sessionId')
            .select('i.questionId', 'questionId')
            .addSelect('i.selectedOptionIds', 'selectedOptionIds')
            .addSelect('i.isCorrect', 'isCorrect')
            .where('s.ownerId = :ownerId', { ownerId })
            .andWhere('s.materialId = :materialId', { materialId: material.id })
            .andWhere('s.status IN (:...closed)', { closed: CLOSED })
            .getRawMany<{ questionId: string; selectedOptionIds: string[] | null; isCorrect: boolean | null }>()
        : [];
      const byQuestion = new Map<string, QualityItem[]>();
      for (const i of items) byQuestion.set(i.questionId, [...(byQuestion.get(i.questionId) ?? []), i]);
      const asked = questions.filter((q) => byQuestion.has(q.id));
      const options = asked.length ? await m.find(QuestionOption, { where: { questionId: In(asked.map((q) => q.id)) }, order: { position: 'ASC' } }) : [];
      return {
        approved: questions.length,
        asked: asked.length,
        questions: asked
          .map((q) =>
            questionQuality(
              { questionId: q.id, stem: q.stem, nodeId: q.nodeId, options: options.filter((o) => o.questionId === q.id) },
              byQuestion.get(q.id)!,
            ),
          )
          .sort(byQualityConcern),
      };
    });
  }

  createBlueprint(ownerId: string, materialId: string, dto: QuizBlueprintDto): Promise<QuizBlueprintView> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const config = quizConfig(dto);
      await assertScope(m, material.id, config.scopeNodeIds);
      const saved = await m.save(m.create(QuizBlueprint, { ownerId, materialId: material.id, name: dto.name.trim(), ...blueprintColumns(config) }));
      return blueprintView(saved);
    });
  }

  updateBlueprint(ownerId: string, id: string, dto: QuizBlueprintDto): Promise<QuizBlueprintView> {
    return this.dataSource.transaction(async (m) => {
      const current = await ownedBlueprint(m, ownerId, id);
      const config = quizConfig(dto, blueprintConfig(current));
      await assertScope(m, current.materialId, config.scopeNodeIds);
      const { affected } = await m.update(QuizBlueprint, { id, ownerId }, { name: dto.name.trim(), ...blueprintColumns(config) });
      if (!affected) throw rpcError(404, 'No se encontró la receta.');
      return blueprintView(await m.findOneByOrFail(QuizBlueprint, { id }));
    });
  }

  /** Borra la receta; sus pruebas quedan en el historial (sin receta). */
  async deleteBlueprint(ownerId: string, id: string): Promise<{ deleted: true }> {
    const { affected } = await this.dataSource.manager.delete(QuizBlueprint, { id, ownerId });
    if (!affected) throw rpcError(404, 'No se encontró la receta.');
    return { deleted: true };
  }

  /**
   * Empieza una prueba: con una receta (si ya hay una en curso de esa receta, la retoma) o rápida,
   * con la configuración del DTO. Sortea entre las preguntas aprobadas del alcance.
   */
  start(ownerId: string, dto: StartQuizDto): Promise<QuizSessionView> {
    return this.dataSource.transaction(async (m) => {
      let materialId: string;
      let config: QuizConfig;
      let name = QUICK_NAME;
      let blueprintId: string | null = null;
      if (dto.blueprintId) {
        const blueprint = await ownedBlueprint(m, ownerId, dto.blueprintId);
        await expireDue(m, { ownerId, blueprintId: blueprint.id });
        const running = await m.findOne(QuizSession, { where: { ownerId, blueprintId: blueprint.id, status: 'in_progress' } });
        if (running) return sessionView(m, running);
        ({ materialId, name } = blueprint);
        blueprintId = blueprint.id;
        config = blueprintConfig(blueprint);
      } else {
        if (!dto.materialId) throw rpcError(400, 'Indica la receta (blueprintId) o el material (materialId) de la prueba.');
        materialId = (await ownedMaterial(m, ownerId, dto.materialId)).id;
        config = quizConfig(dto);
      }
      await assertScope(m, materialId, config.scopeNodeIds);

      const candidates = await m.find(Question, {
        where: { materialId, reviewStatus: 'approved', ...(config.scopeNodeIds.length ? { nodeId: In(config.scopeNodeIds) } : {}) },
        select: { id: true, version: true },
      });
      if (candidates.length === 0) {
        throw rpcError(409, 'No hay preguntas aprobadas en ese alcance. Genera preguntas en el libro y apruébalas en Revisión.');
      }
      const recent = await recentQuestionIds(m, ownerId, materialId, config.settings.avoidRecent);
      const ids = candidates.map((q) => q.id);
      const strategy = config.selectionStrategy;
      const history = strategy === 'random' ? new Map<string, QuestionHistory>() : await questionHistory(m, ownerId, materialId, ids);
      const picked = pickByStrategy(strategy, ids, recent, config.questionCount, history);
      const version = new Map(candidates.map((q) => [q.id, q.version]));
      const session = await createSession(m, {
        ownerId,
        materialId,
        blueprintId,
        name,
        config,
        questions: picked.map((id) => ({ id, version: version.get(id)! })),
        warnings: strategyWarnings(strategy, config.questionCount, picked, recent, history),
      });
      return sessionView(m, session);
    });
  }

  /**
   * Repite una prueba cerrada del historial: una prueba nueva con las mismas preguntas (las que
   * siguen aprobadas), en otro orden, con la misma configuración salvo lo que cambie el DTO
   * (tiempo límite, feedback). No cuelga de la receta: así no choca con una prueba en curso de ella.
   */
  repeat(ownerId: string, id: string, dto: QuizConfigDto = {}): Promise<QuizSessionView> {
    return this.dataSource.transaction(async (m) => {
      const original = await lockedSession(m, ownerId, id);
      await closeIfDue(m, original);
      if (original.status === 'in_progress') throw rpcError(409, 'Esta prueba sigue en curso: entrégala antes de repetirla.');
      const items = await m.find(QuizSessionItem, { where: { sessionId: original.id }, order: { position: 'ASC' } });
      const ids = items.map((i) => i.questionId);
      const current = ids.length ? await m.find(Question, { where: { id: In(ids), reviewStatus: 'approved' }, select: { id: true, version: true } }) : [];
      if (current.length === 0) throw rpcError(409, 'Ninguna de las preguntas de esa prueba sigue aprobada en el banco.');
      const base = { ...original.config, settings: quizSettings(original.config.settings) };
      const config = quizConfig({ timeLimitSeconds: dto.timeLimitSeconds, feedbackMode: dto.feedbackMode, shuffleOptions: dto.shuffleOptions }, base);
      const missing = ids.length - current.length;
      const session = await createSession(m, {
        ownerId,
        materialId: original.materialId,
        blueprintId: null,
        name: repeatName(original.name),
        config: { ...config, questionCount: current.length, originBlueprintId: recipeOf(original.blueprintId, original.config) },
        questions: shuffle(current),
        warnings: missing ? [`${missing} pregunta(s) de la prueba original ya no están aprobadas en el banco y no se repiten.`] : [],
      });
      return sessionView(m, session);
    });
  }

  /** La prueba con sus preguntas; si venció el plazo, primero la cierra. */
  session(ownerId: string, id: string): Promise<QuizSessionView> {
    return this.dataSource.transaction(async (m) => {
      const session = await lockedSession(m, ownerId, id);
      await closeIfDue(m, session);
      return sessionView(m, session);
    });
  }

  /** Responde una pregunta (una sola vez) y devuelve el feedback inmediato. */
  async answer(ownerId: string, sessionId: string, itemId: string, dto: AnswerQuizItemDto): Promise<QuizAnswerView> {
    // Cerrar por plazo en su propia transacción: el 409 de abajo desharía el cierre.
    await this.session(ownerId, sessionId);
    return this.dataSource.transaction(async (m) => {
      const session = await lockedSession(m, ownerId, sessionId);
      const now = new Date();
      if (session.status !== 'in_progress' || isPastDeadline(session.deadlineAt, now)) {
        throw rpcError(409, session.status === 'submitted' ? 'Esta prueba ya se entregó.' : 'Se acabó el tiempo: la prueba se cerró.');
      }
      const item = await m.findOne(QuizSessionItem, { where: { id: itemId, sessionId } });
      if (!item) throw rpcError(404, 'No se encontró la pregunta en esta prueba.');
      const { feedbackMode } = quizSettings(session.config.settings);
      // Con feedback inmediato la respuesta queda firme; con feedback al final se puede cambiar hasta entregar.
      if (item.answeredAt && feedbackMode === 'immediate') throw rpcError(409, 'Ya respondiste esta pregunta.');
      const question = await m.findOneByOrFail(Question, { id: item.questionId });
      const options = await m.find(QuestionOption, { where: { questionId: question.id } });
      const error = answerErrors(question.type, dto.selectedOptionIds, item.optionOrder);
      if (error) throw rpcError(400, error);

      const correct = isCorrectAnswer(
        dto.selectedOptionIds,
        options.filter((o) => o.isCorrect).map((o) => o.id),
      );
      const last = await m.findOne(QuizSessionItem, { where: { sessionId, answeredAt: LessThan(now) }, order: { answeredAt: 'DESC' } });
      const { affected } = await m.update(
        QuizSessionItem,
        { id: item.id, ...(feedbackMode === 'immediate' ? { answeredAt: IsNull() } : {}) },
        {
          selectedOptionIds: [...new Set(dto.selectedOptionIds)],
          isCorrect: correct,
          answeredAt: now,
          timeSpentMs: (item.timeSpentMs ?? 0) + timeSpent(last?.answeredAt ?? session.startedAt, now),
        },
      );
      if (!affected) throw rpcError(409, 'Ya respondiste esta pregunta.');
      const correctCount = await m.count(QuizSessionItem, { where: { sessionId: session.id, isCorrect: true } });
      await m.update(QuizSession, { id: session.id }, { correctCount });

      const view = await sessionView(m, await m.findOneByOrFail(QuizSession, { id: session.id }));
      return { item: view.items.find((i) => i.id === item.id)!, answered: view.answered, correctCount: view.correctCount, total: view.total };
    });
  }

  /** Entrega la prueba: las sin responder cuentan como incorrectas. Entregar una cerrada no cambia nada. */
  submit(ownerId: string, id: string): Promise<QuizSessionView> {
    return this.dataSource.transaction(async (m) => {
      const session = await lockedSession(m, ownerId, id);
      if (session.status === 'in_progress') {
        await closeSession(m, session, isPastDeadline(session.deadlineAt, new Date()) ? 'expired' : 'submitted');
      }
      return sessionView(m, session);
    });
  }
}

// ---------- Recetas ----------

async function ownedBlueprint(m: EntityManager, ownerId: string, id: string): Promise<QuizBlueprint> {
  const blueprint = await m.findOne(QuizBlueprint, { where: { id, ownerId } });
  if (!blueprint) throw rpcError(404, 'No se encontró la receta.');
  return blueprint;
}

const blueprintConfig = (b: QuizBlueprint): QuizConfig => ({
  questionCount: b.questionCount,
  timeLimitSeconds: b.timeLimitSeconds,
  scopeNodeIds: b.scopeNodeIds ?? [],
  selectionStrategy: b.selectionStrategy,
  settings: quizSettings(b.settings),
});

const blueprintColumns = (c: QuizConfig) => ({
  questionCount: c.questionCount,
  timeLimitSeconds: c.timeLimitSeconds,
  scopeNodeIds: c.scopeNodeIds,
  selectionStrategy: c.selectionStrategy,
  settings: c.settings,
});

const blueprintView = (b: QuizBlueprint): QuizBlueprintView => ({
  id: b.id,
  materialId: b.materialId,
  name: b.name,
  ...blueprintConfig(b),
  createdAt: b.createdAt.toISOString(),
  updatedAt: b.updatedAt.toISOString(),
});

/** Los capítulos del alcance tienen que ser del material. */
async function assertScope(m: EntityManager, materialId: string, nodeIds: string[]): Promise<void> {
  if (nodeIds.length === 0) return;
  const found = await m.count(OutlineNode, { where: { id: In(nodeIds), materialId } });
  if (found !== nodeIds.length) throw rpcError(400, 'Algún capítulo del alcance no es de este material.');
}

// ---------- Sesiones ----------

async function lockedSession(m: EntityManager, ownerId: string, id: string): Promise<QuizSession> {
  const session = await m.findOne(QuizSession, { where: { id, ownerId }, lock: { mode: 'pessimistic_write' } });
  if (!session) throw rpcError(404, 'No se encontró la prueba.');
  return session;
}

async function closeIfDue(m: EntityManager, session: QuizSession): Promise<void> {
  if (session.status === 'in_progress' && isPastDeadline(session.deadlineAt, new Date())) await closeSession(m, session, 'expired');
}

/** Cierra las pruebas en curso con el plazo vencido (al abrir la pantalla o retomar una receta). */
async function expireDue(m: EntityManager, where: { ownerId: string; materialId?: string; blueprintId?: string }): Promise<void> {
  const due = await m.find(QuizSession, {
    where: { ...where, status: 'in_progress', deadlineAt: LessThan(new Date(Date.now() - DEADLINE_GRACE_MS)) },
    lock: { mode: 'pessimistic_write' },
  });
  for (const session of due) await closeSession(m, session, 'expired');
}

/** Cierra la sesión: las sin responder quedan incorrectas y se calcula la nota. Actualiza `session`. */
async function closeSession(m: EntityManager, session: QuizSession, status: Exclude<QuizSessionStatus, 'in_progress'>): Promise<void> {
  await m.update(QuizSessionItem, { sessionId: session.id, answeredAt: IsNull() }, { isCorrect: false });
  const correct = await m.count(QuizSessionItem, { where: { sessionId: session.id, isCorrect: true } });
  const changes = {
    status,
    submittedAt: status === 'expired' && session.deadlineAt ? session.deadlineAt : new Date(),
    correctCount: correct,
    score: quizScore(correct, session.questionTotal),
  };
  await m.update(QuizSession, { id: session.id }, changes);
  Object.assign(session, changes);
}

/** Preguntas de las últimas N pruebas cerradas del material: el sorteo las deja para el final. */
async function recentQuestionIds(m: EntityManager, ownerId: string, materialId: string, sessions: number): Promise<Set<string>> {
  if (sessions <= 0) return new Set();
  const last = await m.find(QuizSession, {
    where: { ownerId, materialId, status: In(['submitted', 'expired']) },
    order: { startedAt: 'DESC' },
    take: sessions,
    select: { id: true },
  });
  if (last.length === 0) return new Set();
  const items = await m.find(QuizSessionItem, { where: { sessionId: In(last.map((s) => s.id)) }, select: { questionId: true } });
  return new Set(items.map((i) => i.questionId));
}

async function answeredCounts(m: EntityManager, sessionIds: string[]): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return new Map();
  const rows = await m
    .createQueryBuilder(QuizSessionItem, 'i')
    .select('i.sessionId', 'sessionId')
    .addSelect('COUNT(*)::int', 'answered')
    .where('i.sessionId IN (:...ids)', { ids: sessionIds })
    .andWhere('i.answeredAt IS NOT NULL')
    .groupBy('i.sessionId')
    .getRawMany<{ sessionId: string; answered: number }>();
  return new Map(rows.map((r) => [r.sessionId, Number(r.answered)]));
}

const sessionSummary = (s: QuizSession, answered: number): QuizSessionSummary => ({
  id: s.id,
  blueprintId: s.blueprintId,
  name: s.name,
  status: s.status,
  startedAt: s.startedAt.toISOString(),
  deadlineAt: s.deadlineAt?.toISOString() ?? null,
  submittedAt: s.submittedAt?.toISOString() ?? null,
  total: s.questionTotal,
  answered,
  correctCount: s.status === 'in_progress' && quizSettings(s.config?.settings).feedbackMode === 'end' ? null : s.correctCount,
  score: s.status === 'in_progress' ? null : s.score,
  durationSeconds: s.status === 'in_progress' ? null : quizDuration(s.startedAt, s.submittedAt),
  scopeNodeIds: s.config?.scopeNodeIds ?? [],
  recipeId: recipeOf(s.blueprintId, s.config),
});

// ---------- Estadística ----------

const CLOSED: QuizSessionStatus[] = ['submitted', 'expired'];

/** 400 si la zona horaria no existe (la manda el navegador). */
function assertTimeZone(timeZone: string): void {
  try {
    weekStart(new Date(), timeZone);
  } catch {
    throw rpcError(400, `Zona horaria desconocida: ${timeZone}`);
  }
}

/** Una respuesta de una prueba cerrada del material, con su pregunta y capítulo. */
interface ClosedAnswer {
  questionId: string;
  nodeId: string | null;
  record: AnswerRecord;
}

/** Todas las respuestas de las pruebas cerradas del material (las sin responder, como incorrectas). */
async function closedAnswers(m: EntityManager, ownerId: string, materialId: string): Promise<ClosedAnswer[]> {
  const rows = await m
    .createQueryBuilder(QuizSessionItem, 'i')
    .innerJoin(QuizSession, 's', 's.id = i.sessionId')
    .innerJoin(Question, 'q', 'q.id = i.questionId')
    .select('i.questionId', 'questionId')
    .addSelect('q.nodeId', 'nodeId')
    .addSelect('i.isCorrect', 'isCorrect')
    .addSelect('COALESCE(i.answeredAt, s.submittedAt, s.startedAt)', 'at')
    .where('s.ownerId = :ownerId', { ownerId })
    .andWhere('s.materialId = :materialId', { materialId })
    .andWhere('s.status IN (:...closed)', { closed: CLOSED })
    .getRawMany<{ questionId: string; nodeId: string | null; isCorrect: boolean | null; at: Date | string }>();
  return rows.map((r) => ({ questionId: r.questionId, nodeId: r.nodeId, record: { correct: r.isCorrect === true, at: new Date(r.at) } }));
}

/** Los conceptos de cada pregunta. */
async function conceptLinks(m: EntityManager, questionIds: readonly string[]): Promise<Map<string, string[]>> {
  const ids = [...new Set(questionIds)];
  const links = ids.length ? await m.find(QuestionConcept, { where: { questionId: In(ids) } }) : [];
  const out = new Map<string, string[]>();
  for (const l of links) out.set(l.questionId, [...(out.get(l.questionId) ?? []), l.conceptId]);
  return out;
}

function recordsByConcept(answers: readonly ClosedAnswer[], conceptsOf: ReadonlyMap<string, string[]>): Map<string, AnswerRecord[]> {
  const out = new Map<string, AnswerRecord[]>();
  for (const a of answers) {
    for (const conceptId of conceptsOf.get(a.questionId) ?? []) out.set(conceptId, [...(out.get(conceptId) ?? []), a.record]);
  }
  return out;
}

/**
 * Historial de cada candidata para `weak_first` y `unseen_first`: sus respuestas y el nivel de
 * sus conceptos, calculado con todas las respuestas del material.
 */
async function questionHistory(m: EntityManager, ownerId: string, materialId: string, candidateIds: readonly string[]): Promise<Map<string, QuestionHistory>> {
  const answers = await closedAnswers(m, ownerId, materialId);
  const conceptsOf = await conceptLinks(m, [...candidateIds, ...answers.map((a) => a.questionId)]);
  const byConcept = recordsByConcept(answers, conceptsOf);
  const byQuestion = new Map<string, AnswerRecord[]>();
  for (const a of answers) byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a.record]);
  const levelOf = new Map([...byConcept].map(([id, records]) => [id, mastery(records).level]));
  return new Map(
    candidateIds.map((id) => [
      id,
      { answers: byQuestion.get(id) ?? [], conceptLevels: (conceptsOf.get(id) ?? []).map((c) => levelOf.get(c) ?? 'unpracticed') },
    ]),
  );
}

/**
 * Dominio por capítulo y por concepto con todas las respuestas de las pruebas cerradas del
 * material (las sin responder cuentan como incorrectas, igual que en la nota), e intentos por receta.
 */
async function quizStats(
  m: EntityManager,
  ownerId: string,
  materialId: string,
  chapters: { nodeId: string; number: number | null; title: string; approved: number }[],
  timeZone: string,
): Promise<QuizStats> {
  const closed = await m.find(QuizSession, {
    where: { ownerId, materialId, status: In(CLOSED) },
    select: { id: true, blueprintId: true, config: true, startedAt: true, submittedAt: true, score: true },
  });
  const answers = closed.length ? await closedAnswers(m, ownerId, materialId) : [];

  const byNode = new Map<string, { records: AnswerRecord[]; seen: Set<string> }>();
  for (const a of answers) {
    if (!a.nodeId) continue;
    const entry = byNode.get(a.nodeId) ?? { records: [], seen: new Set<string>() };
    entry.records.push(a.record);
    entry.seen.add(a.questionId);
    byNode.set(a.nodeId, entry);
  }

  const conceptsOf = await conceptLinks(m, answers.map((a) => a.questionId));
  // Los conceptos con respuestas y los aprobados sin practicar (el mapa de dominio los muestra todos).
  const conceptIds = [...new Set([...conceptsOf.values()].flat())];
  const concepts = await m.find(Concept, {
    where: [{ materialId, reviewStatus: 'approved' }, ...(conceptIds.length ? [{ id: In(conceptIds) }] : [])],
  });
  const byConcept = recordsByConcept(answers, conceptsOf);

  return {
    closedSessions: closed.length,
    answered: answers.length,
    correct: answers.filter((a) => a.record.correct).length,
    // Los capítulos con preguntas aprobadas o con respuestas (aunque ya no tengan aprobadas).
    chapters: chapters
      .filter((c) => c.approved > 0 || byNode.has(c.nodeId))
      .map((c) => ({
        nodeId: c.nodeId,
        number: c.number,
        title: c.title,
        approved: c.approved,
        seen: byNode.get(c.nodeId)?.seen.size ?? 0,
        ...mastery(byNode.get(c.nodeId)?.records ?? []),
      })),
    concepts: concepts
      .filter((c) => c.reviewStatus !== 'retired')
      .map((c) => ({ conceptId: c.id, name: c.name, nodeId: c.nodeId, sourceRefs: c.sourceRefs, ...mastery(byConcept.get(c.id) ?? []) })),
    weeks: weeklyStats(
      answers.map((a) => a.record),
      closed.map((s) => s.submittedAt ?? s.startedAt),
      timeZone,
      new Date(),
    ),
    recipes: recipeStats(
      closed.map((s) => ({ id: s.id, recipeId: recipeOf(s.blueprintId, s.config), startedAt: s.startedAt, score: s.score ?? 0 })),
    ),
  };
}

/**
 * La prueba como la ve la interfaz. Las alternativas van en el orden sorteado y sin decir cuál
 * es la correcta; el resultado de una pregunta aparece cuando se respondió o la prueba se cerró.
 */
async function sessionView(m: EntityManager, session: QuizSession): Promise<QuizSessionView> {
  const items = await m.find(QuizSessionItem, { where: { sessionId: session.id }, order: { position: 'ASC' } });
  const questionIds = items.map((i) => i.questionId);
  const questions = questionIds.length ? await m.find(Question, { where: { id: In(questionIds) } }) : [];
  const options = questionIds.length ? await m.find(QuestionOption, { where: { questionId: In(questionIds) } }) : [];
  const closed = session.status !== 'in_progress';
  const settings = quizSettings(session.config.settings);
  const reveals = (i: QuizSessionItem) => revealsResult(settings.feedbackMode, closed, i.answeredAt !== null);
  const shown = items.filter(reveals);
  const reviewOf = await reviewData(m, questions.filter((q) => shown.some((i) => i.questionId === q.id)));
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const optionById = new Map(options.map((o) => [o.id, o]));

  const views: QuizItemView[] = items.map((item) => {
    const q = questionById.get(item.questionId)!;
    const reveal = reveals(item);
    const selected = item.selectedOptionIds ?? [];
    return {
      id: item.id,
      position: item.position,
      type: q.type,
      stem: q.stem,
      difficulty: q.difficulty,
      options: item.optionOrder.map((id) => optionById.get(id)).filter((o): o is QuestionOption => !!o).map((o) => ({ id: o.id, text: o.text })),
      selectedOptionIds: item.selectedOptionIds,
      answeredAt: item.answeredAt?.toISOString() ?? null,
      timeSpentMs: item.timeSpentMs,
      result: reveal
        ? {
            isCorrect: item.isCorrect === true,
            correctOptionIds: item.optionOrder.filter((id) => optionById.get(id)?.isCorrect),
            feedback: selected
              .map((id) => optionById.get(id))
              .filter((o): o is QuestionOption => !!o)
              .map((o) => ({ optionId: o.id, text: o.feedback, isCorrect: o.isCorrect })),
            explanation: q.explanation,
            review: reviewOf(q),
          }
        : null,
    };
  });
  return {
    ...sessionSummary(session, items.filter((i) => i.answeredAt).length),
    materialId: session.materialId,
    config: { ...session.config, settings },
    serverNow: new Date().toISOString(),
    warnings: session.warnings ?? [],
    items: views,
  };
}

/** Dónde repasar cada pregunta: su capítulo, sus páginas y sus conceptos. */
async function reviewData(m: EntityManager, questions: Question[]) {
  const ids = questions.map((q) => q.id);
  const links = ids.length ? await m.find(QuestionConcept, { where: { questionId: In(ids) } }) : [];
  const concepts = links.length ? await m.find(Concept, { where: { id: In([...new Set(links.map((l) => l.conceptId))]) } }) : [];
  const nodeIds = [...new Set(questions.map((q) => q.nodeId).filter((id): id is string => id !== null))];
  const nodes = nodeIds.length ? await m.find(OutlineNode, { where: { id: In(nodeIds) } }) : [];
  const conceptById = new Map(concepts.map((c) => [c.id, c]));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  return (q: Question) => {
    const node = q.nodeId ? nodeById.get(q.nodeId) : undefined;
    return {
      node: node ? { id: node.id, number: node.number, title: node.title } : null,
      sourceRefs: q.sourceRefs,
      concepts: links
        .filter((l) => l.questionId === q.id)
        .map((l) => conceptById.get(l.conceptId))
        .filter((c): c is Concept => !!c)
        .map((c) => ({ name: c.name, sourceRefs: c.sourceRefs })),
    };
  };
}

/** «Repaso parte II» → «Repaso parte II (repetición)», sin acumular el sufijo. */
const REPEAT_SUFFIX = ' (repetición)';
const repeatName = (name: string) => `${name.endsWith(REPEAT_SUFFIX) ? name.slice(0, -REPEAT_SUFFIX.length) : name}`.slice(0, 120 - REPEAT_SUFFIX.length) + REPEAT_SUFFIX;

/** Guarda la sesión y sus preguntas, en el orden dado, con las alternativas barajadas si corresponde. */
async function createSession(
  m: EntityManager,
  input: { ownerId: string; materialId: string; blueprintId: string | null; name: string; config: QuizConfig; questions: { id: string; version: number }[]; warnings: string[] },
): Promise<QuizSession> {
  const { config, questions } = input;
  const ids = questions.map((q) => q.id);
  const options = await m.find(QuestionOption, { where: { questionId: In(ids) }, order: { position: 'ASC' }, select: { id: true, questionId: true } });
  const now = new Date();
  let session: QuizSession;
  try {
    session = await m.save(
      m.create(QuizSession, {
        ownerId: input.ownerId,
        materialId: input.materialId,
        blueprintId: input.blueprintId,
        name: input.name,
        config,
        status: 'in_progress',
        warnings: input.warnings,
        startedAt: now,
        deadlineAt: deadlineFor(now, config.timeLimitSeconds),
        questionTotal: questions.length,
        correctCount: 0,
        score: null,
      }),
    );
  } catch (error) {
    // Otra pestaña empezó la misma receta al mismo tiempo (UQ_quiz_sessions_in_progress).
    if (isUniqueViolation(error)) throw rpcError(409, 'Ya tienes esta prueba en curso: vuelve a abrirla desde Pruebas.');
    throw error;
  }
  await m.insert(
    QuizSessionItem,
    questions.map((q, i) => {
      const own = options.filter((o) => o.questionId === q.id).map((o) => o.id);
      return {
        sessionId: session.id,
        questionId: q.id,
        questionVersion: q.version,
        position: i + 1,
        optionOrder: config.settings.shuffleOptions ? shuffle(own) : own,
      };
    }),
  );
  return session;
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}
