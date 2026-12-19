/**
 * Reglas puras de «Usar el texto original» (D14, iteración 2): el texto de un capítulo, tal como
 * lo extrajo el worker del PDF (`chapterText` de book-rules), convertido en Markdown legible sin
 * usar el modelo. Es una aproximación por la forma de las líneas; la persona lo corrige después.
 */

const PAGE_MARK = /^\[p\. ([^\]\n]{1,40})\]$/;
const IMAGE_MARK = /^\[imagen \d+ de la p\. [^:\]]+: (\S+)\]$/;
const CAPTION = /^(?:Figure|Figura|Example|Ejemplo|Table|Tabla) [\dA-Z]+[-–.]\d+\. \S/;
const BULLET = /^[•▪◦●]\s*/;
/** Fin de frase, con comillas, paréntesis o un número de nota al pie detrás. */
const SENTENCE_END = /[.!?:…]["”’')\]]*\d{0,3}$/;
const CODE = /[;{}]$|^[{}]|^(?:\$|>>>) |^<\/?[\w-]+[^>]*>$|^\.\.\.$/;
/** Una línea más corta que esto (respecto del ancho de la página) cierra el párrafo. */
const SHORT = 0.85;
const MAX_HEADING = 80;

interface Page {
  label: string;
  lines: string[];
  images: string[];
}

function pagesOf(text: string): Page[] {
  const pages: Page[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\u00ad/g, '').replace(/[\t\u00a0 ]+/g, ' ').trim();
    const mark = PAGE_MARK.exec(line);
    if (mark) pages.push({ label: mark[1], lines: [], images: [] });
    else if (line && pages.length) {
      const page = pages[pages.length - 1];
      const image = IMAGE_MARK.exec(line);
      if (image) page.images.push(image[1]);
      else page.lines.push(line);
    }
  }
  return pages;
}

/** Encabezado o pie de página: «492 | Chapter 12: …», «Data Integration | 493» o solo el número. */
const isRunningHead = (line: string, label: string) =>
  line === label || line.startsWith(`${label} | `) || line.endsWith(` | ${label}`);

/** Ancho habitual de la página: el de su línea larga típica (percentil 80). */
const widthOf = (lines: string[]) => {
  const lengths = lines.map((l) => l.length).sort((a, b) => a - b);
  return lengths[Math.floor(lengths.length * 0.8)] ?? 0;
};

/** Une dos líneas del mismo párrafo; el guion tipográfico (‐) es un corte de palabra. */
const join = (a: string, b: string) => (a.endsWith('‐') ? a.slice(0, -1) + b : a.endsWith('-') ? a + b : `${a} ${b}`);

/** Lo que Markdown leería como formato y en el libro es texto. */
const escape = (text: string) => text.replace(/\*/g, '\\*').replace(/^(#|>|\+ |- |~~~|```)/, '\\$1');

const key = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const CHAPTER_LABEL = /^(?:chapter|cap[ií]tulo) (?:\d+|[ivxlc]+)\b[.:]?\s*/i;

/** Quita «Chapter 5» y el título, aunque ocupe varias líneas. */
function withoutTitle(lines: string[], title: string): string[] {
  const rest = CHAPTER_LABEL.test(lines[0] ?? '') ? [lines[0].replace(CHAPTER_LABEL, ''), ...lines.slice(1)].filter(Boolean) : lines;
  const own = key(title.replace(CHAPTER_LABEL, ''));
  for (let n = 1; own && n <= 4; n++) if (key(rest.slice(0, n).join(' ')) === own) return rest.slice(n);
  return lines[0] && CHAPTER_LABEL.test(lines[0]) && !lines[0].replace(CHAPTER_LABEL, '') ? lines.slice(1) : lines;
}

/** Línea corta, sin puntuación final y seguida de otra que empieza con mayúscula. */
const looksLikeHeading = (line: string, next: string | undefined, width: number) =>
  line.length < width * SHORT &&
  line.length <= MAX_HEADING &&
  /^[\p{Lu}\d]/u.test(line) &&
  !/[.,;:!?‐-]$/.test(line) &&
  next !== undefined &&
  /^[\p{Lu}\d•“"]/u.test(next);

type Block = { kind: 'text' | 'item' | 'caption'; text: string } | { kind: 'heading' | 'raw'; text: string } | { kind: 'code'; lines: string[] };

/** Las líneas que son código: las que lo parecen y las cortas que quedan entre dos de ellas. */
function codeLines(lines: string[]): Set<number> {
  const marked = lines.flatMap((l, i) => (CODE.test(l) && !BULLET.test(l) ? [i] : []));
  const out = new Set<number>();
  marked.forEach((at, n) => {
    const next = marked[n + 1];
    if (next === undefined || next - at > 4) return;
    const between = lines.slice(at + 1, next);
    if (between.some((l) => BULLET.test(l) || CAPTION.test(l) || (l.length > 70 && SENTENCE_END.test(l)))) return;
    for (let i = at; i <= next; i++) out.add(i);
  });
  return out;
}

/** ¿Es el texto de un PDF, con sus marcas de página? Lo demás (una transcripción) se usa tal cual. */
export const hasPageMarks = (text: string) => /^\[p\. [^\]\n]{1,40}\]$/m.test(text);

/**
 * Markdown del texto original de un capítulo: une las líneas en párrafos, reconoce títulos,
 * listas, código y pies de figura, quita encabezados de página y pone cada imagen junto a su
 * figura (si la página tiene tantas figuras como imágenes; si no, al final de la página).
 * Conserva las marcas `[p. 47]`, que sirven para ubicarse en el libro y citar en las preguntas.
 */
export function originalToMarkdown(text: string, title = ''): string {
  if (!hasPageMarks(text)) return text.trim();
  const blocks: Block[] = [];
  // Párrafo, viñeta o pie abierto: la línea siguiente todavía puede continuarlo.
  let open: Extract<Block, { kind: 'text' | 'item' | 'caption' }> | null = null;
  const push = (block: Block) => {
    blocks.push(block);
    open = block.kind === 'text' || block.kind === 'item' || block.kind === 'caption' ? block : null;
  };

  pagesOf(text).forEach((page, pageIndex) => {
    let lines = page.lines.filter((l, i, all) => !((i < 2 || i >= all.length - 2) && isRunningHead(l, page.label)));
    if (pageIndex === 0) {
      // El título del capítulo ya va en el encabezado del texto.
      lines = withoutTitle(lines, title);
    }
    const mark = `[p. ${page.label}]`;
    // Si el párrafo sigue desde la página anterior, la marca va dentro de él.
    const width = widthOf(lines);
    const startsHeading = open !== null && SENTENCE_END.test(open.text) && looksLikeHeading(lines[0] ?? '', lines[1], width);
    const continues = open !== null && lines.length > 0 && !startsHeading && !BULLET.test(lines[0]) && !CAPTION.test(lines[0]);
    if (!continues) push({ kind: 'raw', text: mark });
    // Una palabra cortada entre las dos páginas: la marca va antes de ella.
    else if (open!.text.endsWith('‐')) open!.text = open!.text.replace(/(\S+)$/, `${mark} $1`);
    else open!.text += ` ${mark}`;

    const code = codeLines(lines);
    const figures = lines.filter((l) => /^Figur[ea] /.test(l) && CAPTION.test(l)).length;
    const paired = figures === page.images.length;
    const images = page.images.map((url) => `![Figura, p. ${page.label}](${url})`);

    lines.forEach((line, i) => {
      const next = lines[i + 1] as string | undefined;
      const closes = line.length < width * SHORT;
      if (code.has(i)) {
        const last = blocks[blocks.length - 1];
        if (last?.kind === 'code' && code.has(i - 1)) last.lines.push(line);
        else push({ kind: 'code', lines: [line] });
        open = null;
        return;
      }
      const afterSentence = open === null || SENTENCE_END.test(open.text);
      if (CAPTION.test(line) && afterSentence) {
        if (paired && /^Figur[ea] /.test(line)) push({ kind: 'raw', text: images.shift()! });
        push({ kind: 'caption', text: line });
      } else if (BULLET.test(line)) {
        push({ kind: 'item', text: line.replace(BULLET, '') });
      } else if (afterSentence && !code.has(i + 1) && looksLikeHeading(line, next, width)) {
        push({ kind: 'heading', text: line });
        return;
      } else if (open) {
        open.text = join(open.text, line);
      } else {
        push({ kind: 'text', text: line });
      }
      // Cierra al final de una frase en una línea corta; un pie, al quedar corta la línea.
      if (open && closes && (open.kind === 'caption' ? !next || !/^\p{Ll}/u.test(next) : SENTENCE_END.test(line))) open = null;
    });
    for (const image of images) {
      const resume: typeof open = open;
      blocks.push({ kind: 'raw', text: image });
      // Las imágenes sueltas no cortan el párrafo que sigue en la página siguiente.
      open = resume;
    }
  });

  let out = '';
  let previous: Block | null = null;
  for (const block of blocks) {
    const body =
      block.kind === 'code'
        ? `\`\`\`\n${block.lines.join('\n')}\n\`\`\``
        : block.kind === 'raw'
          ? block.text
          : block.kind === 'heading'
            ? `### ${escape(block.text)}`
            : block.kind === 'item'
              ? `- ${escape(block.text)}`
              : block.kind === 'caption'
                ? `*${escape(block.text)}*`
                : escape(block.text);
    out += (out ? (block.kind === 'item' && previous?.kind === 'item' ? '\n' : '\n\n') : '') + body;
    previous = block;
  }
  return out;
}
