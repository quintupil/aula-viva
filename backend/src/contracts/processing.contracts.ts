/**
 * Contratos del procesamiento de la cola (fase 3): lo que piden y reciben las herramientas
 * MCP `aula_*` del gateway. Las entradas se validan en el gateway (esquemas Zod de las
 * herramientas); content-service vuelve a comprobar estados y propiedad.
 */
import type { ArtifactKind, JobProcessor, JobTask, SourceKind } from './content.contracts.js';
import type { QuestionBankContext } from './study.contracts.js';

/** Un artefacto que una tarea debe (o puede) producir, con el formato esperado. */
export interface TaskOutputSpec {
  kind: ArtifactKind;
  label: string;
  /** `aula_completar_trabajo` falla si falta un artefacto obligatorio. */
  required: boolean;
  /** Qué debe contener y en qué idioma. */
  description: string;
  /** Plantilla Markdown de la salida; los `{...}` los completa el agente. */
  format: string;
}

/** Plantilla de una tarea del catálogo: la misma para la skill y para el worker de la fase 6. */
export interface TaskTemplate {
  task: JobTask;
  label: string;
  /** Versión de la plantilla: cambia cuando cambian las reglas o el formato. */
  version: number;
  processor: JobProcessor;
  /** Reglas de redacción, en Markdown. */
  instructions: string;
  outputs: TaskOutputSpec[];
}

export interface ListPendingQuery {
  task?: JobTask;
  /** Código del material (`UD-002-...`). */
  material?: string;
  limit?: number;
}

export interface PendingJobView {
  jobId: string;
  task: JobTask;
  taskLabel: string;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  material: { code: string | null; title: string };
  notebook: string;
  /** Ruta del nodo con las etiquetas de la plantilla: «Sección 3 › Capítulo 12: Título». */
  path: string;
  sourceTitle: string | null;
}

export interface PendingJobsView {
  /** Trabajos en cola que cumplen el filtro (puede ser más que `jobs.length`). */
  total: number;
  jobs: PendingJobView[];
}

export interface ClaimJobDto {
  /** Un trabajo concreto; sin él, el siguiente de la cola que cumpla `task` y `material`. */
  jobId?: string;
  task?: JobTask;
  material?: string;
}

export interface ClaimedJobView {
  job: { id: string; task: JobTask; attempts: number; maxAttempts: number; leaseUntil: string };
  material: { code: string | null; title: string; template: string };
  notebook: string;
  node: {
    id: string;
    level: string;
    number: number | null;
    title: string;
    path: string;
    /** Los demás nodos del mismo padre, para dar contexto (sin su contenido). */
    siblings: { number: number | null; title: string }[];
  } | null;
  /** `text` es la parte 1 de `parts`; las demás se piden con `content.processing.readPart`. */
  source: { id: string; kind: SourceKind; title: string; text: string; characters: number; part: number; parts: number };
  template: TaskTemplate;
  /** Solo en `generate_quiz`: cuántas preguntas se piden y lo que ya tiene el banco del capítulo. */
  bank: QuestionBankContext | null;
}

export interface SaveArtifactDto {
  jobId: string;
  kind: ArtifactKind;
  title?: string;
  contentMd: string;
  /** Agrega el contenido al borrador de este trabajo en vez de reemplazarlo (textos largos, por partes). */
  append?: boolean;
}

export interface SavedArtifactView {
  id: string;
  kind: ArtifactKind;
  version: number;
  reviewStatus: 'draft';
  /** true si reemplazó un borrador de este mismo trabajo (sin versión nueva). */
  replaced: boolean;
  /** Largo del borrador después de guardar (al agregar, el acumulado). */
  characters: number;
  /** Solo en `translate_text`: qué párrafos faltan y cuáles conviene revisar. */
  notice?: string;
}

export interface CompleteJobDto {
  jobId: string;
  summary?: string;
}

export interface CompletedJobView {
  jobId: string;
  status: 'completed';
  /** null si la tarea no cambia el estado del recurso (`generate_quiz`). */
  sourceStatus: 'processed' | null;
  artifacts: { id: string; kind: ArtifactKind; version: number }[];
  /** Trabajos que siguen en cola para la misma tarea en ese material. */
  remaining: number;
}

export interface FailJobDto {
  jobId: string;
  message: string;
}

export interface FailedJobView {
  jobId: string;
  /** `queued` si le quedan intentos; `failed` si se agotaron. */
  status: 'queued' | 'failed';
  attempts: number;
  maxAttempts: number;
}

export interface RenewLeaseDto {
  jobId: string;
}

/** Un capítulo del índice que propone Claude Code: solo la página del archivo donde empieza. */
export interface ProposedChapter {
  number: number;
  title: string;
  pageStart: number;
}

/** `aula_proponer_estructura`: la estructura de un PDF sin bookmarks (`propose_book_outline`). */
export interface ProposeOutlineDto {
  jobId: string;
  parts: { number: number; title: string; chapters: ProposedChapter[] }[];
  chapters: ProposedChapter[];
  warnings?: string[];
}

export interface ProposedOutlineView {
  jobId: string;
  parts: number;
  chapters: number;
  /** Páginas del archivo de cada capítulo, ya con su final. */
  ranges: { number: number; title: string; pageStart: number; pageEnd: number }[];
  warnings: string[];
}

export interface ReadPartDto {
  jobId: string;
  part: number;
}

/** Una parte del texto de un trabajo tomado. */
export interface TextPartView {
  jobId: string;
  /** La tarea decide qué dice el aviso de cada parte (guardar por partes o leer todo antes). */
  task: JobTask;
  part: number;
  parts: number;
  text: string;
  characters: number;
  leaseUntil: string;
}
