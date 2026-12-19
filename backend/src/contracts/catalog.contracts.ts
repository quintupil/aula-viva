/**
 * Contratos de la importación del contenido de los .md, la vista del catálogo que
 * consume el frontend y el roadmap.
 *
 * Desde la fase 2.5 (D8) la vista es Categoría → Cuaderno → Material. Cada material
 * conserva la forma del «curso» de la fase 1 (`CourseView`), así sus páginas no cambian.
 */
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { TemplateView } from './template.contracts.js';

// ─── Vista de compatibilidad (GET /api/catalog) ────────────────────────────────

export interface ChapterView {
  number: number;
  title: string;
  moduleSlug: string;
}

export interface SectionView {
  slug: string;
  /** null si el slug no empieza con un número (el frontend lo trata como Infinity). */
  number: number | null;
  title: string;
  chapters: ChapterView[];
}

export interface MarkdownDocView {
  slug: string;
  number: number | null;
  title: string;
  markdown: string;
  /** Nodo del capítulo (síntesis); null en las notas del material. */
  nodeId: string | null;
}

/** Capítulo que todavía no tiene texto: su página existe para poder escribirlo (D14). */
export interface BlankChapterView {
  slug: string;
  number: number | null;
  title: string;
  nodeId: string;
}

/** Un material, con la forma del «curso» de la fase 1. */
export interface CourseView {
  /** Código del material (`UD-002-x`): es el identificador de las rutas del frontend. */
  id: string;
  /** Id del material, para las rutas de edición. */
  materialId: string;
  notebookId: string;
  notebookSlug: string;
  /** Clave de la plantilla (`udemy`, `book`...): primer segmento de la ruta. */
  platformSlug: string;
  /** Categoría del cuaderno ('' si no tiene). */
  categorySlug: string;
  title: string;
  /** Texto como en los .md: `en curso`, `pendiente`, `pausado`, `terminado`. */
  status: string;
  startDate: string;
  repoUrl: string | null;
  /** Campos de la plantilla con valor (`URL del curso en Udemy`, `Instructor`...), en su orden. */
  fields: MaterialFieldView[];
  sections: SectionView[];
  modules: MarkdownDocView[];
  /** Nodos que aceptan texto y aún no tienen síntesis. */
  blanks: BlankChapterView[];
  notes: MarkdownDocView[];
  /** Laboratorios del material (sin nodo); los de cada capítulo vienen en su detalle. */
  labs: MarkdownDocView[];
}

export interface MaterialFieldView {
  label: string;
  /** `text`, `url`, `number` o `date`: el frontend enlaza los `url`. */
  type: string;
  value: string;
}

export interface CategoryView {
  slug: string;
  name: string;
}

export interface NotebookView {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  /** null si el cuaderno no tiene categoría. */
  categorySlug: string | null;
  materials: CourseView[];
  /** Materiales planificados (sin código todavía), en el orden del roadmap. */
  planned: PlannedMaterialView[];
}

/** Material planificado: aún no tiene código ni estructura (se empieza desde el cuaderno o el roadmap). */
export interface PlannedMaterialView {
  id: string;
  title: string;
  /** Nombre corto del roadmap (o del material); sugiere el código al empezarlo. */
  shortTitle: string;
  templateKey: string;
  url: string | null;
  priority: string;
}

export interface RoadmapItemView {
  /** Id del material: identifica la fila al editar o borrar. */
  id: string;
  title: string;
  shortTitle: string;
  author: string;
  url: string | null;
  category: string;
  /** `alta`, `media`, `baja` o vacío. */
  priority: string;
  /** `pendiente`, `en curso`, `pausado`, `terminado`. */
  status: string;
  /** Código del material enlazado (`UD-002-x`) o vacío si está planificado. */
  courseId: string;
  note: string;
  templateKey: string;
  notebookId: string;
  notebookSlug: string;
  notebookTitle: string;
}

export interface CatalogView {
  categories: CategoryView[];
  /** Todos los cuadernos, también los vacíos o con solo materiales planificados. */
  notebooks: NotebookView[];
  templates: TemplateView[];
  roadmap: RoadmapItemView[];
}

// ─── Roadmap (POST/PUT /api/roadmap) ──────────────────────────────────────────

/**
 * Fila del roadmap tal como la envía el formulario. Los textos se validan en
 * content-service con las mismas reglas y mensajes que tenía el plugin de Vite.
 */
export class RoadmapItemDto {
  @IsString() @MaxLength(1000) title: string;
  @IsOptional() @IsString() @MaxLength(1000) shortTitle?: string;
  @IsOptional() @IsString() @MaxLength(1000) author?: string;
  @IsOptional() @IsString() @MaxLength(2000) url?: string;
  @IsOptional() @IsString() @MaxLength(1000) category?: string;
  @IsOptional() @IsString() @MaxLength(100) priority?: string;
  @IsOptional() @IsString() @MaxLength(100) status?: string;
  @IsOptional() @IsString() @MaxLength(1000) courseId?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  /** Plantilla del material planificado (por omisión `udemy`). */
  @IsOptional() @IsString() @MaxLength(40) templateKey?: string;
  /** Cuaderno del material planificado; sin él, se crea uno con `notebookTitle` (o el nombre de la fila). */
  @IsOptional() @IsUUID() notebookId?: string;
  @IsOptional() @IsString() @MaxLength(200) notebookTitle?: string;
}

// ─── Importación (POST /api/import/catalog) ───────────────────────────────────

const MD_MAX = 2_000_000;

export class ImportCategoryDto {
  @IsString() @MaxLength(120) slug: string;
  @IsString() @MaxLength(120) name: string;
  @IsInt() @Min(0) position: number;
}

export class ImportChapterLinkDto {
  @IsInt() @Min(0) number: number;
  @IsString() @MaxLength(300) title: string;
  /** Slug del módulo enlazado (`08-cap-historia-js`). */
  @IsString() @MaxLength(200) slug: string;
}

export class ImportSectionDto {
  @IsString() @MaxLength(200) slug: string;
  @IsString() @MaxLength(300) title: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportChapterLinkDto) chapters: ImportChapterLinkDto[];
}

/** Archivo Markdown con título ya extraído por los parsers (módulo, nota, transcripción, ficha). */
export class ImportDocDto {
  @IsString() @MaxLength(200) slug: string;
  @IsString() @MaxLength(300) title: string;
  @IsString() @MaxLength(MD_MAX) markdown: string;
  @IsString() @MaxLength(500) originPath: string;
}

/** Un curso de los .md: se importa como un material `udemy` en su propio cuaderno. */
export class ImportNotebookDto {
  @IsString() @MaxLength(120) code: string;
  @IsString() @MaxLength(120) categorySlug: string;
  @IsString() @MaxLength(200) title: string;
  /** Texto de la columna Estado de `_index.md`. */
  @IsString() @MaxLength(60) status: string;
  @IsString() @MaxLength(30) startDate: string;
  @IsOptional() @IsString() @MaxLength(500) repoUrl: string | null;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportSectionDto) sections: ImportSectionDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportDocDto) modules: ImportDocDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportDocDto) transcripts: ImportDocDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportDocDto) notes: ImportDocDto[];
  @IsOptional() @ValidateNested() @Type(() => ImportDocDto) readme: ImportDocDto | null;
}

export class ImportCatalogDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportCategoryDto) categories: ImportCategoryDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => ImportNotebookDto) notebooks: ImportNotebookDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => RoadmapItemDto) roadmap: RoadmapItemDto[];
}

/** Resultado de una importación: qué se creó, qué cambió y qué quedó igual. */
export interface ImportCounts {
  created: number;
  updated: number;
  unchanged: number;
}

export interface ImportReport {
  categories: ImportCounts;
  notebooks: ImportCounts;
  nodes: ImportCounts;
  sources: ImportCounts;
  artifacts: ImportCounts;
  roadmap: ImportCounts;
  warnings: string[];
}
