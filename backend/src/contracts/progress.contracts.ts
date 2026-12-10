import { IsOptional, Matches, MaxLength } from 'class-validator';

/**
 * Visor de avance del roadmap (D11, doc/as-to-be/12-visor-de-avance.md): `GET /api/progress`.
 */

/** Etapa de un capítulo, de menos a más avanzada (`failed` es un estado aparte). */
export const CHAPTER_STAGES = ['none', 'queued', 'review', 'summarized', 'read', 'failed'] as const;
export type ChapterStage = (typeof CHAPTER_STAGES)[number];

export interface ProgressChapterView {
  nodeId: string;
  number: number | null;
  title: string;
  /** Slug del capítulo; con síntesis, abre su página (`/modulos/:slug`). */
  slug: string | null;
  /** Tiene síntesis (y por eso, página propia en la app). */
  hasPage: boolean;
  stage: ChapterStage;
}

export interface ProgressSectionView {
  /** null: capítulos sin sección. */
  nodeId: string | null;
  number: number | null;
  title: string;
  chapters: ProgressChapterView[];
}

/** Un día con actividad, en la zona horaria pedida. */
export interface ProgressDayView {
  /** `AAAA-MM-DD`. */
  day: string;
  /** Segundos de lectura de las visitas que empezaron ese día. */
  seconds: number;
  /** Capítulos marcados como leídos ese día. */
  read: number;
}

export interface MaterialProgressView {
  materialId: string;
  code: string;
  chapters: number;
  /** Capítulos por etapa (cada capítulo cuenta en una sola). */
  stages: Record<ChapterStage, number>;
  readingSeconds: number;
  /** El primer capítulo sin leer, en el orden del temario. */
  next: ProgressChapterView | null;
  lastActivityAt: string | null;
  /** Capítulos leídos por semana en las últimas 4 semanas; null sin lecturas. */
  pacePerWeek: number | null;
  /** Semanas que faltan a ese ritmo; null si no se puede estimar. */
  weeksLeft: number | null;
  /** Días con actividad de las últimas 12 semanas. */
  days: ProgressDayView[];
  sections: ProgressSectionView[];
}

export interface ProgressView {
  /** Zona horaria con la que se agruparon los días. */
  timeZone: string;
  materials: MaterialProgressView[];
}

export class ProgressQueryDto {
  /** Zona horaria IANA del navegador (`America/Santiago`); por omisión, UTC. */
  @IsOptional()
  @MaxLength(64)
  @Matches(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/, { message: 'Zona horaria inválida' })
  tz?: string;
}
