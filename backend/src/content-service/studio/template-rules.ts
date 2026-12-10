/**
 * Reglas puras de las plantillas de material (decisión D8): validar una plantilla, los
 * cambios permitidos cuando ya hay materiales que la usan, los campos de la ficha, el
 * nivel de cada nodo y el código de un material nuevo.
 */
import type { SourceKind } from '../../contracts/content.contracts.js';
import type { OutlineImporter, TemplateField, TemplateLevel } from '../../contracts/template.contracts.js';
import { slugify } from './text-rules.js';

/** Claves de `materials.metadata` que usa la migración de los .md: un campo no puede llamarse así. */
export const RESERVED_FIELD_KEYS = ['statusText', 'startDateText', 'roadmap'];

export interface TemplateShape {
  codePrefix: string;
  outlineImport: OutlineImporter | null;
  levels: TemplateLevel[];
  fields: TemplateField[];
}

const duplicates = (values: string[]) => [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];

/** Errores de forma de una plantilla (vacío si es válida). */
export function templateErrors(t: TemplateShape): string[] {
  const errors: string[] = [];
  if (t.levels.length < 1 || t.levels.length > 4) errors.push('Una plantilla tiene entre 1 y 4 niveles.');
  const kinds = duplicates(t.levels.map((l) => l.kind));
  if (kinds.length) errors.push(`Identificadores de nivel repetidos: ${kinds.join(', ')}.`);
  const keys = duplicates(t.fields.map((f) => f.key));
  if (keys.length) errors.push(`Claves de campo repetidas: ${keys.join(', ')}.`);
  const reserved = t.fields.filter((f) => RESERVED_FIELD_KEYS.includes(f.key)).map((f) => f.key);
  if (reserved.length) errors.push(`Claves reservadas: ${reserved.join(', ')}.`);
  if (t.outlineImport === 'udemy' && (t.levels.length < 2 || !t.levels[0].numbered || !t.levels[1].numbered)) {
    errors.push('El temario de Udemy necesita dos niveles numerados (secciones y capítulos).');
  }
  return errors;
}

/**
 * Errores de un cambio a una plantilla con materiales: sus niveles existentes no se quitan,
 * no se reordenan ni se renombran (solo se agregan al final), y el prefijo del código no cambia.
 */
export function templateChangeErrors(before: TemplateShape, after: TemplateShape, inUse: boolean): string[] {
  if (!inUse) return [];
  const errors: string[] = [];
  const kept = before.levels.every((level, i) => after.levels[i]?.kind === level.kind);
  if (!kept) {
    errors.push(
      `La plantilla tiene materiales: sus niveles (${before.levels.map((l) => l.kind).join(' › ')}) no se pueden quitar, reordenar ni renombrar; solo agregar al final.`,
    );
  }
  if (before.codePrefix !== after.codePrefix) errors.push('La plantilla tiene materiales: el prefijo del código no cambia.');
  return errors;
}

/**
 * Valida los campos de la ficha contra la plantilla. Devuelve los valores limpios (sin vacíos)
 * y los errores. Un campo desconocido es un error.
 */
export function cleanFields(
  fields: TemplateField[],
  values: Record<string, unknown>,
): { values: Record<string, string | number>; errors: string[] } {
  const out: Record<string, string | number> = {};
  const errors: string[] = [];
  const known = new Map(fields.map((f) => [f.key, f]));
  for (const key of Object.keys(values)) if (!known.has(key)) errors.push(`El campo «${key}» no existe en la plantilla.`);
  for (const field of fields) {
    const raw = values[field.key];
    const empty = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
    if (empty) {
      if (field.required) errors.push(`«${field.label}» es obligatorio.`);
      continue;
    }
    const text = typeof raw === 'string' ? raw.trim() : raw;
    switch (field.type) {
      case 'number': {
        const n = typeof text === 'number' ? text : Number(text);
        if (!Number.isFinite(n)) errors.push(`«${field.label}» debe ser un número.`);
        else out[field.key] = n;
        break;
      }
      case 'url': {
        if (typeof text !== 'string' || !/^https?:\/\/\S+$/i.test(text) || text.length > 1000) {
          errors.push(`«${field.label}» debe ser una URL (http o https).`);
        } else out[field.key] = text;
        break;
      }
      case 'date': {
        if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) errors.push(`«${field.label}» debe ser una fecha AAAA-MM-DD.`);
        else out[field.key] = text;
        break;
      }
      default: {
        if (typeof text !== 'string' || text.length > 1000) errors.push(`«${field.label}» debe ser un texto de hasta 1000 caracteres.`);
        else out[field.key] = text;
      }
    }
  }
  return { values: out, errors };
}

/** Índice del nivel con ese `kind` (-1 si la plantilla no lo tiene). */
export const levelIndex = (levels: TemplateLevel[], kind: string) => levels.findIndex((l) => l.kind === kind);

/**
 * Un nodo cuelga de un nodo de cualquier nivel anterior, o de la raíz. Devuelve el error,
 * o null si la relación es válida.
 */
export function parentError(levels: TemplateLevel[], kind: string, parentKind: string | null): string | null {
  const level = levelIndex(levels, kind);
  if (level < 0) return `La plantilla no tiene el nivel «${kind}».`;
  if (parentKind === null) return null;
  const parent = levelIndex(levels, parentKind);
  if (parent < 0 || parent >= level) {
    return `Un nodo de tipo «${levels[level].label}» no puede colgar de uno de tipo «${levels[parent]?.label ?? parentKind}».`;
  }
  return null;
}

/** Tipo de recurso de texto que acepta un nivel: transcripción si la acepta, si no Markdown o texto. */
export function textSourceKind(level: TemplateLevel | undefined): SourceKind | null {
  const accepted = level?.sources ?? [];
  return (['transcript', 'markdown', 'text'] as const).find((k) => accepted.includes(k)) ?? null;
}

/** Código de un material nuevo: `<PREFIJO>-<NNN>-<nombre-corto>`, con NNN siguiente al mayor de ese prefijo. */
export function nextMaterialCode(prefix: string, codes: (string | null)[], shortName: string): string {
  const pattern = new RegExp(`^${prefix}-(\\d+)-`);
  const next = codes.reduce((max, code) => Math.max(max, Number(pattern.exec(code ?? '')?.[1] ?? 0)), 0) + 1;
  return `${prefix}-${String(next).padStart(3, '0')}-${slugify(shortName)}`;
}

/** Primer slug libre entre los ya usados: `aws`, `aws-2`, ... */
export function freeSlugAmong(base: string, taken: Set<string>): string {
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/** Claves de campo que reciben el autor del roadmap. */
const AUTHOR_FIELD_KEYS = ['instructor', 'author', 'autor'];

/**
 * Campos de la plantilla que el roadmap puede completar: el primer campo `url` recibe la URL
 * y el de autor (`instructor`, `author`) el autor. Solo devuelve los que están vacíos en `values`.
 */
export function roadmapFieldValues(
  fields: TemplateField[],
  values: Record<string, unknown>,
  roadmap: { url?: string; author?: string } | undefined,
): Record<string, string> {
  if (!roadmap) return {};
  const empty = (key: string) => values[key] === undefined || values[key] === null || values[key] === '';
  const result: Record<string, string> = {};
  const urlField = fields.find((f) => f.type === 'url');
  if (urlField && roadmap.url && empty(urlField.key)) result[urlField.key] = roadmap.url;
  const authorField = fields.find((f) => f.type === 'text' && AUTHOR_FIELD_KEYS.includes(f.key));
  if (authorField && roadmap.author && empty(authorField.key)) result[authorField.key] = roadmap.author;
  return result;
}
