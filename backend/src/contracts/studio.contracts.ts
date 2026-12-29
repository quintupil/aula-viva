/**
 * Contratos de la edición desde la web: cuadernos y materiales (fase 2.5, D8), estructura,
 * carga de transcripciones, la cola de trabajos y la revisión de artefactos (fase 2).
 */
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  type AttachmentKind,
  type JobProcessor,
  type JobStatus,
  type JobTask,
  MATERIAL_STATUSES,
  type MaterialStatus,
  type ReviewStatus,
  type SourceKind,
  type SourceStatus,
  type TextKind,
} from './content.contracts.js';
import type { TemplateView } from './template.contracts.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Vacío = quitar el valor (null). */
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

// ─── Vistas ───────────────────────────────────────────────────────────────────

export interface MaterialRef {
  id: string;
  code: string | null;
  title: string;
  notebookId: string;
  notebookTitle: string;
}

export interface NodeRef {
  id: string;
  number: number | null;
  title: string;
}

/** Nodo de la estructura de un material, con sus hijos y el estado de su recurso. */
export interface NodeRow {
  id: string;
  parentId: string | null;
  kind: string;
  /** Índice del nivel en la plantilla (0 = el de más arriba). */
  level: number;
  number: number | null;
  title: string;
  slug: string | null;
  /** Hay síntesis vigente (artefacto `summary`). */
  hasSummary: boolean;
  /** Archivos y enlaces adjuntos al nodo (D10). */
  attachmentCount: number;
  /** D11-a: cuándo se marcó como leído, y segundos de lectura registrados. */
  readAt: string | null;
  readingSeconds: number;
  /** Recurso de texto del nodo (transcripción, Markdown o texto), si se cargó. */
  source: {
    id: string;
    kind: SourceKind;
    status: SourceStatus;
    statusReason: string | null;
    chars: number;
    updatedAt: string;
  } | null;
  /** Último trabajo del recurso. */
  job: { id: string; status: JobStatus; error: string | null } | null;
  children: NodeRow[];
}

export interface MaterialDetail {
  id: string;
  notebookId: string;
  notebookSlug: string;
  notebookTitle: string;
  categorySlug: string | null;
  templateKey: string;
  code: string | null;
  title: string;
  shortTitle: string | null;
  status: MaterialStatus;
  startDate: string | null;
  repoUrl: string | null;
  /** Campos de la ficha definidos por la plantilla. */
  fields: Record<string, string | number>;
}

export interface OutlineView {
  material: MaterialDetail;
  template: TemplateView;
  /** Nodos raíz, en orden; cada uno con sus hijos. */
  nodes: NodeRow[];
}

export interface JobView {
  id: string;
  task: JobTask;
  processor: JobProcessor;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  material: MaterialRef;
  node: NodeRef | null;
  sourceId: string | null;
}

export interface ReviewItem {
  id: string;
  kind: string;
  title: string;
  version: number;
  generatedBy: string;
  contentMd: string;
  createdAt: string;
  /** null si es un artefacto transversal del cuaderno. */
  material: MaterialRef | null;
  node: NodeRef | null;
  /**
   * La versión que este borrador va a reemplazar al aprobarse (D10-b): si la editó una persona
   * (`generatedBy: 'user'`), Revisión lo advierte. Sigue en el historial después de aprobar.
   */
  replaces: { version: number; generatedBy: string } | null;
}

export interface SourceDetail {
  id: string;
  title: string;
  status: SourceStatus;
  statusReason: string | null;
  rawText: string;
  updatedAt: string;
}

/** Resultado de pegar un temario: los dos niveles son los dos primeros de la plantilla. */
export interface OutlineImportResult {
  dryRun: boolean;
  sections: { created: number; existing: number };
  chapters: { created: number; existing: number };
  /** Lo que se leyó del texto, para la vista previa. */
  parsed: { number: number; title: string; chapters: { number: number; title: string }[] }[];
  warnings: string[];
}

// ─── DTOs ─────────────────────────────────────────────────────────────────────

const dateRule = () =>
  Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha de inicio debe ser AAAA-MM-DD' });
const repoRule = () =>
  IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'El repositorio debe ser una URL' });
const categoryRule = () => Matches(/^\d\d-/, { message: 'Elige una categoría' });

export class CreateCategoryDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(60) name: string;
}

export class CreateNotebookDto {
  @Transform(trim) @IsString() @MinLength(2, { message: 'El nombre del cuaderno debe tener al menos 2 caracteres' })
  @MaxLength(200)
  title: string;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @categoryRule() categorySlug?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) description?: string;
}

export class UpdateNotebookDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(2) @MaxLength(200) title?: string;
  /** null: sin categoría. */
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @categoryRule() categorySlug?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) description?: string;
}

export class CreateMaterialDto {
  /** Clave de la plantilla (`udemy`, `book`, una propia...). */
  @IsString() @Matches(/^[a-z][a-z0-9-]{1,39}$/, { message: 'Elige una plantilla' }) templateKey: string;

  /** Cuaderno al que se agrega. Sin él, se crea uno con `notebookTitle` (o el título del material). */
  @IsOptional() @IsUUID() notebookId?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) notebookTitle?: string;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @categoryRule() categorySlug?: string | null;

  @Transform(trim) @IsString() @MinLength(2, { message: 'El título debe tener al menos 2 caracteres' }) @MaxLength(200)
  title: string;

  /** Forma el código: `<PREFIJO>-003-<nombre-corto>`. */
  @Transform(trim) @IsString() @MinLength(2, { message: 'El nombre corto debe tener al menos 2 caracteres' }) @MaxLength(60)
  shortName: string;

  @IsOptional() @IsIn(MATERIAL_STATUSES) status?: MaterialStatus;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @dateRule() startDate?: string | null;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @repoRule() @MaxLength(500)
  repoUrl?: string | null;

  /** Campos de la ficha; se validan contra la plantilla. */
  @IsOptional() @IsObject() fields?: Record<string, unknown>;
}

export class UpdateMaterialDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(2) @MaxLength(200) title?: string;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(120)
  shortTitle?: string | null;
  @IsOptional() @IsIn(MATERIAL_STATUSES) status?: MaterialStatus;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @dateRule() startDate?: string | null;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @repoRule() @MaxLength(500)
  repoUrl?: string | null;
  /** Reemplaza los campos de la ficha (se validan contra la plantilla). */
  @IsOptional() @IsObject() fields?: Record<string, unknown>;
  /** Mueve el material a otro cuaderno del mismo dueño. */
  @IsOptional() @IsUUID() notebookId?: string;
}

/** Artefactos de un capítulo que se editan desde su página (D10). */
export const CHAPTER_EDITABLE_KINDS = ['summary', 'formatted_transcript', 'guiding_questions', 'formatted_text', 'translation', 'synthesis', 'digest'] as const;
export type ChapterEditableKind = (typeof CHAPTER_EDITABLE_KINDS)[number];

/** Versión vigente de un artefacto del capítulo. */
export interface ChapterArtifactView {
  id: string;
  title: string;
  contentMd: string;
  version: number;
  reviewStatus: ReviewStatus;
  /** `user`, `original` (partió del texto original), `claude_code` o `migration`. */
  generatedBy: string;
  /** Cuándo se guardó esta versión. */
  updatedAt: string;
}

/** Una versión del historial de la síntesis o de la transcripción formateada (D10, iteración 3). */
export interface ChapterArtifactVersionView extends ChapterArtifactView {
  isCurrent: boolean;
}

/** Nota o laboratorio del capítulo, escritos por la persona (artefactos `note` y `lab` del nodo). */
export interface ChapterNoteView {
  slug: string;
  title: string;
  contentMd: string;
  version: number;
  /** Cuándo se creó la nota (su primera versión). */
  createdAt: string;
  /** Cuándo se guardó la versión vigente. */
  updatedAt: string;
}

/** Todo lo de un capítulo para su página: lo carga `GET /api/nodes/:id`. */
export interface ChapterDetail {
  node: NodeRef & { kind: string; label: string };
  material: { id: string; code: string | null; title: string };
  summary: ChapterArtifactView | null;
  formattedTranscript: ChapterArtifactView | null;
  /** Preguntas guía para leer antes del capítulo (libros, fase 4, iteración 2). */
  guidingQuestions: ChapterArtifactView | null;
  /** Ordenadas por fecha de creación. */
  notes: ChapterNoteView[];
  /** Laboratorios del capítulo (D14), ordenados por fecha de creación. */
  labs: ChapterNoteView[];
  /** Transcripción cruda (solo su estado; el texto se pide aparte con `GET /api/sources/:id`). */
  source: { id: string; status: SourceStatus } | null;
  /** Archivos y enlaces del capítulo, en orden (D10, iteración 2). */
  attachments: AttachmentView[];
  /** Leído y tiempo de lectura (D11-a). */
  reading: ChapterReadingView;
  /** Libro en PDF (fase 4): sus páginas, si el material tiene PDF (`GET /api/materials/:id/book/pdf`). */
  pdf: { page: number; pageEnd: number | null } | null;
}

/** Texto original del capítulo en Markdown, para empezar a escribir desde él (D14). */
export interface ChapterOriginalView {
  contentMd: string;
  /** Viene de un PDF: se reordenó por la forma de las líneas y conviene revisarlo. */
  fromPdf: boolean;
}

/** De dónde sale un texto pedido (D15): el texto del capítulo, el formateado o el original cargado (o extraído del PDF). */
export const TEXT_BASES = ['text', 'formatted', 'original'] as const;
export type TextBase = (typeof TEXT_BASES)[number];

export class RequestTextDto {
  /** Por omisión, la que sugiere `GET /api/nodes/:id/texts`. */
  @IsOptional() @IsIn(TEXT_BASES) from?: TextBase;
}

export interface TextJobView {
  id: string;
  status: JobStatus;
  from: TextBase;
  error: string | null;
  createdAt: string;
  /** Párrafos traducidos hasta ahora, mientras Claude Code lo procesa. */
  progress: { done: number; total: number } | null;
}

/** Texto formateado, traducción, síntesis y resumen de un capítulo: lo hecho, lo que está en la cola y lo que se puede pedir. */
export interface ChapterTextsView {
  materialCode: string | null;
  bases: Record<TextBase, { characters: number; spanish: boolean } | null>;
  suggested: Record<TextKind, TextBase | null>;
  texts: Record<TextKind, { text: ChapterArtifactView | null; job: TextJobView | null }>;
  /** Qué se puede comparar con el original: la traducción, o el texto del capítulo si es una traducción anterior a D15. */
  comparable: 'translation' | 'text' | null;
}

export interface ComparisonRow {
  base: string;
  translation: string;
  /** El original cambió después de traducir este párrafo. */
  baseChanged: boolean;
}

/** El original y su traducción, párrafo a párrafo. */
export interface ComparisonView {
  base: {
    kind: TextBase;
    id: string;
    version: number | null;
    editable: boolean;
    /** `changed`: el texto se editó después de traducir; `old_version`: ya es otro texto y se muestra el que se tradujo. */
    notice: 'changed' | 'old_version' | null;
  };
  translation: Omit<ChapterArtifactView, 'contentMd'> & { kind: 'translation' | 'summary' };
  /** false: se calzó por la forma de los párrafos y puede haber desfases. */
  exact: boolean;
  rows: ComparisonRow[];
}

export class ComparisonRowDto {
  @IsString() @MaxLength(400_000) base: string;
  @IsString() @MaxLength(400_000) translation: string;
}

export class SaveComparisonDto {
  @IsUUID() baseId: string;
  @IsUUID() translationId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10_000) @ValidateNested({ each: true }) @Type(() => ComparisonRowDto) rows: ComparisonRowDto[];
}

/** Lectura de un capítulo (D11-a). */
export interface ChapterReadingView {
  /** Cuándo lo marcaste como leído; null si no. */
  readAt: string | null;
  /** Suma del tiempo activo de todas las visitas a la página del capítulo. */
  totalSeconds: number;
  /** Cuántas veces se abrió la página. */
  sessions: number;
}

/** Una visita a la página del capítulo: empieza al cargarla. */
export interface ReadingSessionView {
  id: string;
  startedAt: string;
  activeSeconds: number;
}

/** Lectura de un material entero (D11-a). */
export interface MaterialReadingView {
  /** Capítulos: nodos del nivel de la plantilla que acepta texto. */
  chapters: number;
  read: number;
  totalSeconds: number;
  lastReadAt: string | null;
}

/** Aviso periódico de la página del capítulo: segundos activos de esta visita. */
export class ReadingBeatDto {
  @IsInt() @Min(0) @Max(7 * 24 * 3600) activeSeconds: number;
}

/** «Leído»: cierra la visita actual con su tiempo (opcional). */
export class MarkReadDto {
  @IsOptional() @IsUUID() sessionId?: string;
  @IsOptional() @IsInt() @Min(0) @Max(7 * 24 * 3600) activeSeconds?: number;
}

/** Archivo o enlace adjunto (D10, iteración 2). */
export interface AttachmentView {
  id: string;
  kind: AttachmentKind;
  title: string;
  description: string | null;
  /** Solo en los enlaces. */
  url: string | null;
  /** Solo en los archivos. */
  file: { filename: string; contentType: string; sizeBytes: number } | null;
  /** Un PDF o una imagen (no SVG) se puede abrir en el navegador; el resto solo se descarga. */
  inline: boolean;
  /** Imagen que muestra algún texto del material, vigente o de su historial (D14): quitarla la rompe. */
  embedded: boolean;
  position: number;
  createdAt: string;
}

/** Lo que el gateway le manda a content-service después de guardar un archivo en el disco. */
export interface RegisterFilePayload {
  /** Es también la última parte de `storageKey`. */
  fileId: string;
  storageKey: string;
  /** Nombre que dio el navegador (no confiable: content-service lo sanea). */
  filename: string;
  /** Tipo detectado por `@nestjs/storage` desde los bytes, o `application/octet-stream`. */
  contentType: string;
  sizeBytes: number;
  title?: string;
}

/** Datos para descargar un archivo, después de comprobar que es del usuario. */
export interface ResolvedFile {
  storageKey: string;
  filename: string;
  inline: boolean;
}

/** Campos opcionales de una subida (vienen junto al archivo en el multipart). */
export class UploadAttachmentDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) title?: string;
}

export class CreateLinkDto {
  @Transform(trim)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'Escribe una dirección que empiece con http:// o https://' })
  @MaxLength(2000)
  url: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) title?: string;
}

/** El orden nuevo de los adjuntos de un lugar: la lista completa de ids. */
export class ReorderAttachmentsDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids: string[];
}

export class UpdateAttachmentDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1, { message: 'El título no puede quedar vacío' }) @MaxLength(300) title?: string;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(5000) description?: string | null;
  @IsOptional() @IsInt() @Min(0) position?: number;
}

/** Contenido editado de la síntesis o la transcripción formateada de un capítulo. */
export class SaveChapterArtifactDto {
  @IsString() @MinLength(1, { message: 'El contenido está vacío' }) @MaxLength(2_000_000) contentMd: string;
  /** Solo en `summary`: el texto parte del original del capítulo, y así queda en el historial. */
  @IsOptional() @IsBoolean() fromOriginal?: boolean;
}

/** Nota o laboratorio en Markdown: el título es su primer `# `. */
export class NoteDto {
  @IsString() @MinLength(1, { message: 'El contenido está vacío' }) @MaxLength(200_000) contentMd: string;
}

/** Empezar un material planificado (sin código): recibe su código `<PREFIJO>-NNN-<nombre-corto>`. */
export class StartMaterialDto {
  /** Vacío: el nombre corto de la fila del roadmap o el título. */
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) shortName?: string;
}

export class ImportOutlineDto {
  @IsString() @MinLength(1, { message: 'Pega el temario' }) @MaxLength(200_000) text: string;
  /** true: solo devuelve lo que se leyó, sin guardar. */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class CreateNodeDto {
  /** `kind` de un nivel de la plantilla del material. */
  @Matches(/^[a-z][a-z0-9_]{0,19}$/, { message: 'Elige un nivel de la estructura' }) kind: string;
  @Transform(trim) @IsString() @MinLength(1, { message: 'El título es obligatorio' }) @MaxLength(300) title: string;
  @IsOptional() @IsInt() @Min(0) number?: number;
  /** Nodo padre (de un nivel anterior); sin él, queda en la raíz. */
  @IsOptional() @IsUUID() parentId?: string;
}

export class UpdateNodeDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) title?: string;
  @IsOptional() @IsInt() @Min(0) number?: number;
  /** null: a la raíz. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
}

export class IngestTranscriptDto {
  @IsString() @MinLength(1, { message: 'El texto está vacío' }) @MaxLength(2_000_000) text: string;
  /** Nombre del archivo subido: decide si se limpia como .vtt o .srt. */
  @IsOptional() @IsString() @MaxLength(255) filename?: string;
}

export class ApproveArtifactDto {
  /** Si viene, el contenido editado se guarda como versión nueva ya aprobada. */
  @IsOptional() @IsString() @MaxLength(2_000_000) contentMd?: string;
}

export class JobsQueryDto {
  @IsOptional() @IsIn(['queued', 'claimed', 'completed', 'failed', 'cancelled']) status?: JobStatus;
  @IsOptional() @IsUUID() materialId?: string;
  @IsOptional() @IsUUID() notebookId?: string;
}

export class ReviewQueryDto {
  @IsOptional() @IsUUID() materialId?: string;
  @IsOptional() @IsUUID() notebookId?: string;
}
