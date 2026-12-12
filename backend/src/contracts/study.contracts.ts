/**
 * Contratos del estudio (fase 6, doc/as-to-be/14-pruebas-y-dominio.md). Iteración 1: el banco
 * de preguntas. Claude Code genera conceptos y preguntas con alternativas (`generate_quiz` y la
 * herramienta MCP `aula_guardar_preguntas`); quedan en borrador y se aprueban en Revisión.
 */
import { Type } from 'class-transformer';
import type { JobTask } from './content.contracts.js';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** `open` queda para la iteración 4 (la corrige el worker): el agente todavía no puede guardarla. */
export const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'true_false', 'open'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: 'Selección única',
  multiple_choice: 'Selección múltiple',
  true_false: 'Verdadero o falso',
  open: 'Abierta',
};
/** Tipos que acepta `aula_guardar_preguntas` en la iteración 1. */
export const GENERATED_QUESTION_TYPES = ['single_choice', 'multiple_choice', 'true_false'] as const;

/** Estado de una pregunta o un concepto del banco: solo los `approved` se usan en las pruebas. */
export const BANK_STATUSES = ['draft', 'approved', 'retired'] as const;
export type BankStatus = (typeof BANK_STATUSES)[number];

/** Dónde se explica algo: las páginas impresas (`"324–330"`) y, si sirve, la sección. */
export interface SourceRef {
  pages?: string;
  section?: string;
}

// ---------- Lo que entrega el agente (aula_guardar_preguntas) ----------

export interface ConceptInput {
  name: string;
  description?: string;
  sourceRefs?: SourceRef[];
}

export interface OptionInput {
  text: string;
  isCorrect: boolean;
  feedback: string;
}

export interface QuestionInput {
  type: QuestionType;
  stem: string;
  difficulty: number;
  /** Nombres de conceptos: nuevos (en `concepts`) o que ya existen en el capítulo. */
  concepts: string[];
  explanation: string;
  sourceRefs: SourceRef[];
  options: OptionInput[];
}

export interface SaveQuestionsDto {
  jobId: string;
  concepts: ConceptInput[];
  questions: QuestionInput[];
  /** Borra antes las preguntas en borrador que guardó este trabajo. */
  replace?: boolean;
}

export interface SavedQuestionsView {
  jobId: string;
  saved: number;
  /** Preguntas que no se guardaron porque ya estaban en el banco (o repetidas en la llamada). */
  skipped: string[];
  conceptsCreated: number;
  /** Preguntas en borrador de este trabajo después de guardar. */
  jobDrafts: number;
}

/** Contexto del banco que recibe el agente al tomar un `generate_quiz`. */
export interface QuestionBankContext {
  requested: number;
  concepts: { name: string; description: string | null; status: BankStatus }[];
  /** Enunciados que ya existen en el capítulo (no retirados): no hay que repetirlos. */
  stems: string[];
}

// ---------- Web ----------

/** Pedir preguntas de prueba de capítulos con texto (por número; vacío = los que no tienen). */
export class GenerateQuestionsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsInt({ each: true }) @Min(0, { each: true }) chapters?: number[];
  @IsOptional() @IsInt() @Min(1) @Max(30) count?: number;
}

export interface QuestionQueueResult {
  queued: number;
  skipped: string[];
}

export class QuestionIdsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids: string[];
}

export interface QuestionBankChapter {
  nodeId: string;
  number: number | null;
  title: string;
  hasText: boolean;
  approved: number;
  draft: number;
  concepts: number;
  /** Hay un `generate_quiz` en cola o tomado para este capítulo. */
  queued: boolean;
  /** Otro trabajo activo en el texto del capítulo: mientras siga, no se pueden pedir sus preguntas. */
  busyWith: JobTask | null;
}

export interface QuestionBankView {
  materialId: string;
  /** Etiqueta del nivel de los capítulos («Capítulo», «Clase»…). */
  chapterLabel: string;
  chapters: QuestionBankChapter[];
  totals: { approved: number; draft: number; concepts: number; queued: number };
}

export interface ReviewQuestionOption {
  id: string;
  text: string;
  isCorrect: boolean;
  feedback: string;
}

export interface ReviewQuestion {
  id: string;
  type: QuestionType;
  stem: string;
  difficulty: number;
  explanation: string;
  sourceRefs: SourceRef[];
  concepts: string[];
  options: ReviewQuestionOption[];
}

/** Preguntas en borrador de un mismo trabajo (un capítulo), para revisarlas juntas. */
export interface ReviewQuestionGroup {
  jobId: string | null;
  createdAt: string;
  material: { id: string; code: string | null; title: string; notebookId: string; notebookTitle: string } | null;
  node: { id: string; number: number | null; title: string } | null;
  /** Conceptos en borrador que usan estas preguntas (se aprueban con ellas). */
  newConcepts: { id: string; name: string; description: string | null; sourceRefs: SourceRef[] }[];
  questions: ReviewQuestion[];
}

// ---------- Editar y retirar preguntas (iteración 3) ----------

/** Una pregunta del banco para editarla: en borrador, aprobada o retirada. */
export interface EditableQuestion extends ReviewQuestion {
  materialId: string;
  nodeId: string | null;
  reviewStatus: BankStatus;
  version: number;
}

/** Una alternativa editada: la misma (por su id), con otro texto, feedback o corrección. */
export class EditQuestionOptionDto {
  @IsUUID() id: string;
  @IsString() @MaxLength(500) text: string;
  @IsBoolean() isCorrect: boolean;
  @IsString() @MaxLength(1000) feedback: string;
}

export class SourceRefDto {
  @IsOptional() @IsString() @MaxLength(200) pages?: string;
  @IsOptional() @IsString() @MaxLength(200) section?: string;
}

/**
 * Editar una pregunta. Las alternativas son las mismas (no se agregan ni se quitan: las pruebas
 * ya hechas guardan sus ids); el tipo y los conceptos no cambian.
 */
export class EditQuestionDto {
  @IsString() @MaxLength(2000) stem: string;
  @IsInt() @Min(1) @Max(3) difficulty: number;
  @IsString() @MaxLength(2000) explanation: string;
  @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => SourceRefDto) sourceRefs: SourceRefDto[];
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => EditQuestionOptionDto) options: EditQuestionOptionDto[];
}

export interface QuestionReviewResult {
  approved?: number;
  discarded?: number;
  conceptsApproved?: number;
  conceptsRemoved?: number;
}

// ---------- Iteración 2: recetas y pruebas (D13-c, D13-d, D13-e) ----------

/** Estrategias de sorteo. `spaced` (repaso espaciado) todavía no se acepta. */
export const SELECTION_STRATEGIES = ['random', 'weak_first', 'unseen_first', 'spaced'] as const;
export type SelectionStrategy = (typeof SELECTION_STRATEGIES)[number];
export const AVAILABLE_STRATEGIES = ['random', 'weak_first', 'unseen_first'] as const;

export const QUIZ_SESSION_STATUSES = ['in_progress', 'submitted', 'expired', 'abandoned'] as const;
export type QuizSessionStatus = (typeof QUIZ_SESSION_STATUSES)[number];

/** Cuándo se ve el feedback: al responder cada pregunta, o recién al entregar la prueba. */
export const FEEDBACK_MODES = ['immediate', 'end'] as const;
export type FeedbackMode = (typeof FEEDBACK_MODES)[number];

/** Opciones de `settings` (jsonb): crecen sin cambiar el esquema (D13-c). */
export interface QuizSettings {
  /** `end`: las respuestas se pueden cambiar hasta entregar y el resultado se ve al final. */
  feedbackMode: FeedbackMode;
  /** Barajar las alternativas al sortear (por omisión, sí). */
  shuffleOptions: boolean;
  /** No repetir preguntas de las últimas N pruebas cerradas del material, mientras alcancen (por omisión, 2). */
  avoidRecent: number;
}

/** La configuración completa de una prueba: la de la receta, o la de una prueba rápida. */
export interface QuizConfig {
  questionCount: number;
  /** null: sin límite de tiempo. */
  timeLimitSeconds: number | null;
  /** Capítulos del alcance; vacío = todo el material. */
  scopeNodeIds: string[];
  selectionStrategy: SelectionStrategy;
  settings: QuizSettings;
  /** Solo en la copia de una repetición: la receta de la prueba original, para contar sus intentos. */
  originBlueprintId?: string | null;
}

/** Campos de la configuración en un DTO plano (sin objetos anidados que validar). */
export class QuizConfigDto {
  @IsOptional() @IsInt() @Min(1) @Max(100) questionCount?: number;
  /** null o ausente: sin límite. Entre 1 minuto y 24 horas. */
  @IsOptional() @IsInt() @Min(60) @Max(86_400) timeLimitSeconds?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsUUID('all', { each: true }) scopeNodeIds?: string[];
  @IsOptional() @IsIn(AVAILABLE_STRATEGIES) selectionStrategy?: SelectionStrategy;
  @IsOptional() @IsBoolean() shuffleOptions?: boolean;
  @IsOptional() @IsIn(FEEDBACK_MODES) feedbackMode?: FeedbackMode;
  @IsOptional() @IsInt() @Min(0) @Max(20) avoidRecent?: number;
}

export class QuizBlueprintDto extends QuizConfigDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
}

/** Empezar una prueba: con una receta guardada, o rápida con su configuración. */
export class StartQuizDto extends QuizConfigDto {
  @IsOptional() @IsUUID() blueprintId?: string;
  @IsOptional() @IsUUID() materialId?: string;
}

export class AnswerQuizItemDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(6) @IsUUID('all', { each: true }) selectedOptionIds: string[];
}

export interface QuizBlueprintView extends QuizConfig {
  id: string;
  materialId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuizSessionSummary {
  id: string;
  blueprintId: string | null;
  /** Nombre de la receta al empezar (o «Prueba rápida»). */
  name: string;
  status: QuizSessionStatus;
  startedAt: string;
  deadlineAt: string | null;
  submittedAt: string | null;
  total: number;
  answered: number;
  /** null mientras una prueba con feedback al final sigue en curso (no se revela). */
  correctCount: number | null;
  /** 0 a 1; null mientras la prueba sigue en curso. */
  score: number | null;
  /** Cuánto se demoró, del inicio a la entrega (o al plazo); null mientras sigue en curso. */
  durationSeconds: number | null;
  /** Capítulos que abarca la prueba; vacío = todo el material. */
  scopeNodeIds: string[];
  /** La receta de la que sale: la suya, o la de la prueba original si es una repetición. */
  recipeId: string | null;
}

export interface QuizChapter {
  nodeId: string;
  number: number | null;
  title: string;
  /** Preguntas aprobadas del capítulo: las que se pueden sortear. */
  approved: number;
  /** Para explicar por qué un capítulo sin aprobadas no se puede elegir. */
  draft: number;
  hasText: boolean;
  queued: boolean;
  busyWith: JobTask | null;
}

/** Pantalla «Pruebas» de un material: recetas, capítulos con preguntas e historial. */
export interface QuizOverview {
  materialId: string;
  chapterLabel: string;
  approvedQuestions: number;
  chapters: QuizChapter[];
  blueprints: QuizBlueprintView[];
  sessions: QuizSessionSummary[];
  stats: QuizStats;
}

/** Cómo vas en un tema, según tus respuestas en las pruebas cerradas. */
export type MasteryLevel = 'unpracticed' | 'weak' | 'improving' | 'mastered';

export interface MasteryStat {
  /** Respuestas en pruebas cerradas (las sin responder cuentan como incorrectas). */
  answered: number;
  correct: number;
  /** 0 a 1; null sin respuestas. */
  rate: number | null;
  /** Acierto de las últimas respuestas: muestra si vas mejorando. */
  recentRate: number | null;
  level: MasteryLevel;
  lastAt: string | null;
}

export interface QuizChapterStat extends MasteryStat {
  nodeId: string;
  number: number | null;
  title: string;
  /** Preguntas aprobadas del capítulo y cuántas de ellas ya te salieron alguna vez. */
  approved: number;
  seen: number;
}

export interface QuizConceptStat extends MasteryStat {
  conceptId: string;
  name: string;
  nodeId: string | null;
  sourceRefs: SourceRef[];
}

/** Intentos de una receta (con sus repeticiones). */
export interface QuizRecipeStat {
  blueprintId: string;
  attempts: number;
  bestScore: number | null;
  lastScore: number | null;
  /** Notas en orden cronológico. */
  scores: { sessionId: string; startedAt: string; score: number }[];
}

/** Estadística del material: dominio por capítulo y por concepto, e intentos por receta. */
export interface QuizStats {
  closedSessions: number;
  answered: number;
  correct: number;
  chapters: QuizChapterStat[];
  concepts: QuizConceptStat[];
  recipes: QuizRecipeStat[];
  /** Acierto por semana (lunes a domingo, en la zona horaria pedida), de la primera a la actual. */
  weeks: QuizWeekStat[];
}

/** Una semana de pruebas: respuestas (las sin responder cuentan como incorrectas) y pruebas cerradas. */
export interface QuizWeekStat {
  /** Lunes de la semana, `YYYY-MM-DD`. */
  weekStart: string;
  sessions: number;
  answered: number;
  correct: number;
  /** null sin respuestas. */
  rate: number | null;
}

// ---------- Calidad del banco (iteración 3) ----------

/** Por qué una pregunta merece revisión. */
export type QuestionFlag = 'too_hard' | 'too_easy' | 'dead_distractor';

export interface QuestionQualityOption {
  optionId: string;
  text: string;
  isCorrect: boolean;
  /** Veces que se marcó en las pruebas cerradas. */
  picks: number;
}

export interface QuestionQuality {
  questionId: string;
  stem: string;
  nodeId: string | null;
  /** Veces que salió en una prueba cerrada, y cuántas se respondió y se acertó. */
  asked: number;
  answered: number;
  correct: number;
  /** Acierto sobre las veces que salió (las sin responder cuentan como incorrectas). */
  rate: number | null;
  flags: QuestionFlag[];
  options: QuestionQualityOption[];
}

/** Calidad del banco de un material: las preguntas aprobadas que ya salieron en pruebas cerradas. */
export interface QuestionBankQuality {
  approved: number;
  /** Aprobadas que salieron al menos una vez. */
  asked: number;
  questions: QuestionQuality[];
}

/** Dónde repasar una pregunta: su capítulo, sus páginas y los conceptos que evalúa. */
export interface QuizReview {
  node: { id: string; number: number | null; title: string } | null;
  sourceRefs: SourceRef[];
  concepts: { name: string; sourceRefs: SourceRef[] }[];
}

/** Lo que se ve de una pregunta después de responderla (o al cerrar la prueba). */
export interface QuizItemResult {
  isCorrect: boolean;
  correctOptionIds: string[];
  /** El feedback de cada alternativa elegida (correcta o no). */
  feedback: { optionId: string; text: string; isCorrect: boolean }[];
  explanation: string;
  review: QuizReview;
}

export interface QuizItemView {
  id: string;
  position: number;
  type: QuestionType;
  stem: string;
  difficulty: number;
  /** En el orden en que se muestran; sin decir cuál es la correcta. */
  options: { id: string; text: string }[];
  selectedOptionIds: string[] | null;
  answeredAt: string | null;
  /** Tiempo dedicado a la pregunta (se suma si la respuesta se cambia). */
  timeSpentMs: number | null;
  /** Solo si ya se respondió o la prueba está cerrada. */
  result: QuizItemResult | null;
}

export interface QuizSessionView extends QuizSessionSummary {
  materialId: string;
  config: QuizConfig;
  /** Hora del servidor al responder: la interfaz la usa para corregir la cuenta regresiva. */
  serverNow: string;
  /** Avisos al empezar (p. ej. el banco no alcanzó para la cantidad pedida). */
  warnings: string[];
  items: QuizItemView[];
}

/** Respuesta a una pregunta: el resultado y cómo va la prueba. */
export interface QuizAnswerView {
  item: QuizItemView;
  answered: number;
  correctCount: number | null;
  total: number;
}
