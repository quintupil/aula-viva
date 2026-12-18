/**
 * Reglas puras de los libros en PDF (fase 4, doc/as-to-be/13-libros-pdf.md).
 */
import type { BookChapterDraft, BookOutline, BookPartDraft, ParsedToc, WorkerPage } from '../../contracts/book.contracts.js';

/** Una entrada del índice (bookmarks) del PDF, ya con su página del archivo resuelta. */
export interface BookmarkItem {
  title: string;
  /** Página del archivo (desde 1); null si el destino no se pudo resolver. */
  page: number | null;
  children: BookmarkItem[];
}

/** Aviso de la extracción cuando el PDF no trae índice; deja de valer cuando Claude Code propone uno. */
export const NO_OUTLINE_WARNING = 'El PDF no trae un índice utilizable: pega el índice del libro o pídeselo a Claude Code.';
/** El aviso de «sin índice», también con la redacción anterior (ya guardada en la base). */
export const isNoOutlineWarning = (warning: string) => /^El PDF no trae (un )?índice/.test(warning);

const clean = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, 300);

/**
 * Cierra los rangos: cada capítulo termina en la página anterior a la del siguiente (en el
 * orden del libro) y el último, en la última página. Nunca termina antes de empezar.
 */
function closeRanges(chapters: BookChapterDraft[], pageCount: number): void {
  const ordered = [...chapters].sort((a, b) => a.pageStart - b.pageStart || a.number - b.number);
  ordered.forEach((chapter, i) => {
    const next = ordered[i + 1];
    chapter.pageEnd = Math.max(chapter.pageStart, next ? next.pageStart - 1 : pageCount);
  });
}

/**
 * Propuesta desde el índice del PDF (D12-c). Una entrada de primer nivel con hijos es una
 * parte y sus hijos, capítulos; sin hijos, un capítulo suelto. Los capítulos se numeran de
 * corrido en todo el libro. Se ignoran las entradas sin página y los niveles de más (aviso).
 */
export function outlineFromBookmarks(items: BookmarkItem[], pageCount: number): { outline: BookOutline | null; warnings: string[] } {
  const warnings: string[] = [];
  const parts: BookPartDraft[] = [];
  const loose: BookChapterDraft[] = [];
  let chapterNumber = 0;
  let partNumber = 0;
  let unresolved = 0;
  let deeper = 0;

  const chapterOf = (item: BookmarkItem): BookChapterDraft | null => {
    if (item.page === null) {
      unresolved++;
      return null;
    }
    deeper += item.children.length;
    return { number: ++chapterNumber, title: clean(item.title) || `Capítulo ${chapterNumber}`, pageStart: item.page, pageEnd: item.page };
  };

  for (const item of items) {
    if (item.children.length > 0) {
      const chapters = item.children.map(chapterOf).filter((c): c is BookChapterDraft => c !== null);
      if (chapters.length) parts.push({ number: ++partNumber, title: clean(item.title) || `Parte ${partNumber}`, chapters });
    } else {
      const chapter = chapterOf(item);
      if (chapter) loose.push(chapter);
    }
  }

  const all = [...parts.flatMap((p) => p.chapters), ...loose];
  if (all.length === 0) return { outline: null, warnings: [NO_OUTLINE_WARNING] };
  closeRanges(all, pageCount);
  if (unresolved) warnings.push(`${unresolved} entradas del índice no apuntan a una página y se omitieron.`);
  if (deeper) warnings.push(`El índice tiene ${deeper} entradas de un tercer nivel (secciones de capítulo); quedan dentro de su capítulo.`);
  return { outline: { parts, chapters: loose }, warnings };
}

const PART_LINE = /^(?:parte|part)\s+([0-9]+|[ivxlcdm]+)\b\s*[:.\-–—]?\s*(.*)$/i;
// «3. Título .... 45», «Capítulo 3: Título 45», «Chapter 3 Título 45», «Título ..... 45».
const CHAPTER_LINE = /^(?:(?:cap[ií]tulo|chapter)\s+)?(?:(\d+)\s*[.):\-–—]?\s+)?(.+?)[\s.·…_-]*\s(\d{1,5})$/i;
const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };

const romanToInt = (s: string): number => {
  let total = 0;
  const chars = s.toLowerCase().split('');
  chars.forEach((c, i) => {
    const value = ROMAN[c] ?? 0;
    total += value < (ROMAN[chars[i + 1]] ?? 0) ? -value : value;
  });
  return total;
};

/**
 * Lee un índice pegado (D12-d) con números de página **impresos** y los pasa a páginas del
 * archivo: por la etiqueta de página del PDF si la trae (D12-f); si no, sumando `offset`.
 */
export function parseBookToc(text: string, labels: (string | null)[], pageCount: number, offset = 0): ParsedToc {
  const parts: BookPartDraft[] = [];
  const loose: BookChapterDraft[] = [];
  const warnings: string[] = [];
  let ignored = 0;
  let chapterNumber = 0;
  let outOfRange = 0;
  const pageByLabel = new Map<string, number>();
  labels.forEach((label, i) => {
    if (label && !pageByLabel.has(label.trim().toLowerCase())) pageByLabel.set(label.trim().toLowerCase(), i + 1);
  });

  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/^[\s\-*•·]+/, '').trim();
    if (!line) continue;
    const part = PART_LINE.exec(line);
    if (part && !/\d{1,5}$/.test(part[2].trim())) {
      const number = /^\d+$/.test(part[1]) ? Number(part[1]) : romanToInt(part[1]);
      parts.push({ number, title: clean(part[2]) || `Parte ${number}`, chapters: [] });
      continue;
    }
    const chapter = CHAPTER_LINE.exec(line);
    if (!chapter) {
      ignored++;
      continue;
    }
    const printed = chapter[3];
    const page = pageByLabel.get(printed) ?? Number(printed) + offset;
    if (page < 1 || page > pageCount) {
      outOfRange++;
      continue;
    }
    const number = chapter[1] ? Number(chapter[1]) : ++chapterNumber;
    if (chapter[1]) chapterNumber = Math.max(chapterNumber, number);
    const item = { number, title: clean(chapter[2]), pageStart: page, pageEnd: page };
    const current = parts[parts.length - 1];
    if (current) current.chapters.push(item);
    else loose.push(item);
  }

  const all = [...parts.flatMap((p) => p.chapters), ...loose];
  closeRanges(all, pageCount);
  // Un capítulo sin número («Prólogo») antes de «1. …» repetiría el 1: se numeran de corrido.
  if (new Set(all.map((c) => c.number)).size < all.length) {
    [...all].sort((a, b) => a.pageStart - b.pageStart).forEach((c, i) => (c.number = i + 1));
    warnings.push('Había capítulos sin número que repetían otro: se numeraron de corrido según su página.');
  }
  if (outOfRange) warnings.push(`${outOfRange} líneas apuntan a páginas fuera del PDF (1–${pageCount}); revisa el desplazamiento.`);
  if (labels.every((l) => !l) && offset === 0 && all.length)
    warnings.push('El PDF no trae números de página impresos: si el libro empieza a numerar más adelante, indica el desplazamiento.');
  return { outline: { parts: parts.filter((p) => p.chapters.length), chapters: loose }, ignored, warnings };
}

/** Errores de una estructura a confirmar: números repetidos y rangos fuera del PDF o al revés. */
export function outlineErrors(outline: BookOutline, pageCount: number): string[] {
  const errors: string[] = [];
  const chapters = [...outline.parts.flatMap((p) => p.chapters), ...outline.chapters];
  const repeated = (ns: number[]) => [...new Set(ns.filter((n, i) => ns.indexOf(n) !== i))];
  const partRepeat = repeated(outline.parts.map((p) => p.number));
  const chapterRepeat = repeated(chapters.map((c) => c.number));
  if (partRepeat.length) errors.push(`Partes con el mismo número: ${partRepeat.join(', ')}.`);
  if (chapterRepeat.length) errors.push(`Capítulos con el mismo número: ${chapterRepeat.join(', ')}.`);
  for (const c of chapters) {
    if (c.pageStart > c.pageEnd) errors.push(`El capítulo ${c.number} termina antes de empezar (${c.pageStart}–${c.pageEnd}).`);
    if (c.pageEnd > pageCount) errors.push(`El capítulo ${c.number} pasa de la última página (${pageCount}).`);
  }
  return errors;
}

/** Un nodo que no se puede borrar al reemplazar la estructura, y qué se perdería. */
export interface ReplaceBlocker {
  title: string;
  reason: string;
}

/** Por qué no se puede reemplazar la estructura (null si se puede): nombra a lo sumo 5 nodos. */
export function replaceBlockedMessage(blockers: ReplaceBlocker[]): string | null {
  if (!blockers.length) return null;
  const shown = blockers.slice(0, 5).map((b) => `«${b.title}» (${b.reason})`);
  const rest = blockers.length - shown.length;
  return `No se puede reemplazar la estructura: se perdería contenido de ${shown.join(', ')}${rest > 0 ? ` y ${rest} más` : ''}. No se cambió nada.`;
}

/** Imagen de una página, con la URL con que la sirve el gateway. */
export interface PageImageRef {
  page: number;
  position: number;
  url: string;
}

/** Imágenes más chicas que esto (en px) son íconos o adornos: el worker no las guarda. */
export const MIN_IMAGE_WIDTH = 500;
export const MIN_IMAGE_HEIGHT = 120;
export const keepImage = (width: number, height: number) => width >= MIN_IMAGE_WIDTH && height >= MIN_IMAGE_HEIGHT;

/**
 * Texto de un capítulo desde sus páginas, con una marca por página para que la síntesis
 * cite el número impreso (D12-f): `[p. 47]`. Al final de cada página van sus imágenes, en
 * orden: `[imagen 1 de la p. 47: /api/...]`, para que la tarea la ponga junto a su figura.
 * Las páginas sin texto ni imágenes se omiten.
 */
export function chapterText(pages: WorkerPage[], images: PageImageRef[] = []): string {
  return pages
    .map((p) => ({ ...p, images: images.filter((i) => i.page === p.page).sort((a, b) => a.position - b.position) }))
    .filter((p) => p.text.trim() || p.images.length)
    .sort((a, b) => a.page - b.page)
    .map((p) => {
      const label = p.label?.trim() || String(p.page);
      const marks = p.images.map((i, n) => `[imagen ${n + 1} de la p. ${label}: ${i.url}]`);
      return [`[p. ${label}]`, p.text.trim(), ...marks].filter(Boolean).join('\n');
    })
    .join('\n\n');
}

// ---------- Estudio del libro (iteración 2) ----------

/** Páginas anteriores al primer capítulo que entran enteras en el texto de la guía de estudio. */
export const FRONT_MATTER_PAGES = 40;
/** Caracteres de la primera página de cada capítulo que entran en la guía de estudio. */
export const CHAPTER_OPENING_CHARS = 1500;
/** Páginas del principio que entran enteras al pedir el índice (ahí suele estar el índice impreso). */
export const OUTLINE_FULL_PAGES = 30;
/** Caracteres del comienzo de cada página siguiente: bastan para ver dónde empieza un capítulo. */
export const OUTLINE_HEAD_CHARS = 120;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Cierra los rangos de una estructura que solo trae la página inicial de cada capítulo (la que
 * propone Claude Code): cada uno termina donde empieza el siguiente. No cambia la entrada.
 */
export function withClosedRanges(outline: BookOutline, pageCount: number): BookOutline {
  const copy: BookOutline = structuredClone(outline);
  closeRanges([...copy.parts.flatMap((p) => p.chapters), ...copy.chapters], pageCount);
  return copy;
}

/**
 * Texto del que sale la guía de estudio (ficha, tesis y mapa de la obra), pensada para leerla
 * **antes** de empezar: la estructura con sus páginas impresas, las páginas anteriores al primer
 * capítulo (prefacio, introducción: a lo sumo las últimas `FRONT_MATTER_PAGES`) y el comienzo de
 * la primera página de cada capítulo. Vacío si la estructura no tiene capítulos.
 */
export function studyGuideText(outline: BookOutline, pages: WorkerPage[]): string {
  const byPage = new Map(pages.map((p) => [p.page, p]));
  const printed = (page: number) => byPage.get(page)?.label?.trim() || String(page);
  const range = (c: BookChapterDraft) => (c.pageStart === c.pageEnd ? `p. ${printed(c.pageStart)}` : `págs. ${printed(c.pageStart)}–${printed(c.pageEnd)}`);
  const chapters = [...outline.parts.flatMap((p) => p.chapters), ...outline.chapters].sort((a, b) => a.pageStart - b.pageStart);
  if (chapters.length === 0) return '';

  type Entry = { start: number; lines: string[] };
  const chapterLine = (c: BookChapterDraft, indent: string) => `${indent}- Capítulo ${c.number}: ${c.title} (${range(c)})`;
  const entries: Entry[] = [
    ...outline.parts.map((p) => {
      const ordered = [...p.chapters].sort((a, b) => a.pageStart - b.pageStart);
      return { start: ordered[0]?.pageStart ?? 0, lines: [`- Parte ${p.number}: ${p.title}`, ...ordered.map((c) => chapterLine(c, '  '))] };
    }),
    ...outline.chapters.map((c) => ({ start: c.pageStart, lines: [chapterLine(c, '')] })),
  ].sort((a, b) => a.start - b.start);

  const first = chapters[0].pageStart;
  const printedLabels = pages.some((p) => p.label?.trim());
  const front = pages
    .filter((p) => p.page < first && p.text.trim())
    .sort((a, b) => a.page - b.page)
    .slice(-FRONT_MATTER_PAGES)
    .map((p) => `[p. ${printed(p.page)}]\n${p.text.trim()}`);
  const openings = chapters.map((c) => {
    const text = byPage.get(c.pageStart)?.text.trim() ?? '';
    const cut = text.length > CHAPTER_OPENING_CHARS ? `${text.slice(0, CHAPTER_OPENING_CHARS).trimEnd()} […]` : text;
    return `## Capítulo ${c.number}: ${c.title}\n\n[p. ${printed(c.pageStart)}]\n${cut || '(la página no tiene texto)'}`;
  });

  return [
    '# Estructura del libro',
    ...(printedLabels ? [] : ['(El PDF no trae números de página impresos: las páginas son las del archivo.)']),
    entries.flatMap((e) => e.lines).join('\n'),
    '# Páginas antes del primer capítulo',
    front.length ? front.join('\n\n') : '(no hay páginas con texto antes del primer capítulo)',
    '# Comienzo de cada capítulo',
    openings.join('\n\n'),
  ].join('\n\n');
}

/**
 * Texto para que Claude Code proponga el índice de un PDF sin bookmarks (D12-d, opción 2): las
 * primeras `OUTLINE_FULL_PAGES` páginas enteras (el índice impreso suele estar ahí) y el comienzo
 * de cada página siguiente, para ubicar dónde empieza cada capítulo. Cada página lleva su número
 * del archivo y el impreso: `[archivo 23 · p. 7]`.
 */
export function outlineRequestText(pages: WorkerPage[]): string {
  const mark = (p: WorkerPage) => `[archivo ${p.page}${p.label?.trim() ? ` · p. ${p.label.trim()}` : ''}]`;
  const ordered = [...pages].filter((p) => p.text.trim()).sort((a, b) => a.page - b.page);
  const full = ordered.filter((p) => p.page <= OUTLINE_FULL_PAGES).map((p) => `${mark(p)}\n${p.text.trim()}`);
  const heads = ordered.filter((p) => p.page > OUTLINE_FULL_PAGES).map((p) => `${mark(p)} ${oneLine(p.text).slice(0, OUTLINE_HEAD_CHARS)}`);
  return [
    `# Primeras ${OUTLINE_FULL_PAGES} páginas (texto completo)`,
    full.join('\n\n') || '(sin texto)',
    '# Comienzo de las demás páginas',
    heads.join('\n') || '(no hay más páginas con texto)',
  ].join('\n\n');
}

/** Un capítulo propuesto por Claude Code: solo la página del archivo donde empieza. */
export interface ProposedChapterInput {
  number: number;
  title: string;
  pageStart: number;
}

/**
 * Estructura que propone Claude Code (`aula_proponer_estructura`) → la misma forma que la de los
 * bookmarks, con los rangos cerrados. Devuelve los errores en vez de lanzarlos: páginas fuera del
 * PDF, números repetidos o ningún capítulo.
 */
export function outlineFromProposal(
  parts: { number: number; title: string; chapters: ProposedChapterInput[] }[],
  chapters: ProposedChapterInput[],
  pageCount: number,
): { outline: BookOutline; errors: string[] } {
  const draft = (c: ProposedChapterInput): BookChapterDraft => ({ number: c.number, title: clean(c.title), pageStart: c.pageStart, pageEnd: c.pageStart });
  const outline: BookOutline = {
    parts: parts.filter((p) => p.chapters.length).map((p) => ({ number: p.number, title: clean(p.title) || `Parte ${p.number}`, chapters: p.chapters.map(draft) })),
    chapters: chapters.map(draft),
  };
  const all = [...outline.parts.flatMap((p) => p.chapters), ...outline.chapters];
  const errors: string[] = [];
  if (all.length === 0) errors.push('La propuesta no trae ningún capítulo.');
  const outside = all.filter((c) => !Number.isInteger(c.pageStart) || c.pageStart < 1 || c.pageStart > pageCount);
  if (outside.length) errors.push(`Capítulos que empiezan fuera del PDF (1–${pageCount}): ${outside.map((c) => c.number).join(', ')}. Usa la página del archivo, no la impresa.`);
  const untitled = all.filter((c) => !c.title);
  if (untitled.length) errors.push(`Capítulos sin título: ${untitled.map((c) => c.number).join(', ')}.`);
  if (errors.length) return { outline, errors };
  const closed = withClosedRanges(outline, pageCount);
  return { outline: closed, errors: outlineErrors(closed, pageCount) };
}
