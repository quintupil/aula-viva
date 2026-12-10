/**
 * Reglas puras (sin base de datos) del catálogo y el roadmap: traducción de
 * los textos de los .md a los enums, checksums y validación de filas del
 * roadmap. Las reglas del roadmap son las que tenía el plugin de Vite.
 */
import { createHash } from 'node:crypto';
import { RpcException } from '@nestjs/microservices';
import type { RpcErrorPayload } from '../../contracts/auth.contracts.js';
import type { RoadmapItemDto } from '../../contracts/catalog.contracts.js';
import type { NotebookStatus, Priority } from '../../contracts/content.contracts.js';

export const rpcError = (statusCode: number, message: string) =>
  new RpcException({ statusCode, message } satisfies RpcErrorPayload);

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** `08-cap-x` → 8; null si el slug no empieza con un número. */
export const leadingNumber = (slug: string): number | null => {
  const match = /^(\d+)/.exec(slug);
  return match ? Number(match[1]) : null;
};

/** Texto de Estado (de `_index.md` o del roadmap) → estado del cuaderno. */
const STATUS_FROM_TEXT: Record<string, NotebookStatus> = {
  pendiente: 'planned',
  'en curso': 'in_progress',
  pausado: 'paused',
  terminado: 'completed',
  archivado: 'archived',
};
export const statusFromText = (text: string, fallback: NotebookStatus): NotebookStatus =>
  STATUS_FROM_TEXT[text.trim().toLowerCase()] ?? fallback;

const PRIORITY_FROM_TEXT: Record<string, Priority> = { alta: 'high', media: 'medium', baja: 'low' };
export const priorityFromText = (text: string): Priority | null =>
  PRIORITY_FROM_TEXT[text.trim().toLowerCase()] ?? null;

/** `2026-10-02` → la misma fecha; null si no es una fecha válida. */
export const isoDate = (text: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text ? null : text;
};

// ─── Roadmap ──────────────────────────────────────────────────────────────────

export const ROADMAP_STATUSES = ['pendiente', 'en curso', 'pausado', 'terminado'] as const;
export const ROADMAP_PRIORITIES = ['alta', 'media', 'baja'] as const;

/** Fila del roadmap con todos los textos (vacío en vez de null), como en el .md. */
export interface RoadmapRow {
  title: string;
  shortTitle: string;
  author: string;
  url: string;
  category: string;
  priority: string;
  status: string;
  courseId: string;
  note: string;
}

const ROADMAP_FIELDS: readonly [keyof RoadmapRow, string, number][] = [
  ['title', 'Curso', 200],
  ['shortTitle', 'Nombre corto', 60],
  ['author', 'Autor', 120],
  ['url', 'URL', 500],
  ['category', 'Categoría', 60],
  ['priority', 'Prioridad', 10],
  ['status', 'Estado', 20],
  ['courseId', 'Avance', 120],
  ['note', 'Nota', 300],
];

/** Una línea, sin `|` (rompería la tabla al exportar) y sin espacios de sobra. */
export const cell = (value: unknown): string =>
  (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

export const toRoadmapRow = (item: RoadmapItemDto): RoadmapRow => {
  const raw = item as unknown as Record<string, unknown>;
  const row = Object.fromEntries(ROADMAP_FIELDS.map(([key]) => [key, cell(raw[key])])) as unknown as RoadmapRow;
  row.priority = row.priority.toLowerCase();
  row.status = row.status.toLowerCase();
  return row;
};

/** Valida una fila que llega desde el formulario. Lanza 400 con el motivo. */
export const validateRoadmapRow = (
  item: RoadmapItemDto,
  known: { categories: string[]; courseIds: string[] },
): RoadmapRow => {
  const row = toRoadmapRow(item);
  const bad = (message: string) => rpcError(400, message);
  if (!row.title) throw bad('El nombre es obligatorio.');
  for (const [key, label, max] of ROADMAP_FIELDS) {
    if (row[key].length > max) throw bad(`${label} supera ${max} caracteres.`);
  }
  if (row.url) {
    let parsed: URL;
    try {
      parsed = new URL(row.url);
    } catch {
      throw bad('La URL no es válida.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw bad('La URL debe empezar con https://');
  }
  if (row.category && !known.categories.includes(row.category)) throw bad(`La categoría «${row.category}» no existe.`);
  if (row.priority && !(ROADMAP_PRIORITIES as readonly string[]).includes(row.priority)) {
    throw bad('La prioridad debe ser alta, media o baja.');
  }
  if (row.status && !(ROADMAP_STATUSES as readonly string[]).includes(row.status)) {
    throw bad(`El estado debe ser: ${ROADMAP_STATUSES.join(', ')}.`);
  }
  if (row.courseId && !known.courseIds.includes(row.courseId)) {
    throw bad(`El material «${row.courseId}» no existe en la app.`);
  }
  return row;
};

/**
 * Clave de una URL para detectar duplicados. En Udemy, `/course/<slug>` identifica el curso sin
 * importar el subdominio (www., empresa.) ni la clase (`/learn/lecture/...`).
 */
const urlKey = (url: string) => {
  const course = /udemy\.com\/course\/([^/?#]+)/i.exec(url);
  if (course) return `udemy:${course[1].toLowerCase()}`;
  return url.replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
};

export const sameUrl = (a: string, b: string) => a !== '' && b !== '' && urlKey(a) === urlKey(b);

export const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * JSON con las claves ordenadas: jsonb de Postgres no conserva el orden de las claves,
 * así que comparar con JSON.stringify a secas daría «cambió» en cada importación.
 */
export const stableJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );

/**
 * Qué hace la importación de los `.md` con un artefacto (D10-b). Lo que se editó o se procesó
 * en la app (`generatedBy` distinto de `migration`) no se reemplaza con el `.md`: se conserva
 * y se avisa. Si el `.md` no cambió, no hay nada que avisar.
 */
export type ImportArtifactAction = 'create' | 'unchanged' | 'keepAppVersion' | 'newVersion';

export function importArtifactAction(
  current: { checksum: string | null; generatedBy: string } | null,
  checksum: string,
): ImportArtifactAction {
  if (!current) return 'create';
  if (current.checksum === checksum) return 'unchanged';
  return current.generatedBy === 'migration' ? 'newVersion' : 'keepAppVersion';
}
