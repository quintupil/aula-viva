/** Llamadas de edición al api-gateway: cuadernos, materiales, plantillas, estructura, cola y revisión. */
import { ApiError, messageFrom, request } from '../auth/api'

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Error inesperado')

export type NotebookStatus = 'planned' | 'in_progress' | 'paused' | 'completed' | 'archived'
export type SourceStatus = 'pending' | 'processing' | 'processed' | 'approved' | 'failed' | 'discarded'
export type JobStatus = 'queued' | 'claimed' | 'completed' | 'failed' | 'cancelled'

export const NOTEBOOK_STATUS_LABELS: Record<NotebookStatus, string> = {
  planned: 'Pendiente',
  in_progress: 'En curso',
  paused: 'Pausado',
  completed: 'Terminado',
  archived: 'Archivado',
}
export const SOURCE_STATUS_LABELS: Record<SourceStatus, string> = {
  pending: 'Pendiente',
  processing: 'Procesando',
  processed: 'Por revisar',
  approved: 'Aprobado',
  failed: 'Error',
  discarded: 'Descartado',
}
export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: 'En cola',
  claimed: 'Tomado',
  completed: 'Completado',
  failed: 'Fallido',
  cancelled: 'Cancelado',
}
export const JOB_TASK_LABELS: Record<string, string> = {
  format_and_summarize: 'Formatear y sintetizar',
  summarize_book_chapter: 'Sintetizar capítulo de libro',
  translate_book_chapter: 'Traducir capítulo de libro',
  summarize_doc_page: 'Sintetizar página de documentación',
  extract_pdf_outline: 'Leer el PDF (índice y texto)',
  generate_study_guide: 'Generar la guía de estudio',
  generate_guiding_questions: 'Generar preguntas guía',
  propose_book_outline: 'Proponer el índice del libro',
  generate_quiz: 'Generar preguntas de prueba',
  translate_text: 'Traducir el texto',
  synthesize_text: 'Sintetizar el texto',
  digest_text: 'Resumir el texto',
  format_text: 'Formatear el texto',
}

export type SourceKind = 'transcript' | 'markdown' | 'pdf' | 'url' | 'text'
export type FieldType = 'text' | 'url' | 'number' | 'date'

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  transcript: 'Transcripción',
  markdown: 'Markdown',
  text: 'Texto',
  pdf: 'PDF',
  url: 'Página web',
}
export const FIELD_TYPE_LABELS: Record<FieldType, string> = { text: 'Texto', url: 'URL', number: 'Número', date: 'Fecha' }
/** Tareas que una plantilla puede encolar (las demás llegan con sus fases). */
export const TEMPLATE_TASKS = ['format_and_summarize', 'summarize_book_chapter', 'translate_book_chapter', 'summarize_doc_page'] as const

export interface TemplateLevel {
  kind: string
  label: string
  plural: string
  numbered: boolean
  sources?: SourceKind[]
  tasks?: string[]
}
export interface TemplateField {
  key: string
  label: string
  type: FieldType
  required?: boolean
}
export interface TemplateView {
  id: string
  key: string
  name: string
  description: string | null
  icon: string | null
  codePrefix: string
  outlineImport: 'udemy' | null
  levels: TemplateLevel[]
  fields: TemplateField[]
  system: boolean
  materials: number
}
export type TemplateForm = Omit<TemplateView, 'id' | 'system' | 'materials'>

export interface NodeRow {
  id: string
  parentId: string | null
  kind: string
  level: number
  number: number | null
  title: string
  slug: string | null
  hasSummary: boolean
  /** Archivos y enlaces del nodo (D10). */
  attachmentCount: number
  /** D11-a: cuándo se marcó como leído, y segundos de lectura. */
  readAt: string | null
  readingSeconds: number
  source: {
    id: string
    kind: SourceKind
    status: SourceStatus
    statusReason: string | null
    chars: number
    updatedAt: string
  } | null
  job: { id: string; status: JobStatus; error: string | null } | null
  children: NodeRow[]
}
export interface MaterialDetail {
  id: string
  notebookId: string
  notebookSlug: string
  notebookTitle: string
  categorySlug: string | null
  templateKey: string
  code: string | null
  title: string
  shortTitle: string | null
  status: NotebookStatus
  startDate: string | null
  repoUrl: string | null
  fields: Record<string, string | number>
}
export interface OutlineView {
  material: MaterialDetail
  template: TemplateView
  nodes: NodeRow[]
}
export interface MaterialRef {
  id: string
  code: string | null
  title: string
  notebookId: string
  notebookTitle: string
}
export interface OutlineImportResult {
  dryRun: boolean
  sections: { created: number; existing: number }
  chapters: { created: number; existing: number }
  parsed: { number: number; title: string; chapters: { number: number; title: string }[] }[]
  warnings: string[]
}
export interface JobView {
  id: string
  task: string
  processor: string
  status: JobStatus
  attempts: number
  maxAttempts: number
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  material: MaterialRef
  node: { id: string; number: number | null; title: string } | null
  sourceId: string | null
}
export interface ReviewItem {
  id: string
  kind: string
  title: string
  version: number
  generatedBy: string
  contentMd: string
  createdAt: string
  material: MaterialRef | null
  node: { id: string; number: number | null; title: string } | null
  /** La versión que el borrador reemplaza al aprobarse (D10-b). */
  replaces: { version: number; generatedBy: string } | null
}
export interface SourceDetail {
  id: string
  title: string
  status: SourceStatus
  statusReason: string | null
  rawText: string
  updatedAt: string
}

export interface MaterialForm {
  templateKey: string
  /** Cuaderno existente; vacío: se crea uno con `notebookTitle` y `categorySlug`. */
  notebookId: string
  notebookTitle: string
  categorySlug: string
  title: string
  shortName: string
  status: NotebookStatus
  startDate: string
  repoUrl: string
  fields: Record<string, string>
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})
const query = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString()
  return q ? `?${q}` : ''
}

// ─── Tablero de tareas (D16) ──────────────────────────────────────────────────

export const TODO_STATUSES = ['backlog', 'todo', 'doing', 'done'] as const
export type TodoStatus = (typeof TODO_STATUSES)[number]
/** Se envía completa: el enlace que no viene se quita. */
export interface TodoInput {
  title: string
  description: string
  status: TodoStatus
  /** A qué se refiere: como mucho uno de los tres. */
  notebookId: string | null
  materialId: string | null
  nodeId: string | null
}
export interface Todo extends TodoInput {
  id: string
  position: number
  completedAt: string | null
  createdAt: string
}

type Created = { id: string; code: string; notebookId: string; notebookSlug: string }

// ─── El capítulo (D10) ────────────────────────────────────────────────────────

/** Textos que se piden a Claude Code desde el texto del capítulo (D15). */
export type TextKind = 'formatted_text' | 'translation' | 'synthesis' | 'digest'
export type TextBase = 'text' | 'formatted' | 'original'
export type ChapterEditableKind = 'summary' | 'formatted_transcript' | 'guiding_questions' | TextKind

export interface TextJob {
  id: string
  status: JobStatus
  from: TextBase
  error: string | null
  createdAt: string
  progress: { done: number; total: number } | null
}
export interface ChapterTextsView {
  materialCode: string | null
  bases: Record<TextBase, { characters: number; spanish: boolean } | null>
  suggested: Record<TextKind, TextBase | null>
  texts: Record<TextKind, { text: ChapterArtifact | null; job: TextJob | null }>
  comparable: 'translation' | 'text' | null
}
export interface ComparisonRow {
  base: string
  translation: string
  /** El original cambió después de traducir este párrafo. */
  baseChanged: boolean
}
export interface ComparisonView {
  base: { kind: TextBase; id: string; version: number | null; editable: boolean; notice: 'changed' | 'old_version' | null }
  translation: Omit<ChapterArtifact, 'contentMd'> & { kind: 'translation' | 'summary' }
  exact: boolean
  rows: ComparisonRow[]
}

export interface ChapterArtifact {
  id: string
  title: string
  contentMd: string
  version: number
  reviewStatus: 'draft' | 'approved' | 'discarded'
  /** `user`, `original` (partió del texto original), `claude_code` o `migration`. */
  generatedBy: string
  updatedAt: string
}

export interface ChapterNote {
  slug: string
  title: string
  contentMd: string
  version: number
  createdAt: string
  updatedAt: string
}

export interface ChapterDetail {
  node: { id: string; number: number | null; title: string; kind: string; label: string }
  material: { id: string; code: string | null; title: string }
  summary: ChapterArtifact | null
  formattedTranscript: ChapterArtifact | null
  /** Preguntas para leer antes del capítulo (libros, fase 4, iteración 2). */
  guidingQuestions: ChapterArtifact | null
  notes: ChapterNote[]
  /** Laboratorios del capítulo (D14). */
  labs: ChapterNote[]
  source: { id: string; status: SourceStatus } | null
  attachments: Attachment[]
  /** Leído y tiempo de lectura (D11-a). */
  reading: ChapterReading
  /** Libro en PDF (fase 4): páginas del capítulo en el archivo, si el material tiene PDF. */
  pdf: { page: number; pageEnd: number | null } | null
}

// ---------- Libros en PDF (fase 4) ----------

export interface BookChapterDraft {
  number: number
  title: string
  /** Páginas del archivo (1 = primera página del PDF), no las impresas. */
  pageStart: number
  pageEnd: number
}
export interface BookPartDraft {
  number: number
  title: string
  chapters: BookChapterDraft[]
}
export interface BookOutline {
  parts: BookPartDraft[]
  chapters: BookChapterDraft[]
}
export interface BookView {
  materialId: string
  levels: { top: string; child: string }
  pdf: {
    sourceId: string
    fileId: string
    filename: string
    sizeBytes: number
    status: SourceStatus
    statusReason: string | null
    pageCount: number | null
    textPages: number | null
    images: number
    extractedAt: string | null
    warnings: string[]
  } | null
  job: { id: string; status: JobStatus; attempts: number; maxAttempts: number; error: string | null } | null
  /** Estructura propuesta: del índice del PDF (bookmarks) o de Claude Code. */
  proposal: BookOutline | null
  proposalBy: 'bookmarks' | 'claude_code' | null
  /** Último pedido del índice a Claude Code. */
  outlineRequest: BookTaskState | null
  /** Guía de estudio del libro: el último trabajo y la versión vigente. */
  studyGuide: { task: BookTaskState | null; artifact: ChapterArtifact | null }
  /** Capítulos con texto, cuántos tienen preguntas guía y cuántos esperan un trabajo que las genera. */
  guidingQuestions: { chapters: number; withQuestions: number; queued: number }
  /** La estructura que ya existe (solo los nodos con páginas). */
  current: BookOutline
  /** Número impreso de cada página (`labels[0]` = página 1); vacío si el PDF no los trae. */
  labels: (string | null)[]
}
export interface BookTaskState {
  jobId: string
  status: JobStatus
  error: string | null
}
// ---------- Fase 6, iteración 1: banco de preguntas ----------

export type QuestionType = 'single_choice' | 'multiple_choice' | 'true_false' | 'open'
export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: 'Selección única',
  multiple_choice: 'Selección múltiple',
  true_false: 'Verdadero o falso',
  open: 'Abierta',
}
export interface SourceRef {
  pages?: string
  section?: string
}
export interface QuestionBankChapter {
  nodeId: string
  number: number | null
  title: string
  hasText: boolean
  approved: number
  draft: number
  concepts: number
  queued: boolean
  /** Otro trabajo activo en el texto del capítulo (traducción, preguntas guía). */
  busyWith: string | null
}
export interface QuestionBankView {
  materialId: string
  chapterLabel: string
  chapters: QuestionBankChapter[]
  totals: { approved: number; draft: number; concepts: number; queued: number }
}
export interface ReviewQuestion {
  id: string
  type: QuestionType
  stem: string
  difficulty: number
  explanation: string
  sourceRefs: SourceRef[]
  concepts: string[]
  options: { id: string; text: string; isCorrect: boolean; feedback: string }[]
}
/** Una pregunta del banco para editarla, en cualquier estado. */
export interface EditableQuestion extends ReviewQuestion {
  materialId: string
  nodeId: string | null
  reviewStatus: 'draft' | 'approved' | 'retired'
  version: number
}
/** Lo que se envía al editar: las mismas alternativas (por id), con sus cambios. */
export type QuestionEdit = Pick<ReviewQuestion, 'stem' | 'difficulty' | 'explanation' | 'sourceRefs' | 'options'>
export interface ReviewQuestionGroup {
  jobId: string | null
  createdAt: string
  material: MaterialRef | null
  node: { id: string; number: number | null; title: string } | null
  newConcepts: { id: string; name: string; description: string | null; sourceRefs: SourceRef[] }[]
  questions: ReviewQuestion[]
}
export interface QuestionReviewResult {
  approved?: number
  discarded?: number
  conceptsApproved?: number
  conceptsRemoved?: number
}
// ---------- Fase 6, iteración 2: pruebas ----------

export type QuizSessionStatus = 'in_progress' | 'submitted' | 'expired' | 'abandoned'
export const QUIZ_STATUS_LABELS: Record<QuizSessionStatus, string> = {
  in_progress: 'En curso',
  submitted: 'Entregada',
  expired: 'Se acabó el tiempo',
  abandoned: 'Abandonada',
}
export type FeedbackMode = 'immediate' | 'end'
export const FEEDBACK_MODE_LABELS: Record<FeedbackMode, string> = {
  immediate: 'feedback al responder',
  end: 'feedback al entregar',
}
/** Cómo se eligen las preguntas. `spaced` todavía no existe en la API. */
export type SelectionStrategy = 'random' | 'weak_first' | 'unseen_first' | 'spaced'
/** Las que se pueden elegir, con su nombre y su explicación. */
export const SELECTION_STRATEGY_OPTIONS: { value: Exclude<SelectionStrategy, 'spaced'>; label: string; hint: string }[] = [
  { value: 'random', label: 'Al azar', hint: 'evita las de tus últimas pruebas' },
  { value: 'weak_first', label: 'Mis puntos débiles primero', hint: 'las que fallaste y las de conceptos débiles' },
  { value: 'unseen_first', label: 'Las que no he visto primero', hint: 'después, las que respondiste hace más tiempo' },
]
export const SELECTION_STRATEGY_LABELS: Record<SelectionStrategy, string> = {
  random: 'al azar',
  weak_first: 'puntos débiles primero',
  unseen_first: 'no vistas primero',
  spaced: 'repaso espaciado',
}
export interface QuizSettings {
  feedbackMode: FeedbackMode
  shuffleOptions: boolean
  avoidRecent: number
}
export interface QuizConfig {
  questionCount: number
  timeLimitSeconds: number | null
  scopeNodeIds: string[]
  selectionStrategy: SelectionStrategy
  settings: QuizSettings
}
/** Lo que se envía al crear una receta o empezar una prueba rápida. */
export interface QuizConfigForm {
  questionCount: number
  timeLimitSeconds: number | null
  scopeNodeIds: string[]
  selectionStrategy: Exclude<SelectionStrategy, 'spaced'>
  feedbackMode: FeedbackMode
  shuffleOptions: boolean
  avoidRecent: number
}
export interface QuizBlueprint extends QuizConfig {
  id: string
  materialId: string
  name: string
  createdAt: string
  updatedAt: string
}
export interface QuizSessionSummary {
  id: string
  blueprintId: string | null
  name: string
  status: QuizSessionStatus
  startedAt: string
  deadlineAt: string | null
  submittedAt: string | null
  total: number
  answered: number
  /** null mientras una prueba con feedback al entregar sigue en curso. */
  correctCount: number | null
  score: number | null
  durationSeconds: number | null
  /** Capítulos que abarca; vacío = todo el material. */
  scopeNodeIds: string[]
  /** La receta de la que sale (también si es una repetición). */
  recipeId: string | null
}
export type MasteryLevel = 'unpracticed' | 'weak' | 'improving' | 'mastered'
export interface MasteryStat {
  answered: number
  correct: number
  rate: number | null
  /** Acierto de las últimas 10 respuestas: decide el nivel. */
  recentRate: number | null
  level: MasteryLevel
  lastAt: string | null
}
export interface QuizChapterStat extends MasteryStat {
  nodeId: string
  number: number | null
  title: string
  approved: number
  seen: number
}
export interface QuizConceptStat extends MasteryStat {
  conceptId: string
  name: string
  nodeId: string | null
  sourceRefs: SourceRef[]
}
export interface QuizRecipeStat {
  blueprintId: string
  attempts: number
  bestScore: number | null
  lastScore: number | null
  scores: { sessionId: string; startedAt: string; score: number }[]
}
export interface QuizStats {
  closedSessions: number
  answered: number
  correct: number
  chapters: QuizChapterStat[]
  concepts: QuizConceptStat[]
  recipes: QuizRecipeStat[]
  /** Acierto por semana (lunes a domingo, en la zona del navegador), de la primera a la actual. */
  weeks: QuizWeekStat[]
}
export interface QuizWeekStat {
  /** Lunes de la semana, `YYYY-MM-DD`. */
  weekStart: string
  sessions: number
  answered: number
  correct: number
  rate: number | null
}
/** Por qué una pregunta merece revisión: muy difícil, obvia, o con una alternativa que nadie marca. */
export type QuestionFlag = 'too_hard' | 'too_easy' | 'dead_distractor'
export interface QuestionQuality {
  questionId: string
  stem: string
  nodeId: string | null
  asked: number
  answered: number
  correct: number
  rate: number | null
  flags: QuestionFlag[]
  options: { optionId: string; text: string; isCorrect: boolean; picks: number }[]
}
export interface QuestionBankQuality {
  approved: number
  asked: number
  questions: QuestionQuality[]
}
export interface QuizOverview {
  materialId: string
  chapterLabel: string
  approvedQuestions: number
  /** Todos los capítulos; los que no tienen aprobadas traen con qué explicar por qué. */
  chapters: { nodeId: string; number: number | null; title: string; approved: number; draft: number; hasText: boolean; queued: boolean; busyWith: string | null }[]
  blueprints: QuizBlueprint[]
  sessions: QuizSessionSummary[]
  stats: QuizStats
}
export interface QuizItemResult {
  isCorrect: boolean
  correctOptionIds: string[]
  feedback: { optionId: string; text: string; isCorrect: boolean }[]
  explanation: string
  review: {
    node: { id: string; number: number | null; title: string } | null
    sourceRefs: SourceRef[]
    concepts: { name: string; sourceRefs: SourceRef[] }[]
  }
}
export interface QuizItem {
  id: string
  position: number
  type: QuestionType
  stem: string
  difficulty: number
  options: { id: string; text: string }[]
  selectedOptionIds: string[] | null
  answeredAt: string | null
  timeSpentMs: number | null
  result: QuizItemResult | null
}
export interface QuizSession extends QuizSessionSummary {
  materialId: string
  config: QuizConfig
  serverNow: string
  warnings: string[]
  items: QuizItem[]
}
export interface QuizAnswer {
  item: QuizItem
  answered: number
  correctCount: number | null
  total: number
}

/** «pp. 324–326 · Linearizabilidad»: una página es «p.», un rango o una lista, «pp.». */
export const formatRefs = (refs: SourceRef[]) =>
  refs
    .map((r) => [r.pages ? `${/[–—\-,]/.test(r.pages) ? 'pp.' : 'p.'} ${r.pages}` : '', r.section ?? ''].filter(Boolean).join(' · '))
    .join('; ')

export interface BookQueueResult {
  queued: number
  skipped: string[]
}
export interface ParsedToc {
  outline: BookOutline
  ignored: number
  warnings: string[]
}
export interface BookConfirmResult {
  /** Nodos de la estructura anterior que se borraron (solo al reemplazar). */
  removed: number
  parts: { created: number; updated: number }
  chapters: { created: number; updated: number }
  sources: { created: number; updated: number; unchanged: number; kept: number }
  jobs: number
  /** La guía de estudio quedó en la cola. */
  studyGuide: boolean
  warnings: string[]
}

export const bookPdfUrl = (materialId: string, page?: number) =>
  `/api/materials/${materialId}/book/pdf?inline=1${page ? `#page=${page}` : ''}`

export interface ChapterReading {
  readAt: string | null
  totalSeconds: number
  sessions: number
}
export interface ReadingSession {
  id: string
  startedAt: string
  activeSeconds: number
}
export interface MaterialReading {
  chapters: number
  read: number
  totalSeconds: number
  lastReadAt: string | null
}

/** Duración legible: «45 s», «12 min», «1 h 05 min». */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s} s`
  const minutes = Math.floor(s / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`
}

/** Archivo o enlace adjunto a un capítulo (D10, iteración 2). */
export interface Attachment {
  id: string
  kind: 'file' | 'link'
  title: string
  description: string | null
  url: string | null
  file: { filename: string; contentType: string; sizeBytes: number } | null
  /** PDF o imagen: se puede abrir en el navegador. */
  inline: boolean
  /** Imagen que muestra algún texto del material, vigente o de su historial (D14). */
  embedded: boolean
  position: number
  createdAt: string
}

/** Tamaño legible: 512 KB, 3.4 MB, 500 MB. */
export const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  const mb = bytes / 1024 / 1024
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`
}

let limitsRequest: Promise<{ maxBytes: number }> | null = null

/**
 * Tamaño máximo por archivo que acepta el servidor (`FILES_MAX_BYTES`). Se pide una vez por
 * sesión de la página; si falla, se vuelve a pedir la próxima vez.
 */
export function attachmentLimits(): Promise<{ maxBytes: number }> {
  limitsRequest ??= request<{ maxBytes: number }>('/attachments/limits').catch((error: unknown) => {
    limitsRequest = null
    throw error
  })
  return limitsRequest
}

/** Dónde cuelga un adjunto: un capítulo o el material entero. */
export type AttachmentScope = { node: string } | { material: string }
const scopePath = (scope: AttachmentScope) => ('node' in scope ? `/nodes/${scope.node}` : `/materials/${scope.material}`)

/** Una versión del historial de la síntesis o de la transcripción formateada. */
export interface ChapterArtifactVersion extends ChapterArtifact {
  isCurrent: boolean
}

export const attachmentDownloadUrl = (id: string, inline = false) =>
  `/api/attachments/${id}/download${inline ? '?inline=1' : ''}`

/**
 * Sube un archivo con XMLHttpRequest, porque `fetch` no informa el avance de una subida.
 * `onProgress` recibe de 0 a 1. Devuelve también cómo cancelarla.
 */
export function uploadAttachment(
  scope: AttachmentScope,
  file: File,
  onProgress: (fraction: number) => void,
): { promise: Promise<Attachment>; abort: () => void } {
  return uploadFile<Attachment>(`/api${scopePath(scope)}/attachments`, file, onProgress)
}

/** El PDF de un libro (fase 4): reemplaza el anterior, si tenía. */
export function uploadBookPdf(
  materialId: string,
  file: File,
  onProgress: (fraction: number) => void,
): { promise: Promise<{ sourceId: string; jobId: string }>; abort: () => void } {
  return uploadFile(`/api/materials/${materialId}/book/pdf`, file, onProgress)
}

function uploadFile<T>(url: string, file: File, onProgress: (fraction: number) => void): { promise: Promise<T>; abort: () => void } {
  const xhr = new XMLHttpRequest()
  const promise = new Promise<T>((resolve, reject) => {
    xhr.open('POST', url)
    xhr.withCredentials = true
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as T)
      else if (xhr.status === 413) reject(new ApiError(413, 'El archivo supera el tamaño máximo permitido.'))
      else reject(new ApiError(xhr.status, messageFrom(xhr.response, xhr.status)))
    }
    xhr.onerror = () => reject(new ApiError(0, 'No se pudo conectar con el servidor'))
    xhr.onabort = () => reject(new ApiError(0, 'Subida cancelada'))
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
  return { promise, abort: () => xhr.abort() }
}

export const studioApi = {
  createCategory: (name: string) => request<{ id: string; slug: string; name: string }>('/categories', json('POST', { name })),

  createNotebook: (body: { title: string; categorySlug?: string; description?: string }) =>
    request<{ id: string; slug: string }>('/notebooks', json('POST', body)),
  updateNotebook: (id: string, body: { title?: string; categorySlug?: string | null; description?: string }) =>
    request<{ id: string; slug: string }>(`/notebooks/${id}`, json('PATCH', body)),
  deleteNotebook: (id: string) => request<void>(`/notebooks/${id}`, json('DELETE')),

  createMaterial: (form: MaterialForm) => {
    const { notebookId, notebookTitle, categorySlug, ...rest } = form
    return request<Created>(
      '/materials',
      json('POST', notebookId ? { ...rest, notebookId } : { ...rest, notebookTitle: notebookTitle || undefined, categorySlug }),
    )
  },
  updateMaterial: (
    id: string,
    body: Partial<Pick<MaterialForm, 'title' | 'status' | 'startDate' | 'repoUrl' | 'fields' | 'notebookId'>>,
  ) => request<Created>(`/materials/${id}`, json('PATCH', body)),
  deleteMaterial: (id: string) => request<void>(`/materials/${id}`, json('DELETE')),
  /** Empieza un material planificado: recibe su código y pasa a «en curso». */
  startMaterial: (id: string, shortName?: string) =>
    request<Created>(`/materials/${id}/start`, json('POST', shortName ? { shortName } : {})),

  /** Notas de un material en Markdown: el título es su primer `# `. */
  createNote: (materialId: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/materials/${materialId}/notes`, json('POST', { contentMd })),
  updateNote: (materialId: string, slug: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/materials/${materialId}/notes/${encodeURIComponent(slug)}`, json('PUT', { contentMd })),
  deleteNote: (materialId: string, slug: string) =>
    request<void>(`/materials/${materialId}/notes/${encodeURIComponent(slug)}`, json('DELETE')),
  /** Laboratorios (D14): como las notas, en su propia lista. */
  createLab: (id: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/materials/${id}/labs`, json('POST', { contentMd })),
  updateLab: (id: string, slug: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/materials/${id}/labs/${encodeURIComponent(slug)}`, json('PUT', { contentMd })),
  deleteLab: (id: string, slug: string) => request<void>(`/materials/${id}/labs/${encodeURIComponent(slug)}`, json('DELETE')),

  /** El capítulo como espacio de trabajo (D10): síntesis, transcripción formateada y notas. */
  chapter: (nodeId: string) => request<ChapterDetail>(`/nodes/${nodeId}`),
  /** Guarda la síntesis o la transcripción formateada editadas: versión nueva, aprobada. */
  /** Texto original del capítulo en Markdown, sin guardarlo (D14). */
  chapterOriginal: (nodeId: string) => request<{ contentMd: string; fromPdf: boolean }>(`/nodes/${nodeId}/original`),
  chapterTexts: (nodeId: string) => request<ChapterTextsView>(`/nodes/${nodeId}/texts`),
  /** Pone en la cola la traducción, la síntesis o el resumen del capítulo (D15). */
  requestChapterText: (nodeId: string, kind: TextKind, from: TextBase) =>
    request<{ jobId: string }>(`/nodes/${nodeId}/texts/${kind}`, json('POST', { from })),
  chapterComparison: (nodeId: string) => request<ComparisonView>(`/nodes/${nodeId}/comparison`),
  saveChapterComparison: (nodeId: string, body: { baseId: string; translationId: string; rows: { base: string; translation: string }[] }) =>
    request<{ baseVersion: number | null; translationVersion: number }>(`/nodes/${nodeId}/comparison`, json('PUT', body)),
  /** `fromOriginal`: el texto parte del original del capítulo; el historial lo dice. */
  saveChapterArtifact: (nodeId: string, kind: ChapterEditableKind, contentMd: string, fromOriginal = false) =>
    request<{ id: string; version: number; action: string }>(
      `/nodes/${nodeId}/artifacts/${kind}`,
      json('PUT', { contentMd, ...(fromOriginal && { fromOriginal }) }),
    ),
  createChapterNote: (nodeId: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/nodes/${nodeId}/notes`, json('POST', { contentMd })),
  updateChapterNote: (nodeId: string, slug: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/nodes/${nodeId}/notes/${encodeURIComponent(slug)}`, json('PUT', { contentMd })),
  deleteChapterNote: (nodeId: string, slug: string) =>
    request<void>(`/nodes/${nodeId}/notes/${encodeURIComponent(slug)}`, json('DELETE')),
  createChapterLab: (id: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/nodes/${id}/labs`, json('POST', { contentMd })),
  updateChapterLab: (id: string, slug: string, contentMd: string) =>
    request<{ slug: string; title: string }>(`/nodes/${id}/labs/${encodeURIComponent(slug)}`, json('PUT', { contentMd })),
  deleteChapterLab: (id: string, slug: string) => request<void>(`/nodes/${id}/labs/${encodeURIComponent(slug)}`, json('DELETE')),
  /** Historial de la síntesis o de la transcripción formateada, de la más nueva a la más antigua. */
  chapterVersions: (nodeId: string, kind: ChapterEditableKind) =>
    request<ChapterArtifactVersion[]>(`/nodes/${nodeId}/artifacts/${kind}/versions`),
  /** Restaura una versión: su contenido pasa a ser una versión nueva, aprobada. */
  restoreChapterVersion: (nodeId: string, kind: ChapterEditableKind, version: number) =>
    request<{ id: string; version: number; action: string }>(`/nodes/${nodeId}/artifacts/${kind}/versions/${version}/restore`, json('POST')),

  // D16: tablero de tareas, cada columna en su orden.
  todos: () => request<Todo[]>('/todos'),
  createTodo: (body: TodoInput) => request<Todo>('/todos', json('POST', body)),
  /** Una tarea por capítulo, con su nombre; omite los que ya tienen una sin terminar. */
  createChapterTodos: (body: { nodeIds: string[]; status: TodoStatus; description: string }) =>
    request<{ created: number; skipped: number }>('/todos/bulk', json('POST', body)),
  updateTodo: (id: string, body: TodoInput) => request<Todo>(`/todos/${id}`, json('PUT', body)),
  /** Deja la tarea en esa columna, delante de `beforeId` (null: al final). */
  moveTodo: (id: string, status: TodoStatus, beforeId: string | null) => request<Todo>(`/todos/${id}/move`, json('POST', { status, beforeId })),
  deleteTodo: (id: string) => request<void>(`/todos/${id}`, json('DELETE')),
  /** Un grupo del tablero: quedan juntas y en ese orden. */
  moveTodos: (ids: string[], status: TodoStatus, beforeId: string | null) =>
    request<{ affected: number }>('/todos/bulk/move', json('POST', { ids, status, beforeId })),
  deleteTodos: (ids: string[]) => request<{ affected: number }>('/todos/bulk/delete', json('POST', { ids })),

  // D11-a: leído y tiempo de lectura.
  startReading: (nodeId: string) => request<ReadingSession>(`/nodes/${nodeId}/reading-sessions`, json('POST')),
  readingBeat: (sessionId: string, activeSeconds: number) =>
    request<ReadingSession>(`/reading-sessions/${sessionId}/beat`, { ...json('POST', { activeSeconds }), keepalive: true }),
  markRead: (nodeId: string, body: { sessionId?: string; activeSeconds?: number }) =>
    request<ChapterReading>(`/nodes/${nodeId}/read`, json('PUT', body)),
  unmarkRead: (nodeId: string) => request<ChapterReading>(`/nodes/${nodeId}/read`, json('DELETE')),
  materialReading: (materialId: string) => request<MaterialReading>(`/materials/${materialId}/reading`),

  attachments: (scope: AttachmentScope) => request<Attachment[]>(`${scopePath(scope)}/attachments`),
  createLink: (scope: AttachmentScope, url: string, title?: string) =>
    request<Attachment>(`${scopePath(scope)}/links`, json('POST', { url, ...(title ? { title } : {}) })),
  reorderAttachments: (scope: AttachmentScope, ids: string[]) =>
    request<Attachment[]>(`${scopePath(scope)}/attachments/order`, json('PUT', { ids })),
  updateAttachment: (id: string, body: { title?: string; description?: string | null; position?: number }) =>
    request<Attachment>(`/attachments/${id}`, json('PATCH', body)),
  deleteAttachment: (id: string) => request<void>(`/attachments/${id}`, json('DELETE')),

  book: (materialId: string) => request<BookView>(`/materials/${materialId}/book`),
  parseBookToc: (materialId: string, text: string, offset?: number) =>
    request<ParsedToc>(`/materials/${materialId}/book/toc`, json('POST', offset ? { text, offset } : { text })),
  /** Vuelve a leer el PDF (texto e imágenes); la estructura no cambia. */
  reextractBook: (materialId: string) => request<{ jobId: string }>(`/materials/${materialId}/book/reextract`, json('POST')),
  /** Rearma el texto de los capítulos (por número; vacío = todos) y los vuelve a poner en cola. */
  rebuildBook: (materialId: string, chapters: number[]) =>
    request<BookConfirmResult>(`/materials/${materialId}/book/rebuild`, json('POST', chapters.length ? { chapters } : {})),
  /** Con `replace` se borra antes la estructura actual (409 si ya tiene contenido propio). */
  confirmBook: (materialId: string, outline: BookOutline, replace = false) =>
    request<BookConfirmResult>(`/materials/${materialId}/book/confirm`, json('POST', replace ? { ...outline, replace } : outline)),
  /** Vuelve a armar la guía de estudio y la pone en cola. */
  bookStudyGuide: (materialId: string) => request<BookQueueResult>(`/materials/${materialId}/book/study-guide`, json('POST')),
  /** Preguntas guía de capítulos ya procesados (por número; vacío = los que no las tienen). */
  bookGuidingQuestions: (materialId: string, chapters: number[]) =>
    request<BookQueueResult>(`/materials/${materialId}/book/guiding-questions`, json('POST', chapters.length ? { chapters } : {})),
  /** Pide a Claude Code que proponga el índice del libro. */
  requestBookOutline: (materialId: string) => request<{ jobId: string }>(`/materials/${materialId}/book/outline-request`, json('POST')),

  templates: () => request<TemplateView[]>('/material-templates'),
  createTemplate: (form: TemplateForm) => request<{ id: string; key: string }>('/material-templates', json('POST', form)),
  updateTemplate: (id: string, form: Partial<TemplateForm>) => {
    const { key: _key, ...changes } = form
    return request<{ id: string; key: string }>(`/material-templates/${id}`, json('PATCH', changes))
  },
  deleteTemplate: (id: string) => request<void>(`/material-templates/${id}`, json('DELETE')),

  outline: (materialId: string) => request<OutlineView>(`/materials/${materialId}/outline`),
  importOutline: (materialId: string, text: string, dryRun: boolean) =>
    request<OutlineImportResult>(`/materials/${materialId}/outline/import`, json('POST', { text, dryRun })),
  createNode: (materialId: string, body: { kind: string; title: string; number?: number; parentId?: string }) =>
    request<{ id: string }>(`/materials/${materialId}/nodes`, json('POST', body)),
  updateNode: (id: string, body: { title?: string; number?: number; parentId?: string | null }) =>
    request<{ id: string }>(`/nodes/${id}`, json('PATCH', body)),
  deleteNode: (id: string) => request<void>(`/nodes/${id}`, json('DELETE')),

  ingestTranscript: (nodeId: string, text: string, filename?: string) =>
    request<{ sourceId: string; status: SourceStatus; changed: boolean }>(
      `/nodes/${nodeId}/transcript`,
      json('POST', { text, filename }),
    ),
  source: (id: string) => request<SourceDetail>(`/sources/${id}`),
  reprocessSource: (id: string) => request<unknown>(`/sources/${id}/reprocess`, json('POST')),
  discardSource: (id: string) => request<unknown>(`/sources/${id}/discard`, json('POST')),

  jobs: (params: { status?: JobStatus; materialId?: string } = {}) => request<JobView[]>(`/jobs${query(params)}`),
  retryJob: (id: string) => request<unknown>(`/jobs/${id}/retry`, json('POST')),
  cancelJob: (id: string) => request<unknown>(`/jobs/${id}/cancel`, json('POST')),

  questionBank: (materialId: string) => request<QuestionBankView>(`/materials/${materialId}/questions/bank`),
  generateQuestions: (materialId: string, chapters: number[], count?: number) =>
    request<BookQueueResult>(
      `/materials/${materialId}/questions/generate`,
      json('POST', { ...(chapters.length ? { chapters } : {}), ...(count ? { count } : {}) }),
    ),
  reviewQuestions: (materialId?: string) => request<ReviewQuestionGroup[]>(`/review/questions${query({ materialId })}`),
  approveQuestions: (ids: string[]) => request<QuestionReviewResult>('/questions/approve', json('POST', { ids })),
  discardQuestions: (ids: string[]) => request<QuestionReviewResult>('/questions/discard', json('POST', { ids })),
  getQuestion: (id: string) => request<EditableQuestion>(`/questions/${id}`),
  editQuestion: (id: string, body: QuestionEdit) => request<EditableQuestion>(`/questions/${id}`, json('PUT', body)),
  retireQuestion: (id: string) => request<EditableQuestion>(`/questions/${id}/retire`, json('POST', {})),
  restoreQuestion: (id: string) => request<EditableQuestion>(`/questions/${id}/restore`, json('POST', {})),

  quizOverview: (materialId: string) =>
    request<QuizOverview>(`/materials/${materialId}/quizzes?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`),
  quizQuality: (materialId: string) => request<QuestionBankQuality>(`/materials/${materialId}/questions/quality`),
  createQuizBlueprint: (materialId: string, body: QuizConfigForm & { name: string }) =>
    request<QuizBlueprint>(`/materials/${materialId}/quiz-blueprints`, json('POST', body)),
  updateQuizBlueprint: (id: string, body: QuizConfigForm & { name: string }) => request<QuizBlueprint>(`/quiz-blueprints/${id}`, json('PUT', body)),
  deleteQuizBlueprint: (id: string) => request<unknown>(`/quiz-blueprints/${id}`, json('DELETE')),
  startQuiz: (body: { blueprintId: string } | ({ materialId: string } & QuizConfigForm)) => request<QuizSession>('/quiz-sessions', json('POST', body)),
  quizSession: (id: string) => request<QuizSession>(`/quiz-sessions/${id}`),
  answerQuiz: (id: string, itemId: string, selectedOptionIds: string[]) =>
    request<QuizAnswer>(`/quiz-sessions/${id}/items/${itemId}`, json('PUT', { selectedOptionIds })),
  repeatQuiz: (id: string, body: { timeLimitSeconds?: number | null; feedbackMode?: FeedbackMode } = {}) =>
    request<QuizSession>(`/quiz-sessions/${id}/repeat`, json('POST', body)),
  submitQuiz: (id: string) => request<QuizSession>(`/quiz-sessions/${id}/submit`, json('POST')),

  review: (materialId?: string) => request<ReviewItem[]>(`/review${query({ materialId })}`),
  approveArtifact: (id: string, contentMd?: string) =>
    request<unknown>(`/artifacts/${id}/approve`, json('POST', contentMd === undefined ? {} : { contentMd })),
  discardArtifact: (id: string) => request<unknown>(`/artifacts/${id}/discard`, json('POST')),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('/auth/password', json('PATCH', { currentPassword, newPassword })),

  // Fase 3: tokens de API (CLI y Claude Code por MCP). El token solo llega al crearlo.
  listTokens: () => request<ApiToken[]>('/tokens'),
  createToken: (body: { name: string; scopes: ApiTokenScope[]; expiresInDays?: number }) =>
    request<ApiToken & { token: string }>('/tokens', json('POST', body)),
  deleteToken: (id: string) => request<void>(`/tokens/${id}`, { method: 'DELETE' }),
}

export type ApiTokenScope = 'content:read' | 'content:write' | 'jobs:process'
export const API_TOKEN_SCOPE_LABELS: Record<ApiTokenScope, string> = {
  'jobs:process': 'Procesar la cola por MCP (Claude Code)',
  'content:read': 'Leer contenido por la API',
  'content:write': 'Cargar contenido por la API (aula importar, aula migrar)',
}
export interface ApiToken {
  id: string
  name: string
  keyId: string
  scopes: ApiTokenScope[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
}

// ---------- Visor de avance del roadmap (D11) ----------

export type ChapterStage = 'none' | 'queued' | 'review' | 'summarized' | 'read' | 'failed'
export interface ProgressChapter {
  nodeId: string
  number: number | null
  title: string
  slug: string | null
  /** Tiene síntesis y por eso página propia (`/modulos/:slug`). */
  hasPage: boolean
  stage: ChapterStage
}
export interface ProgressSection {
  nodeId: string | null
  number: number | null
  title: string
  chapters: ProgressChapter[]
}
export interface MaterialProgress {
  materialId: string
  code: string
  chapters: number
  stages: Record<ChapterStage, number>
  readingSeconds: number
  next: ProgressChapter | null
  lastActivityAt: string | null
  pacePerWeek: number | null
  weeksLeft: number | null
  /** Días con actividad de las últimas 12 semanas (`AAAA-MM-DD`, en la zona del navegador). */
  days: { day: string; seconds: number; read: number }[]
  sections: ProgressSection[]
}

let progressRequest: Promise<MaterialProgress[]> | null = null

/**
 * Avance de cada material empezado. Se pide una vez y se comparte (Roadmap y cuadernos);
 * `fresh` lo vuelve a pedir, por ejemplo al entrar al Roadmap.
 */
export function loadProgress(fresh = false): Promise<MaterialProgress[]> {
  if (fresh || !progressRequest) {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    progressRequest = request<{ materials: MaterialProgress[] }>(`/progress?tz=${encodeURIComponent(tz)}`)
      .then((r) => r.materials)
      .catch((error: unknown) => {
        progressRequest = null
        throw error
      })
  }
  return progressRequest
}
