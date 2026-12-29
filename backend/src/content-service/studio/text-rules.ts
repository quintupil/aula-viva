/**
 * Reglas puras de texto de la fase 2: slugs, limpieza de subtítulos y lectura del
 * temario que se copia desde Udemy.
 */

/** `Introducción a JS: ¿qué es?` → `introduccion-a-js-que-es` (máx. 60 caracteres). */
export const slugify = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '') || 'sin-titulo';

/** Slug de un nodo con el formato de las notas: `08-historia-de-js`. */
export const nodeSlug = (number: number | null, title: string): string =>
  number === null ? slugify(title) : `${String(number).padStart(2, '0')}-${slugify(title)}`;

/** Formato de un archivo de transcripción según su nombre. */
export type TranscriptFormat = 'vtt' | 'srt' | 'text';

export const transcriptFormat = (filename: string | undefined, text: string): TranscriptFormat => {
  const ext = filename?.toLowerCase().split('.').pop();
  if (ext === 'vtt' || /^﻿?WEBVTT/.test(text)) return 'vtt';
  if (ext === 'srt' || /^﻿?\d+\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s+-->/.test(text)) return 'srt';
  return 'text';
};

const TIMESTAMP_LINE = /^(\d{2}:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+(\d{2}:)?\d{2}:\d{2}[.,]\d{3}/;

/**
 * Deja solo el texto de un archivo de subtítulos (.vtt o .srt): sin cabecera, números de cue,
 * marcas de tiempo, etiquetas ni las líneas repetidas que dejan los subtítulos «rodantes».
 * Junta el resultado en párrafos de unas pocas frases. Un texto plano solo se normaliza.
 */
export function cleanTranscript(text: string, filename?: string): string {
  const normalized = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const format = transcriptFormat(filename, normalized);
  if (format === 'text') return normalized.trim();

  const lines: string[] = [];
  let inNote = false;
  for (const raw of normalized.split('\n')) {
    const line = raw.trim();
    if (!line) {
      inNote = false;
      continue;
    }
    if (inNote) continue;
    if (format === 'vtt' && /^(WEBVTT|Kind:|Language:)/.test(line)) continue;
    if (format === 'vtt' && /^(NOTE|STYLE|REGION)\b/.test(line)) {
      inNote = true;
      continue;
    }
    if (TIMESTAMP_LINE.test(line)) continue;
    if (/^\d+$/.test(line)) continue; // número de cue
    const clean = line
      .replace(/<[^>]+>/g, '') // <c>, <i>, <00:00:01.000>, <v Nombre>
      .replace(/\{\\[^}]*\}/g, '') // {\an8} de srt
      .replace(/\s+/g, ' ')
      .trim();
    if (clean && clean !== lines[lines.length - 1]) lines.push(clean);
  }

  // Párrafos: se corta cada ~4 frases para que el texto sea legible.
  const sentences = lines.join(' ').match(/[^.!?…]+[.!?…]+["»”)]*|[^.!?…]+$/g) ?? [];
  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += 4) {
    paragraphs.push(sentences.slice(i, i + 4).map((s) => s.trim()).join(' '));
  }
  return paragraphs.join('\n\n');
}

// ─── Temario ──────────────────────────────────────────────────────────────────

export interface TemarioChapter {
  number: number;
  title: string;
}

export interface TemarioSection {
  number: number;
  title: string;
  chapters: TemarioChapter[];
}

export interface Temario {
  sections: TemarioSection[];
  /** Líneas que parecían capítulos pero aparecieron antes de la primera sección. */
  orphanChapters: TemarioChapter[];
  ignoredLines: number;
}

const SECTION_LINE = /^(?:secci[oó]n|section)\s+(\d+)\s*[:.\-–—]\s*(.+)$/i;
const CHAPTER_LINE = /^(\d+)\s*[.):\-–—]\s+(.+)$/;
// Restos que Udemy pega junto al título: «0/12 | 1 h 5 min», «12min», «02:30», «Vista previa».
const SECTION_TAIL = /\s+\d+\s*\/\s*\d+.*$/;
const TIME_TAIL = /\s*(\d+\s*(h|hr|min|mins|minutos?|s|seg)\b\.?\s*)+$|\s+\d{1,2}:\d{2}(:\d{2})?$/i;
const NOISE = /^(\d{1,2}:\d{2}(:\d{2})?|\d+\s*(h|min|mins|minutos?)\b.*|vista previa|preview|reproducir|play|recursos|resources|\d+\s*\/\s*\d+.*)$/i;

const cleanTitle = (title: string) =>
  title.replace(SECTION_TAIL, '').replace(TIME_TAIL, '').replace(/\s+/g, ' ').trim();

/**
 * Lee el temario copiado desde la página del curso en Udemy:
 *
 *   Sección 2: Introducción a JavaScript        (o «Section 2: ...», con «0/5 | 23 min» al final)
 *   8. JavaScript y su historia                  (con duraciones o «Vista previa» en otras líneas)
 *
 * Los capítulos se numeran como en Udemy, correlativos en todo el curso. Las líneas que no
 * son ni sección ni capítulo se ignoran. También acepta Markdown: viñetas y encabezados
 * (`## Sección 2: ...`).
 */
export function parseTemario(text: string): Temario {
  const sections: TemarioSection[] = [];
  const orphanChapters: TemarioChapter[] = [];
  let ignoredLines = 0;

  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/^[\s\-*•·#]+/, '').trim();
    if (!line) continue;
    const section = SECTION_LINE.exec(line);
    if (section) {
      const title = cleanTitle(section[2]);
      if (title) sections.push({ number: Number(section[1]), title, chapters: [] });
      continue;
    }
    const chapter = CHAPTER_LINE.exec(line);
    if (chapter && !NOISE.test(line)) {
      const title = cleanTitle(chapter[2]);
      if (!title) {
        ignoredLines++;
        continue;
      }
      const item = { number: Number(chapter[1]), title };
      const current = sections[sections.length - 1];
      if (current) current.chapters.push(item);
      else orphanChapters.push(item);
      continue;
    }
    ignoredLines++;
  }
  return { sections, orphanChapters, ignoredLines };
}

/** Título de una nota: su primer encabezado `# ` (la misma regla que los archivos de `notas/`). */
export const noteTitle = (markdown: string): string | null => {
  const match = /^#[ \t]+(.+?)[ \t#]*$/m.exec(markdown);
  return match ? match[1].trim().slice(0, 300) || null : null;
};

/** Segmentos de ruta que no se pueden usar como slug (`/notas/nueva`, `/laboratorios/nuevo`). */
export const RESERVED_NOTE_SLUGS = ['nueva', 'nuevo'];
