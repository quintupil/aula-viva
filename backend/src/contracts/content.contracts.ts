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
} as const;

/** Todo mensaje a content-service lleva el dueño: el gateway lo toma de la sesión, nunca del cliente. */
export interface OwnedPayload {
  ownerId: string;
}

const labels = <const T extends string>(map: Record<T, string>) => map;

/** Tipo de cuaderno: decide cómo se arma la estructura y qué plantillas usa el agente. */
export const NOTEBOOK_TYPES = ['udemy', 'book', 'docs', 'free'] as const;
export type NotebookType = (typeof NOTEBOOK_TYPES)[number];
export const NOTEBOOK_TYPE_LABELS = labels<NotebookType>({
  udemy: 'Curso de Udemy',
  book: 'Libro',
  docs: 'Documentación oficial',
  free: 'Cuaderno libre',
});

/** Ciclo de vida del cuaderno. `planned` reemplaza al roadmap. */
export const NOTEBOOK_STATUSES = ['planned', 'in_progress', 'paused', 'completed', 'archived'] as const;
export type NotebookStatus = (typeof NOTEBOOK_STATUSES)[number];
export const NOTEBOOK_STATUS_LABELS = labels<NotebookStatus>({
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

/** Tipo de nodo de la estructura de un cuaderno. */
export const NODE_KINDS = ['section', 'chapter', 'part', 'topic', 'page'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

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
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
