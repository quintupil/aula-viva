/**
 * Contratos de la fase 2: armar cuadernos desde la web, cargar transcripciones, la cola de
 * trabajos y la revisión de artefactos.
 */
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  type JobProcessor,
  type JobStatus,
  type JobTask,
  NOTEBOOK_STATUSES,
  type NotebookStatus,
  type SourceStatus,
} from './content.contracts.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Vacío = quitar el valor (null). */
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

// ─── Vistas ───────────────────────────────────────────────────────────────────

export interface NotebookRef {
  id: string;
  code: string | null;
  title: string;
}

export interface NodeRef {
  id: string;
  number: number | null;
  title: string;
}

export interface ChapterRow {
  id: string;
  number: number | null;
  title: string;
  slug: string | null;
  /** Hay síntesis vigente (artefacto `summary`). */
  hasSummary: boolean;
  /** Transcripción del capítulo, si se cargó. */
  source: {
    id: string;
    status: SourceStatus;
    statusReason: string | null;
    chars: number;
    updatedAt: string;
  } | null;
  /** Último trabajo del recurso. */
  job: { id: string; status: JobStatus; error: string | null } | null;
}

export interface SectionRow {
  id: string;
  number: number | null;
  title: string;
  slug: string | null;
  chapters: ChapterRow[];
}

export interface NotebookDetail {
  id: string;
  code: string | null;
  title: string;
  shortTitle: string | null;
  status: NotebookStatus;
  categorySlug: string | null;
  startDate: string | null;
  repoUrl: string | null;
  courseUrl: string | null;
}

export interface OutlineView {
  notebook: NotebookDetail;
  sections: SectionRow[];
  /** Capítulos sin sección. */
  looseChapters: ChapterRow[];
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
  notebook: NotebookRef;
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
  notebook: NotebookRef;
  node: NodeRef | null;
}

export interface SourceDetail {
  id: string;
  title: string;
  status: SourceStatus;
  statusReason: string | null;
  rawText: string;
  updatedAt: string;
}

export interface OutlineImportResult {
  dryRun: boolean;
  sections: { created: number; existing: number };
  chapters: { created: number; existing: number };
  /** Lo que se leyó del texto, para la vista previa. */
  parsed: { number: number; title: string; chapters: { number: number; title: string }[] }[];
  warnings: string[];
}

// ─── DTOs ─────────────────────────────────────────────────────────────────────

export class CreateCategoryDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(60) name: string;
}

export class CreateNotebookDto {
  @Transform(trim) @IsString() @MinLength(2, { message: 'El título debe tener al menos 2 caracteres' }) @MaxLength(200)
  title: string;

  /** Nombre corto para el código del curso: `UD-003-<nombre-corto>`. */
  @Transform(trim) @IsString() @MinLength(2, { message: 'El nombre corto debe tener al menos 2 caracteres' }) @MaxLength(60)
  shortName: string;

  @IsString() @Matches(/^\d\d-/, { message: 'Elige una categoría' }) categorySlug: string;

  @IsOptional() @IsIn(NOTEBOOK_STATUSES) status?: NotebookStatus;

  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha de inicio debe ser AAAA-MM-DD' })
  startDate?: string | null;

  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'El repositorio debe ser una URL' })
  @MaxLength(500)
  repoUrl?: string | null;

  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'La URL del curso no es válida' })
  @MaxLength(1000)
  courseUrl?: string | null;
}

export class UpdateNotebookDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(2) @MaxLength(200) title?: string;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(120)
  shortTitle?: string | null;
  @IsOptional() @IsString() @Matches(/^\d\d-/, { message: 'Elige una categoría' }) categorySlug?: string;
  @IsOptional() @IsIn(NOTEBOOK_STATUSES) status?: NotebookStatus;

  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha de inicio debe ser AAAA-MM-DD' })
  startDate?: string | null;

  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'El repositorio debe ser una URL' })
  @MaxLength(500)
  repoUrl?: string | null;

  @IsOptional() @Transform(emptyToNull) @ValidateIf((_o, v) => v !== null)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'La URL del curso no es válida' })
  @MaxLength(1000)
  courseUrl?: string | null;
}

export class ImportOutlineDto {
  @IsString() @MinLength(1, { message: 'Pega el temario' }) @MaxLength(200_000) text: string;
  /** true: solo devuelve lo que se leyó, sin guardar. */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class CreateNodeDto {
  @IsIn(['section', 'chapter']) kind: 'section' | 'chapter';
  @Transform(trim) @IsString() @MinLength(1, { message: 'El título es obligatorio' }) @MaxLength(300) title: string;
  @IsOptional() @IsInt() @Min(0) number?: number;
  /** Sección a la que pertenece un capítulo; sin ella, queda suelto. */
  @IsOptional() @IsUUID() parentId?: string;
}

export class UpdateNodeDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) title?: string;
  @IsOptional() @IsInt() @Min(0) number?: number;
  /** null: capítulo sin sección. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
}

export class IngestTranscriptDto {
  @IsString() @MinLength(1, { message: 'La transcripción está vacía' }) @MaxLength(2_000_000) text: string;
  /** Nombre del archivo subido: decide si se limpia como .vtt o .srt. */
  @IsOptional() @IsString() @MaxLength(255) filename?: string;
}

export class ApproveArtifactDto {
  /** Si viene, el contenido editado se guarda como versión nueva ya aprobada. */
  @IsOptional() @IsString() @MaxLength(2_000_000) contentMd?: string;
}

export class JobsQueryDto {
  @IsOptional() @IsIn(['queued', 'claimed', 'completed', 'failed', 'cancelled']) status?: JobStatus;
  @IsOptional() @IsUUID() notebookId?: string;
}

export class NotebookQueryDto {
  @IsOptional() @IsUUID() notebookId?: string;
}
