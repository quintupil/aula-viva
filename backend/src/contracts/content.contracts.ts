/**
 * Contratos entre el api-gateway y el content-service (cuadernos, estructura,
 * recursos, artefactos y cola de trabajos). Ver doc/as-to-be/.
 *
 * Los valores de los enums van en inglés (decisión D7); la interfaz muestra las
 * etiquetas en español de los mapas *_LABELS.
 */

/** Token de inyección del ClientProxy que el gateway usa para hablar con content-service. */
export const CONTENT_SERVICE = 'CONTENT_SERVICE';

/** Esquema de PostgreSQL del que es dueño content-service. */
export const CONTENT_SCHEMA = 'content';

/** Patrones de mensaje (request-response por TCP) que expone content-service. */
export const ContentPatterns = {
  health: 'content.health',
  catalogGet: 'content.catalog.get',
  importCatalog: 'content.import.catalog',
  roadmapCreate: 'content.roadmap.create',
  roadmapUpdate: 'content.roadmap.update',
  roadmapDelete: 'content.roadmap.delete',
  // Fase 2: cuadernos, estructura, recursos, cola y revisión.
  categoryCreate: 'content.category.create',
  notebookCreate: 'content.notebook.create',
  notebookUpdate: 'content.notebook.update',
  notebookDelete: 'content.notebook.delete',
  // Fase 2.5 (D8): materiales y plantillas de material.
  materialCreate: 'content.material.create',
  materialUpdate: 'content.material.update',
  materialDelete: 'content.material.delete',
  materialStart: 'content.material.start',
  // Notas y laboratorios de un material escritos desde la web (artefactos `note` y `lab`; el
  // mensaje lleva `kind`). Los de un capítulo usan los patrones `chapterNote*`.
  noteCreate: 'content.note.create',
  noteUpdate: 'content.note.update',
  noteDelete: 'content.note.delete',
  // D10: el capítulo (un nodo) como espacio de trabajo: detalle, edición y notas propias.
  chapterGet: 'content.chapter.get',
  chapterArtifactSave: 'content.chapter.artifactSave',
  chapterOriginal: 'content.chapter.original',
  chapterTexts: 'content.chapter.texts',
  chapterTextRequest: 'content.chapter.textRequest',
  chapterComparison: 'content.chapter.comparison',
  chapterComparisonSave: 'content.chapter.comparisonSave',
  chapterNoteCreate: 'content.chapter.noteCreate',
  chapterNoteUpdate: 'content.chapter.noteUpdate',
  chapterNoteDelete: 'content.chapter.noteDelete',
  chapterArtifactVersions: 'content.chapter.artifactVersions',
  // D11-a: capítulo leído y tiempo de lectura.
  readingStart: 'content.reading.start',
  readingBeat: 'content.reading.beat',
  chapterMarkRead: 'content.chapter.markRead',
  chapterUnmarkRead: 'content.chapter.unmarkRead',
  materialReading: 'content.material.reading',
  // D11: visor de avance del roadmap.
  progressGet: 'content.progress.get',
  // Fase 4: libros en PDF (doc/as-to-be/13-libros-pdf.md).
  bookAttachPdf: 'content.book.attachPdf',
  bookGet: 'content.book.get',
  bookParseToc: 'content.book.parseToc',
  bookConfirm: 'content.book.confirm',
  bookResolvePdf: 'content.book.resolvePdf',
  bookRebuild: 'content.book.rebuild',
  bookReextract: 'content.book.reextract',
  bookResolveImage: 'content.book.resolveImage',
  bookStudyGuide: 'content.book.studyGuide',
  bookGuidingQuestions: 'content.book.guidingQuestions',
  bookOutlineRequest: 'content.book.outlineRequest',
  // Worker (sin dueño: solo se alcanza dentro de la red de Docker).
  workerClaim: 'content.worker.claim',
  workerSavePages: 'content.worker.savePages',
  workerSavePageImages: 'content.worker.savePageImages',
  workerCompletePdf: 'content.worker.completePdf',
  workerFail: 'content.worker.fail',
  chapterArtifactRestore: 'content.chapter.artifactRestore',
  // D10, iteración 2: archivos y enlaces. Los bytes los guarda el gateway; aquí van los metadatos.
  attachmentFileCreate: 'content.attachment.fileCreate',
  attachmentLinkCreate: 'content.attachment.linkCreate',
  attachmentList: 'content.attachment.list',
  attachmentReorder: 'content.attachment.reorder',
  attachmentUpdate: 'content.attachment.update',
  attachmentDelete: 'content.attachment.delete',
  attachmentResolve: 'content.attachment.resolve',
  filesPurgeOrphans: 'content.files.purgeOrphans',
  templatesList: 'content.templates.list',
  templateCreate: 'content.template.create',
  templateUpdate: 'content.template.update',
  templateDelete: 'content.template.delete',
  outlineGet: 'content.outline.get',
  outlineImport: 'content.outline.import',
  nodeCreate: 'content.node.create',
  nodeUpdate: 'content.node.update',
  nodeDelete: 'content.node.delete',
  transcriptIngest: 'content.transcript.ingest',
  sourceGet: 'content.source.get',
  sourceReprocess: 'content.source.reprocess',
  sourceDiscard: 'content.source.discard',
  jobsList: 'content.jobs.list',
  jobRetry: 'content.job.retry',
  jobCancel: 'content.job.cancel',
  reviewList: 'content.review.list',
  artifactApprove: 'content.artifact.approve',
  artifactDiscard: 'content.artifact.discard',
  // Fase 3: procesamiento de la cola por un agente (Claude Code por MCP).
  processingList: 'content.processing.list',
  processingClaim: 'content.processing.claim',
  processingSaveArtifact: 'content.processing.saveArtifact',
  processingComplete: 'content.processing.complete',
  processingFail: 'content.processing.fail',
  processingRenew: 'content.processing.renew',
  processingReadPart: 'content.processing.readPart',
  processingProposeOutline: 'content.processing.proposeOutline',
  processingSaveQuestions: 'content.processing.saveQuestions',
  tasksList: 'content.tasks.list',
  // Fase 6, iteración 1 (doc/as-to-be/14-pruebas-y-dominio.md): banco de preguntas.
  questionsGenerate: 'content.questions.generate',
  questionsBank: 'content.questions.bank',
  questionsReview: 'content.questions.review',
  questionsApprove: 'content.questions.approve',
  questionsDiscard: 'content.questions.discard',
  questionGet: 'content.questions.get',
  questionEdit: 'content.questions.edit',
  questionRetire: 'content.questions.retire',
  questionRestore: 'content.questions.restore',
  // Fase 6, iteración 2: recetas y pruebas.
  quizOverview: 'content.quiz.overview',
  quizQuality: 'content.quiz.quality',
  quizBlueprintCreate: 'content.quiz.blueprintCreate',
  quizBlueprintUpdate: 'content.quiz.blueprintUpdate',
  quizBlueprintDelete: 'content.quiz.blueprintDelete',
  quizStart: 'content.quiz.start',
  quizSession: 'content.quiz.session',
  quizAnswer: 'content.quiz.answer',
  quizSubmit: 'content.quiz.submit',
  quizRepeat: 'content.quiz.repeat',
  // D16: tablero de tareas de la persona (no son los trabajos de la cola).
  todosList: 'content.todos.list',
  todoCreate: 'content.todos.create',
  todoBulkCreate: 'content.todos.bulkCreate',
  todoUpdate: 'content.todos.update',
  todoMove: 'content.todos.move',
  todoDelete: 'content.todos.delete',
  todoBulkMove: 'content.todos.bulkMove',
  todoBulkDelete: 'content.todos.bulkDelete',
} as const;

/** Todo mensaje a content-service lleva el dueño: el gateway lo toma de la sesión, nunca del cliente. */
export interface OwnedPayload {
  ownerId: string;
}

const labels = <const T extends string>(map: Record<T, string>) => map;

/**
 * Claves de las plantillas del sistema. Hasta la fase 2 eran el tipo del cuaderno; desde la
 * fase 2.5 (D8) cada tipo es una fila de `material_templates` y puede haber plantillas propias.
 */
export const NOTEBOOK_TYPES = ['udemy', 'book', 'docs', 'free'] as const;
export type NotebookType = (typeof NOTEBOOK_TYPES)[number];
export const NOTEBOOK_TYPE_LABELS = labels<NotebookType>({
  udemy: 'Curso de Udemy',
  book: 'Libro',
  docs: 'Documentación oficial',
  free: 'Cuaderno libre',
});

/** Ciclo de vida de un material (antes, del cuaderno). `planned` reemplaza al roadmap. */
export const MATERIAL_STATUSES = ['planned', 'in_progress', 'paused', 'completed', 'archived'] as const;
export type MaterialStatus = (typeof MATERIAL_STATUSES)[number];
/** Nombres anteriores a la fase 2.5; las migraciones viejas los usan. */
export const NOTEBOOK_STATUSES = MATERIAL_STATUSES;
export type NotebookStatus = MaterialStatus;
export const NOTEBOOK_STATUS_LABELS = labels<MaterialStatus>({
  planned: 'Planificado',
  in_progress: 'En curso',
  paused: 'Pausado',
  completed: 'Terminado',
  archived: 'Archivado',
});

/** Estado de un recurso crudo (transcripción, PDF, página, .md). */
export const SOURCE_STATUSES = ['pending', 'processing', 'processed', 'approved', 'failed', 'discarded'] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];
export const SOURCE_STATUS_LABELS = labels<SourceStatus>({
  pending: 'Pendiente de proceso',
  processing: 'Procesando',
  processed: 'Procesado, por revisar',
  approved: 'Aprobado',
  failed: 'Error',
  discarded: 'Descartado',
});

/** Estado de un trabajo de la cola de procesamiento. */
export const JOB_STATUSES = ['queued', 'claimed', 'completed', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABELS = labels<JobStatus>({
  queued: 'En cola',
  claimed: 'Tomado',
  completed: 'Completado',
  failed: 'Fallido',
  cancelled: 'Cancelado',
});

/** Quién puede tomar un trabajo (decisión D1: Claude Code primero, worker con API en la fase 6). */
export const JOB_PROCESSORS = ['claude_code', 'worker_local', 'worker_api'] as const;
export type JobProcessor = (typeof JOB_PROCESSORS)[number];

/** Revisión humana de lo generado. */
export const REVIEW_STATUSES = ['draft', 'approved', 'discarded'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const REVIEW_STATUS_LABELS = labels<ReviewStatus>({
  draft: 'Borrador',
  approved: 'Aprobado',
  discarded: 'Descartado',
});

/** Prioridad de un cuaderno (en el roadmap). */
export const PRIORITIES = ['high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS = labels<Priority>({ high: 'Alta', medium: 'Media', low: 'Baja' });

/**
 * Tipos de nodo de las plantillas del sistema. Desde la fase 2.5, el tipo de un nodo es el
 * `kind` de un nivel de la plantilla de su material (cualquier `[a-z][a-z0-9_]*`).
 */
export const NODE_KINDS = ['section', 'chapter', 'part', 'topic', 'page'] as const;
export type NodeKind = string;

/** Tipo de recurso crudo. */
export const SOURCE_KINDS = ['transcript', 'markdown', 'pdf', 'url', 'text'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Por dónde entró un recurso. */
export const SOURCE_CHANNELS = ['web', 'filesystem', 'migration', 'crawler'] as const;
export type SourceChannel = (typeof SOURCE_CHANNELS)[number];

/** Tipo de artefacto (contenido generado o escrito a mano). */
export const ARTIFACT_KINDS = [
  'formatted_transcript',
  'summary',
  'overview',
  'study_guide',
  'guiding_questions',
  'glossary',
  'mind_map',
  'reading_plan',
  'lab',
  'note',
  'notebook_summary',
  'translation',
  'synthesis',
  'digest',
  'formatted_text',
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/**
 * Documentos que solo escribe la persona, varios por capítulo o por material, cada uno con su
 * slug: notas y laboratorios (D14).
 */
export const PERSONAL_KINDS = ['note', 'lab'] as const satisfies readonly ArtifactKind[];
export type PersonalKind = (typeof PERSONAL_KINDS)[number];

/** D10, iteración 2: un adjunto es un archivo guardado o un enlace. */
export const ATTACHMENT_KINDS = ['file', 'link'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/** Tarea de un trabajo de la cola. En la fase 2 solo se encola `format_and_summarize`. */
export const JOB_TASKS = [
  'format_and_summarize',
  'extract_pdf_outline',
  'extract_pdf_text',
  'summarize_book_chapter',
  'translate_book_chapter',
  'discover_docs',
  'capture_doc_page',
  'summarize_doc_page',
  'generate_study_guide',
  'generate_flashcards',
  'generate_quiz',
  'chunk_and_embed',
  'detect_doc_changes',
  'generate_guiding_questions',
  'propose_book_outline',
  'translate_text',
  'synthesize_text',
  'digest_text',
  'format_text',
] as const;
export type JobTask = (typeof JOB_TASKS)[number];
export const JOB_TASK_LABELS = labels<JobTask>({
  format_and_summarize: 'Formatear y sintetizar',
  extract_pdf_outline: 'Extraer índice del PDF',
  extract_pdf_text: 'Extraer texto del PDF',
  summarize_book_chapter: 'Sintetizar capítulo del libro',
  translate_book_chapter: 'Traducir capítulo del libro',
  discover_docs: 'Descubrir páginas',
  capture_doc_page: 'Capturar página',
  summarize_doc_page: 'Sintetizar página',
  generate_study_guide: 'Generar guía de estudio',
  generate_flashcards: 'Generar flashcards',
  generate_quiz: 'Generar prueba',
  chunk_and_embed: 'Indexar para búsqueda',
  detect_doc_changes: 'Detectar cambios',
  generate_guiding_questions: 'Generar preguntas guía',
  propose_book_outline: 'Proponer el índice del libro',
  translate_text: 'Traducir el texto',
  synthesize_text: 'Sintetizar el texto',
  digest_text: 'Resumir el texto',
  format_text: 'Formatear el texto',
});

/** Textos que se piden a Claude Code desde el texto de un capítulo (D15) y la tarea de cada uno. */
export const TEXT_KINDS = ['formatted_text', 'translation', 'synthesis', 'digest'] as const satisfies readonly ArtifactKind[];
export type TextKind = (typeof TEXT_KINDS)[number];
export const TEXT_TASKS = {
  formatted_text: 'format_text',
  translation: 'translate_text',
  synthesis: 'synthesize_text',
  digest: 'digest_text',
} as const satisfies Record<TextKind, JobTask>;
