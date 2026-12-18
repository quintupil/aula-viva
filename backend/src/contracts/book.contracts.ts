import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import type { JobStatus, SourceStatus } from './content.contracts.js';
import type { ChapterArtifactView } from './studio.contracts.js';

/**
 * Libros en PDF (fase 4, doc/as-to-be/13-libros-pdf.md). El gateway guarda el PDF; el worker
 * extrae el índice y el texto por página; la persona confirma la estructura propuesta.
 */

// ---------- Estructura propuesta ----------

/** Un capítulo con su rango de páginas del archivo (desde 1, ambos incluidos). */
export interface BookChapterDraft {
  number: number;
  title: string;
  pageStart: number;
  pageEnd: number;
}

export interface BookPartDraft {
  number: number;
  title: string;
  chapters: BookChapterDraft[];
}

/** Partes con sus capítulos, y capítulos sueltos (fuera de toda parte: prólogo, apéndices...). */
export interface BookOutline {
  parts: BookPartDraft[];
  chapters: BookChapterDraft[];
}

/** `sources.metadata` de un recurso `pdf`. */
export interface SourceMetadata {
  pageCount?: number;
  /** Páginas con texto extraíble: 0 = escaneado (requiere OCR). */
  textPages?: number;
  /** Estructura propuesta desde el índice del PDF; null si no trae índice. */
  outline?: BookOutline | null;
  /** Avisos de la extracción (niveles de más, destinos que no se pudieron resolver...). */
  warnings?: string[];
  extractedAt?: string;
  /** De dónde sale `outline`: los bookmarks del PDF (el worker) o Claude Code (`propose_book_outline`). */
  outlineBy?: OutlineOrigin;
  /**
   * Recurso de texto hijo del PDF, sin nodo, que no es un capítulo (iteración 2): el texto de la
   * guía de estudio o el que se le pasa a Claude Code para proponer el índice.
   */
  bookRole?: BookSourceRole;
  /**
   * Solo mientras el worker vuelve a leer el PDF: el id de cada imagen de la lectura anterior,
   * por `página:posición`. La lectura nueva los reutiliza, así no se rompen las URL que ya
   * quedaron en los textos de los capítulos y en sus traducciones. Al completar se borra.
   */
  previousImageIds?: Record<string, string>;
}

export type OutlineOrigin = 'bookmarks' | 'claude_code';
export type BookSourceRole = 'study_guide' | 'outline_request';

/** Estado del último trabajo de una tarea del libro (guía de estudio, índice por Claude Code). */
export interface BookTaskState {
  jobId: string;
  status: JobStatus;
  error: string | null;
}

// ---------- Vistas ----------

export interface BookView {
  materialId: string;
  /** Niveles de la plantilla: etiqueta del primero (parte) y del segundo (capítulo). */
  levels: { top: string; child: string };
  pdf: {
    sourceId: string;
    fileId: string;
    filename: string;
    sizeBytes: number;
    status: SourceStatus;
    statusReason: string | null;
    pageCount: number | null;
    textPages: number | null;
    /** Imágenes extraídas (sin los íconos chicos). */
    images: number;
    extractedAt: string | null;
    warnings: string[];
  } | null;
  /** El trabajo de extracción más reciente. */
  job: { id: string; status: JobStatus; attempts: number; maxAttempts: number; error: string | null } | null;
  /** Propuesta desde el índice del PDF o de Claude Code (null si no hay). */
  proposal: BookOutline | null;
  /** De dónde sale `proposal`. */
  proposalBy: OutlineOrigin | null;
  /** El último pedido del índice a Claude Code (iteración 2). */
  outlineRequest: BookTaskState | null;
  /** La guía de estudio del libro (iteración 2): el último trabajo y la versión vigente. */
  studyGuide: { task: BookTaskState | null; artifact: ChapterArtifactView | null };
  /** Preguntas guía: capítulos con texto, cuántos ya las tienen y cuántos esperan en la cola. */
  guidingQuestions: { chapters: number; withQuestions: number; queued: number };
  /** La estructura que ya existe, en la misma forma (para editarla y volver a confirmar). */
  current: BookOutline;
  /** Etiquetas impresas por página (`labels[0]` es la página 1); vacío si el PDF no trae. */
  labels: (string | null)[];
}

export interface BookConfirmResult {
  /** Nodos de la estructura anterior que se borraron (solo con `replace`). */
  removed: number;
  parts: { created: number; updated: number };
  chapters: { created: number; updated: number };
  sources: { created: number; updated: number; unchanged: number; kept: number };
  jobs: number;
  /** true si la guía de estudio quedó en la cola (iteración 2: al confirmar, si cambió la estructura). */
  studyGuide: boolean;
  warnings: string[];
}

/** Lo que encoló un pedido de la iteración 2 y por qué se saltó el resto. */
export interface BookQueueResult {
  queued: number;
  skipped: string[];
}

export interface ParsedToc {
  outline: BookOutline;
  /** Líneas que no se reconocieron. */
  ignored: number;
  warnings: string[];
}

// ---------- DTOs ----------

export class BookChapterDto {
  @IsInt() @Min(0) @Max(100_000) number: number;
  @IsString() @MinLength(1) @MaxLength(300) title: string;
  @IsInt() @Min(1) pageStart: number;
  @IsInt() @Min(1) pageEnd: number;
}

export class BookPartDto {
  @IsInt() @Min(0) @Max(100_000) number: number;
  @IsString() @MinLength(1) @MaxLength(300) title: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => BookChapterDto) chapters: BookChapterDto[];
}

/** Confirmar la estructura (D12-c): crea o actualiza nodos, páginas y el texto de cada capítulo. */
export class ConfirmBookDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => BookPartDto) parts: BookPartDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => BookChapterDto) chapters: BookChapterDto[];
  /** Borra antes la estructura actual (con sus textos y trabajos en cola); 409 si ya tiene contenido propio. */
  @IsOptional() @IsBoolean() replace?: boolean;
}

/** Índice pegado (D12-d): las páginas son las impresas; `offset` se suma si el PDF no trae etiquetas. */
/** Rearmar el texto de capítulos ya confirmados (por número; vacío = todos) y volver a encolarlos. */
export class RebuildBookDto {
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsInt({ each: true }) @Min(0, { each: true }) chapters?: number[];
}

/** Pedir las preguntas guía de capítulos ya procesados (por número; vacío = los que no las tienen). */
export class GuidingQuestionsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsInt({ each: true }) @Min(0, { each: true }) chapters?: number[];
}

export class ParseTocDto {
  @IsString() @MinLength(1) @MaxLength(200_000) text: string;
  @IsOptional() @IsInt() @Min(-10_000) @Max(10_000) offset?: number;
}

// ---------- Worker (TCP interno, sin dueño: solo dentro de la red de Docker) ----------

export interface WorkerClaim {
  jobId: string;
  task: string;
  sourceId: string;
  materialId: string;
  storageKey: string;
  filename: string;
  /** Imágenes de una lectura anterior de este PDF: el worker las borra del disco. */
  staleStorageKeys: string[];
}

/** Una imagen que el worker ya guardó en el almacén (PNG). */
export interface WorkerPageImage {
  page: number;
  position: number;
  fileId: string;
  storageKey: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface WorkerPage {
  page: number;
  label: string | null;
  text: string;
}

export interface WorkerCompletePdf {
  jobId: string;
  workerId: string;
  pageCount: number;
  textPages: number;
  outline: BookOutline | null;
  warnings: string[];
}
