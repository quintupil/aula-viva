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
  if (all.length === 0) return { outline: null, warnings: ['El PDF no trae un índice utilizable: pega el índice del libro.'] };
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
