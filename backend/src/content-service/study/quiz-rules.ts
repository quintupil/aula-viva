/**
 * Reglas puras de las pruebas (fase 6, iteración 2; doc/as-to-be/14-pruebas-y-dominio.md).
 * Sin base de datos: configuración, sorteo, corrección, plazo y nota.
 */
import {
  FEEDBACK_MODES,
  type MasteryLevel,
  type MasteryStat,
  type QuestionFlag,
  type QuestionQuality,
  type QuestionType,
  type QuizConfig,
  type QuizConfigDto,
  type QuizRecipeStat,
  type QuizSettings,
  type QuizWeekStat,
  type SelectionStrategy,
} from '../../contracts/study.contracts.js';

export const QUIZ_DEFAULTS = { questionCount: 10, avoidRecent: 2, shuffleOptions: true, feedbackMode: 'immediate' } as const;
/** Margen para una respuesta que salió a tiempo pero llegó tarde por la red (D13-e). */
export const DEADLINE_GRACE_MS = 3_000;
/** Tope del tiempo que se registra por pregunta (una pestaña olvidada no infla la cifra). */
export const MAX_TIME_SPENT_MS = 60 * 60 * 1000;

export type Random = () => number;

/** Settings con sus valores por omisión (una receta vieja puede no traer alguno). */
export function quizSettings(raw: Partial<QuizSettings> | null | undefined): QuizSettings {
  return {
    feedbackMode: FEEDBACK_MODES.includes(raw?.feedbackMode as never) ? raw!.feedbackMode! : QUIZ_DEFAULTS.feedbackMode,
    shuffleOptions: typeof raw?.shuffleOptions === 'boolean' ? raw.shuffleOptions : QUIZ_DEFAULTS.shuffleOptions,
    avoidRecent: Number.isInteger(raw?.avoidRecent) && raw!.avoidRecent! >= 0 ? raw!.avoidRecent! : QUIZ_DEFAULTS.avoidRecent,
  };
}

/** Configuración completa a partir del DTO (validado por class-validator), con los valores por omisión. */
export function quizConfig(dto: QuizConfigDto, base?: QuizConfig): QuizConfig {
  const settings = quizSettings({
    feedbackMode: dto.feedbackMode ?? base?.settings.feedbackMode,
    shuffleOptions: dto.shuffleOptions ?? base?.settings.shuffleOptions,
    avoidRecent: dto.avoidRecent ?? base?.settings.avoidRecent,
  });
  return {
    questionCount: dto.questionCount ?? base?.questionCount ?? QUIZ_DEFAULTS.questionCount,
    timeLimitSeconds: dto.timeLimitSeconds !== undefined ? (dto.timeLimitSeconds ?? null) : (base?.timeLimitSeconds ?? null),
    scopeNodeIds: [...new Set(dto.scopeNodeIds ?? base?.scopeNodeIds ?? [])],
    selectionStrategy: dto.selectionStrategy ?? base?.selectionStrategy ?? 'random',
    settings,
  };
}

/** Fisher–Yates sobre una copia. */
export function shuffle<T>(items: readonly T[], random: Random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Sorteo `random`: al azar entre las candidatas, primero las que no salieron en las pruebas
 * recientes; si no alcanzan, se completa con las recientes. Devuelve los ids elegidos.
 */
export function pickQuestions(candidates: readonly string[], recent: ReadonlySet<string>, count: number, random: Random = Math.random): string[] {
  const fresh = shuffle(candidates.filter((id) => !recent.has(id)), random);
  const repeated = shuffle(candidates.filter((id) => recent.has(id)), random);
  return [...fresh, ...repeated].slice(0, count);
}

/** Avisos del sorteo: el banco no alcanzó, o hubo que repetir preguntas recientes. */
export function pickWarnings(requested: number, picked: string[], recent: ReadonlySet<string>): string[] {
  const warnings: string[] = [];
  if (picked.length < requested) {
    warnings.push(`El banco tiene ${picked.length} pregunta(s) aprobada(s) en este alcance; pediste ${requested}. Genera más en el libro y apruébalas en Revisión.`);
  }
  const repeated = picked.filter((id) => recent.has(id)).length;
  if (repeated > 0) warnings.push(`${repeated} pregunta(s) ya salieron en tus pruebas recientes: no alcanzaban las nuevas.`);
  return warnings;
}

/** Errores de forma de una respuesta: alternativas de la pregunta, y una sola donde corresponde. */
export function answerErrors(type: QuestionType, selected: readonly string[], optionIds: readonly string[]): string | null {
  const unique = new Set(selected);
  if (unique.size === 0) return 'Elige al menos una alternativa.';
  if (unique.size !== selected.length) return 'Hay alternativas repetidas.';
  if ([...unique].some((id) => !optionIds.includes(id))) return 'Alguna alternativa no es de esta pregunta.';
  if (type !== 'multiple_choice' && unique.size !== 1) return 'Esta pregunta tiene una sola respuesta: elige una alternativa.';
  return null;
}

/** Correcta si se eligieron exactamente las alternativas correctas (sin puntaje parcial). */
export function isCorrectAnswer(selected: readonly string[], correct: readonly string[]): boolean {
  const s = new Set(selected);
  return s.size === correct.length && correct.every((id) => s.has(id));
}

export const deadlineFor = (startedAt: Date, timeLimitSeconds: number | null): Date | null =>
  timeLimitSeconds ? new Date(startedAt.getTime() + timeLimitSeconds * 1000) : null;

/** Venció el plazo (con el margen de red). */
export const isPastDeadline = (deadline: Date | null, now: Date): boolean => deadline !== null && now.getTime() > deadline.getTime() + DEADLINE_GRACE_MS;

/** Tiempo dedicado a una pregunta: desde la última respuesta de la prueba (o su inicio), acotado. */
export function timeSpent(since: Date, now: Date): number {
  return Math.max(0, Math.min(MAX_TIME_SPENT_MS, now.getTime() - since.getTime()));
}

/** El resultado de una pregunta se ve al cerrar la prueba, o al responderla si el feedback es inmediato. */
export const revealsResult = (feedbackMode: QuizSettings['feedbackMode'], closed: boolean, answered: boolean): boolean =>
  closed || (answered && feedbackMode === 'immediate');

/** Segundos entre el inicio y la entrega (una prueba vencida termina en su plazo). */
export const quizDuration = (startedAt: Date, endedAt: Date | null): number | null =>
  endedAt ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)) : null;

/** Nota de 0 a 1: las preguntas sin responder cuentan como incorrectas. */
export const quizScore = (correct: number, total: number): number => (total > 0 ? Math.round((correct / total) * 1000) / 1000 : 0);

// ---------- Dominio (estadística de las pruebas cerradas) ----------

/** Respuestas que mira `recentRate`: las últimas de cada tema. */
export const RECENT_ANSWERS = 10;
/** Bajo este acierto, el tema está débil; desde `MASTERED_RATE` con `MASTERED_MIN` respuestas, dominado. */
export const WEAK_RATE = 0.6;
export const MASTERED_RATE = 0.8;
export const MASTERED_MIN = 3;

/** Una respuesta de una prueba cerrada (las sin responder vienen con `correct: false`). */
export interface AnswerRecord {
  correct: boolean;
  at: Date;
}

/** Acierto total, acierto reciente y nivel de un tema a partir de sus respuestas. */
export function mastery(answers: readonly AnswerRecord[]): MasteryStat {
  if (answers.length === 0) return { answered: 0, correct: 0, rate: null, recentRate: null, level: 'unpracticed', lastAt: null };
  const sorted = [...answers].sort((a, b) => a.at.getTime() - b.at.getTime());
  const correct = sorted.filter((a) => a.correct).length;
  const recent = sorted.slice(-RECENT_ANSWERS);
  const rate = ratio(correct, sorted.length);
  const recentRate = ratio(recent.filter((a) => a.correct).length, recent.length);
  return { answered: sorted.length, correct, rate, recentRate, level: masteryLevel(recentRate, sorted.length), lastAt: sorted.at(-1)!.at.toISOString() };
}

/** El nivel se decide con el acierto reciente: lo que importa es cómo vas ahora. */
export function masteryLevel(recentRate: number | null, answered: number): MasteryLevel {
  if (recentRate === null || answered === 0) return 'unpracticed';
  if (recentRate < WEAK_RATE) return 'weak';
  if (recentRate >= MASTERED_RATE && answered >= MASTERED_MIN) return 'mastered';
  return 'improving';
}

const ratio = (part: number, total: number) => Math.round((part / total) * 1000) / 1000;

/** Una prueba cerrada, para contar los intentos de su receta. */
export interface ClosedSessionRecord {
  id: string;
  recipeId: string | null;
  startedAt: Date;
  score: number;
}

/** Intentos por receta, en orden cronológico. */
export function recipeStats(sessions: readonly ClosedSessionRecord[]): QuizRecipeStat[] {
  const byRecipe = new Map<string, ClosedSessionRecord[]>();
  for (const s of sessions) {
    if (!s.recipeId) continue;
    byRecipe.set(s.recipeId, [...(byRecipe.get(s.recipeId) ?? []), s]);
  }
  return [...byRecipe].map(([blueprintId, list]) => {
    const sorted = [...list].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    return {
      blueprintId,
      attempts: sorted.length,
      bestScore: Math.max(...sorted.map((s) => s.score)),
      lastScore: sorted.at(-1)!.score,
      scores: sorted.map((s) => ({ sessionId: s.id, startedAt: s.startedAt.toISOString(), score: s.score })),
    };
  });
}

/** La receta de una prueba: la suya, o la de la original si es una repetición. */
export const recipeOf = (blueprintId: string | null, config: Pick<QuizConfig, 'originBlueprintId'> | null | undefined): string | null =>
  blueprintId ?? config?.originBlueprintId ?? null;

// ---------- Sorteo según el dominio (iteración 3: weak_first y unseen_first) ----------

/** Lo que se sabe de una pregunta candidata: sus respuestas y el nivel de sus conceptos. */
export interface QuestionHistory {
  /** Sus respuestas en pruebas cerradas (las sin responder, como incorrectas). */
  answers: readonly AnswerRecord[];
  /** El nivel de cada uno de sus conceptos, con todas las respuestas del material. */
  conceptLevels: readonly MasteryLevel[];
}

/** Orden de `weak_first`: primero lo débil, después lo que no se sabe, al final lo dominado. */
const WEAK_FIRST_ORDER: readonly MasteryLevel[] = ['weak', 'unpracticed', 'improving', 'mastered'];
/** Para elegir el peor nivel conocido (sin practicar no cuenta si hay otra señal). */
const WORST_ORDER: readonly MasteryLevel[] = ['weak', 'improving', 'mastered'];

/**
 * Nivel de una pregunta para `weak_first`: el peor entre el de sus propias respuestas y el de sus
 * conceptos. Una pregunta nueva de un concepto débil también es débil.
 */
export function questionLevel(history: QuestionHistory | undefined): MasteryLevel {
  if (!history) return 'unpracticed';
  const levels: MasteryLevel[] = [mastery(history.answers).level, ...history.conceptLevels];
  return WORST_ORDER.find((level) => levels.includes(level)) ?? 'unpracticed';
}

/**
 * Sorteo de una prueba según su estrategia. Devuelve los ids elegidos, en el orden del sorteo.
 * - `random`: al azar, primero las que no salieron en las pruebas recientes.
 * - `weak_first`: por nivel (débil, sin practicar, en progreso, dominado); dentro de cada nivel,
 *   primero las no recientes y al azar.
 * - `unseen_first`: primero las que nunca te tocaron, al azar; después las vistas, desde la que
 *   respondiste hace más tiempo.
 */
export function pickByStrategy(
  strategy: SelectionStrategy,
  candidates: readonly string[],
  recent: ReadonlySet<string>,
  count: number,
  history: ReadonlyMap<string, QuestionHistory>,
  random: Random = Math.random,
): string[] {
  if (strategy === 'weak_first') {
    const byLevel = new Map<MasteryLevel, string[]>();
    for (const id of candidates) {
      const level = questionLevel(history.get(id));
      byLevel.set(level, [...(byLevel.get(level) ?? []), id]);
    }
    return WEAK_FIRST_ORDER.flatMap((level) => pickQuestions(byLevel.get(level) ?? [], recent, Infinity, random)).slice(0, count);
  }
  if (strategy === 'unseen_first') {
    const lastAt = (id: string) => Math.max(...(history.get(id)?.answers ?? []).map((a) => a.at.getTime()));
    const unseen = candidates.filter((id) => !history.get(id)?.answers.length);
    const seen = shuffle(candidates.filter((id) => history.get(id)?.answers.length), random).sort((a, b) => lastAt(a) - lastAt(b));
    return [...shuffle(unseen, random), ...seen].slice(0, count);
  }
  return pickQuestions(candidates, recent, count, random);
}

/**
 * Avisos del sorteo: el banco no alcanzó, o hubo que repetir lo que la estrategia quería evitar.
 * `history` tiene una entrada por candidata.
 */
export function strategyWarnings(
  strategy: SelectionStrategy,
  requested: number,
  picked: readonly string[],
  recent: ReadonlySet<string>,
  history: ReadonlyMap<string, QuestionHistory>,
): string[] {
  if (strategy === 'random') return pickWarnings(requested, [...picked], recent);
  const warnings = pickWarnings(requested, [...picked], new Set());
  if (strategy === 'weak_first' && [...history.values()].every((h) => questionLevel(h) === 'unpracticed')) {
    warnings.push('Todavía no tienes respuestas en este alcance: las preguntas salieron al azar. Después de esta prueba ya habrá con qué elegir tus puntos débiles.');
  }
  if (strategy === 'unseen_first') {
    const seen = picked.filter((id) => history.get(id)?.answers.length).length;
    if (seen > 0) warnings.push(`${seen} pregunta(s) ya te habían tocado: no alcanzaban las que no has visto.`);
  }
  return warnings;
}

// ---------- Evolución por semana (iteración 3) ----------

/** Semanas que muestra la evolución, como máximo (hacia atrás desde la actual). */
export const MAX_WEEKS = 26;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * El lunes de la semana de `at` en la zona horaria dada, como `YYYY-MM-DD`. Lanza `RangeError`
 * si la zona no existe.
 */
export function weekStart(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return isoDay(local - WEEKDAYS.indexOf(parts.weekday) * DAY_MS);
}

const isoDay = (utcMs: number) => new Date(utcMs).toISOString().slice(0, 10);
const nextWeek = (day: string) => isoDay(Date.parse(`${day}T00:00:00Z`) + 7 * DAY_MS);

/**
 * Acierto por semana, desde la primera con actividad (o las últimas `MAX_WEEKS`) hasta la
 * actual, sin saltarse las semanas vacías. `sessions` son las fechas de entrega de las pruebas cerradas.
 */
export function weeklyStats(answers: readonly AnswerRecord[], sessions: readonly Date[], timeZone: string, now: Date): QuizWeekStat[] {
  const dates = [...answers.map((a) => a.at), ...sessions];
  if (dates.length === 0) return [];
  const last = weekStart(now, timeZone);
  const earliest = isoDay(Date.parse(`${last}T00:00:00Z`) - (MAX_WEEKS - 1) * 7 * DAY_MS);
  const first = dates.map((d) => weekStart(d, timeZone)).reduce((a, b) => (a < b ? a : b));
  const byWeek = new Map<string, QuizWeekStat>();
  for (let day = first < earliest ? earliest : first; day <= last; day = nextWeek(day)) {
    byWeek.set(day, { weekStart: day, sessions: 0, answered: 0, correct: 0, rate: null });
  }
  for (const a of answers) {
    const week = byWeek.get(weekStart(a.at, timeZone));
    if (!week) continue;
    week.answered++;
    if (a.correct) week.correct++;
  }
  for (const at of sessions) {
    const week = byWeek.get(weekStart(at, timeZone));
    if (week) week.sessions++;
  }
  return [...byWeek.values()].map((w) => ({ ...w, rate: w.answered ? ratio(w.correct, w.answered) : null }));
}

// ---------- Calidad del banco (iteración 3) ----------

/** Desde cuántas veces que salió se juzga una pregunta, y con qué acierto. */
export const HARD_MIN_ASKED = 3;
export const HARD_RATE = 0.3;
export const EASY_MIN_ASKED = 5;
/** Desde cuántas respuestas una alternativa incorrecta que nadie marca se considera inútil. */
export const DEAD_MIN_ANSWERED = 5;

export interface QualityQuestionInput {
  questionId: string;
  stem: string;
  nodeId: string | null;
  options: readonly { id: string; text: string; isCorrect: boolean }[];
}

/** Una aparición de la pregunta en una prueba cerrada. */
export interface QualityItem {
  selectedOptionIds: readonly string[] | null;
  isCorrect: boolean | null;
}

/**
 * Calidad de una pregunta con sus apariciones en pruebas cerradas:
 * - `too_hard`: salió al menos 3 veces y se acierta menos del 30 %: puede estar mal redactada o mal corregida.
 * - `too_easy`: salió al menos 5 veces y se acertó siempre: puede ser obvia.
 * - `dead_distractor`: con al menos 5 respuestas, una alternativa incorrecta nunca se marcó.
 */
export function questionQuality(question: QualityQuestionInput, items: readonly QualityItem[]): QuestionQuality {
  const answered = items.filter((i) => i.selectedOptionIds?.length);
  const correct = items.filter((i) => i.isCorrect === true).length;
  const picks = new Map<string, number>();
  for (const i of answered) for (const id of i.selectedOptionIds!) picks.set(id, (picks.get(id) ?? 0) + 1);
  const options = question.options.map((o) => ({ optionId: o.id, text: o.text, isCorrect: o.isCorrect, picks: picks.get(o.id) ?? 0 }));
  const rate = items.length ? ratio(correct, items.length) : null;
  const flags: QuestionFlag[] = [];
  if (items.length >= HARD_MIN_ASKED && rate! < HARD_RATE) flags.push('too_hard');
  if (items.length >= EASY_MIN_ASKED && rate === 1) flags.push('too_easy');
  if (answered.length >= DEAD_MIN_ANSWERED && options.some((o) => !o.isCorrect && o.picks === 0)) flags.push('dead_distractor');
  return {
    questionId: question.questionId,
    stem: question.stem,
    nodeId: question.nodeId,
    asked: items.length,
    answered: answered.length,
    correct,
    rate,
    flags,
    options,
  };
}

/** Las preguntas con avisos primero; después, de menor a mayor acierto. */
export const byQualityConcern = (a: QuestionQuality, b: QuestionQuality): number =>
  b.flags.length - a.flags.length || (a.rate ?? 1) - (b.rate ?? 1) || b.asked - a.asked;
