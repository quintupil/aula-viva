/**
 * Reglas puras de la traducción párrafo a párrafo (D15, doc/as-to-be/16-textos-del-capitulo.md).
 *
 * Un texto se divide en **bloques** (párrafo, título, lista, tabla, código, imagen). Las **filas**
 * dicen cuántos bloques seguidos del original corresponden a cuántos de la traducción. Se guardan
 * como pares de cantidades en `content_json`, así el Markdown queda limpio, sin marcas.
 */

/** [bloques del original, bloques de la traducción]. */
export type Row = [number, number];

/** De dónde salió una traducción. */
export interface TranslationBase {
  from: 'text' | 'formatted' | 'original';
  /** La versión del texto del capítulo (`from: 'text'`). */
  artifactId?: string;
  /** El recurso (`from: 'original'`). */
  sourceId?: string;
}

/** `content_json` de una traducción. Mientras el agente la entrega tiene `segments`; al completar, `rows`. */
export interface TranslationJson {
  base: TranslationBase;
  rows?: Row[];
  segments?: Record<string, string>;
}

export const translationJson = (value: unknown): TranslationJson | null =>
  typeof value === 'object' && value !== null && 'base' in value ? (value as TranslationJson) : null;

const FENCE = /^ {0,3}(```+|~~~+)/;

/** Bloques separados por líneas en blanco. El código no se corta, y lo indentado sigue en su bloque. */
export function splitBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  let blank = false;
  const flush = () => {
    const text = current.join('\n').trimEnd();
    if (text.trim()) blocks.push(text);
    current = [];
  };
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      current.push(line);
      if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).replace(/[`~]/g, '')) fence = null;
      continue;
    }
    if (!line.trim()) {
      if (current.length) current.push('');
      blank = true;
      continue;
    }
    // Tras una línea en blanco empieza otro bloque, salvo que siga indentado (un punto de una lista).
    if (blank && !(current.length && /^(?: {2,}|\t)/.test(line))) flush();
    blank = false;
    fence = FENCE.exec(line)?.[1] ?? null;
    current.push(line);
  }
  flush();
  return blocks;
}

export const joinBlocks = (blocks: readonly string[]): string => blocks.map((b) => b.trim() && b.trimEnd()).filter(Boolean).join('\n\n');

const PAGE_ONLY = /^\*?\[p\. [^\]\n]{1,40}\]\*?$/;
const IMAGE_ONLY = /^!\[[^\]\n]*\]\(\S+\)$/;

/** Lo que es igual en los dos idiomas: lo copia el sistema, sin gastar tokens ni arriesgar una URL. */
export const isCopied = (block: string): boolean => PAGE_ONLY.test(block) || IMAGE_ONLY.test(block) || FENCE.test(block);

const MARK = /^\[¶(\d+)\][ \t]*/gm;

/** El texto para el agente: cada bloque por traducir lleva su marca `[¶12]`; los que se copian, no. */
export const markBlocks = (blocks: readonly string[]): string =>
  blocks.map((b, i) => (isCopied(b) ? b : `[¶${i + 1}]\n${b}`)).join('\n\n');

const imagesIn = (text: string) => [...text.matchAll(/!\[[^\]]*\]\((\S+?)\)/g)].map((m) => m[1]);

/** Lee una entrega del agente: el texto que sigue a cada marca. Con errores no se guarda nada. */
export function parseSegments(text: string, blocks: readonly string[]): { segments: Record<string, string>; errors: string[]; short: number[] } {
  const marks = [...text.replace(/\r\n?/g, '\n').matchAll(MARK)];
  const source = text.replace(/\r\n?/g, '\n');
  const segments: Record<string, string> = {};
  const errors: string[] = [];
  const short: number[] = [];
  if (!marks.length) return { segments, short, errors: ['No hay ninguna marca: cada párrafo traducido empieza con la suya, p. ej. «[¶12]», sola en su línea.'] };
  if (source.slice(0, marks[0].index).trim()) errors.push('Hay texto antes de la primera marca.');
  marks.forEach((mark, i) => {
    const n = Number(mark[1]);
    const base = blocks[n - 1] as string | undefined;
    const body = source.slice(mark.index + mark[0].length, marks[i + 1]?.index).trim();
    if (base === undefined) return void errors.push(`[¶${n}] no existe en el texto.`);
    // Un bloque que copia el sistema: si el agente lo devuelve igual, no se usa.
    if (isCopied(base)) return;
    if (String(n) in segments) return void errors.push(`[¶${n}] está repetida.`);
    if (!body) return void errors.push(`[¶${n}] está vacía.`);
    const lost = imagesIn(base).filter((url) => !body.includes(url));
    if (lost.length) errors.push(`[¶${n}] perdió la imagen ${lost[0]}.`);
    segments[n] = body;
    if (base.length > 300 && body.length < base.length * 0.5) short.push(n);
  });
  return { segments, errors, short };
}

/** Arma la traducción con lo entregado y lo copiado; `missing` son los bloques que faltan. */
export function composeTranslation(blocks: readonly string[], segments: Record<string, string>): { contentMd: string; rows: Row[]; missing: number[] } {
  const out: string[] = [];
  const missing: number[] = [];
  const rows = blocks.map((b, i): Row => {
    const own = isCopied(b) ? [b] : splitBlocks(segments[i + 1] ?? '');
    if (!own.length) missing.push(i + 1);
    out.push(...own);
    return [1, own.length];
  });
  return { contentMd: joinBlocks(out), rows, missing };
}

/** [1,2,3,7] → «1–3, 7». */
export function ranges(numbers: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < numbers.length; i++) {
    const from = numbers[i];
    while (numbers[i + 1] === numbers[i] + 1) i++;
    out.push(from === numbers[i] ? String(from) : `${from}–${numbers[i]}`);
  }
  return out.join(', ');
}

/** Pares [viejo, nuevo] de bloques iguales, en orden (subsecuencia común más larga). */
function commonBlocks(a: readonly string[], b: readonly string[]): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const n = a.length - start - end;
  const m = b.length - start - end;
  const width = m + 1;
  const best = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i * width + j] =
        a[start + i] === b[start + j] ? best[(i + 1) * width + j + 1] + 1 : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    }
  }
  const pairs: [number, number][] = Array.from({ length: start }, (_, i) => [i, i]);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[start + i] === b[start + j]) pairs.push([start + i++, start + j++]);
    else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++;
    else j++;
  }
  for (let k = end; k > 0; k--) pairs.push([a.length - k, b.length - k]);
  return pairs;
}

/**
 * Vuelve a calzar las filas después de editar uno de los lados (0 = original, 1 = traducción):
 * un bloque igual conserva su fila; uno nuevo o cambiado toma la del que estaba en su lugar.
 * `changed` marca las filas tocadas y `kept`, la proporción de bloques que siguen iguales.
 */
export function realign(rows: readonly Row[], side: 0 | 1, before: readonly string[], after: readonly string[]): { rows: Row[]; changed: boolean[]; kept: number } {
  const rowOf: number[] = [];
  rows.forEach((row, r) => {
    for (let k = 0; k < row[side]; k++) rowOf.push(r);
  });
  const pairs = commonBlocks(before, after);
  const counts = rows.map(() => 0);
  const touched = rows.map(() => false);
  let lastOld = -1;
  let lastNew = -1;
  for (const [o, n] of [...pairs, [before.length, after.length] as [number, number]]) {
    for (let k = lastOld + 1; k < o; k++) touched[rowOf[k]] = true;
    for (let j = lastNew + 1; j < n; j++) {
      const slot = lastOld + j - lastNew;
      const old = slot < o ? slot : o - 1 > lastOld ? o - 1 : Math.max(lastOld, 0);
      const r = rowOf[old] ?? 0;
      counts[r]++;
      touched[r] = true;
    }
    if (o < before.length) counts[rowOf[o]]++;
    [lastOld, lastNew] = [o, n];
  }
  const out: Row[] = [];
  const changed: boolean[] = [];
  rows.forEach((row, r) => {
    const next: Row = side === 0 ? [counts[r], row[1]] : [row[0], counts[r]];
    if (next[0] + next[1] === 0) return;
    out.push(next);
    changed.push(touched[r]);
  });
  return { rows: out, changed, kept: before.length ? pairs.length / before.length : 0 };
}

export const rowsFit = (rows: readonly Row[], base: readonly string[], translation: readonly string[]): boolean =>
  rows.reduce((sum, r) => sum + r[0], 0) === base.length && rows.reduce((sum, r) => sum + r[1], 0) === translation.length;

interface Shape {
  length: number;
  type: 'heading' | 'code' | 'image' | 'page' | 'text';
  /** Páginas e imágenes que menciona: valen lo mismo en los dos idiomas. */
  anchors: string[];
}

function shapeOf(block: string): Shape {
  const type = /^#{1,6} /.test(block) ? 'heading' : FENCE.test(block) ? 'code' : PAGE_ONLY.test(block) ? 'page' : block.startsWith('![') ? 'image' : 'text';
  const pages = [...block.matchAll(/\[p\. ([^\]\n]{1,40})\]/g)].map((m) => `p${m[1]}`);
  return { length: block.replace(/\]\(\S+?\)/g, ']').length, type, anchors: [...pages, ...imagesIn(block)] };
}

/** Cuántos bloques de cada lado puede juntar una fila. */
const MOVES: readonly Row[] = [[1, 1], [1, 0], [0, 1], [1, 2], [2, 1], [1, 3], [3, 1], [2, 2]];

/**
 * Calza dos textos sin datos guardados (las traducciones anteriores a D15): programación dinámica
 * sobre el largo de los bloques, su tipo y las páginas e imágenes que comparten. Es aproximado.
 */
export function alignByShape(base: readonly string[], translation: readonly string[]): Row[] {
  const a = base.map(shapeOf);
  const b = translation.map(shapeOf);
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const cost = new Float64Array((n + 1) * width).fill(Infinity);
  const from = new Int8Array((n + 1) * width).fill(-1);
  cost[0] = 0;
  // El español sale algo más largo; se estima con los totales.
  const total = (s: Shape[]) => s.reduce((sum, x) => sum + x.length, 0) || 1;
  const ratio = Math.min(Math.max(total(b) / total(a), 0.5), 2);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const here = cost[i * width + j];
      if (here === Infinity) continue;
      MOVES.forEach(([di, dj], move) => {
        if (i + di > n || j + dj > m) return;
        const left = a.slice(i, i + di);
        const right = b.slice(j, j + dj);
        let c = 0;
        if (!di || !dj) {
          const alone = (left[0] ?? right[0])!;
          c = alone.type === 'page' ? 1.5 : 3 + Math.min(alone.length / 400, 3);
        } else {
          const [la, lb] = [left.reduce((s, x) => s + x.length, 0) * ratio, right.reduce((s, x) => s + x.length, 0)];
          c = Math.abs(Math.log((lb + 20) / (la + 20))) * 3 + (di + dj - 2) * 0.8;
          if (left[0].type !== right[0].type) c += 2;
          const anchors = new Set(left.flatMap((x) => x.anchors));
          const other = right.flatMap((x) => x.anchors);
          const shared = other.filter((x) => anchors.has(x)).length;
          c += (anchors.size + other.length - 2 * shared) * 2 - shared * 3;
        }
        const at = (i + di) * width + j + dj;
        if (here + c < cost[at]) {
          cost[at] = here + c;
          from[at] = move;
        }
      });
    }
  }
  const rows: Row[] = [];
  for (let i = n, j = m; i || j; ) {
    const [di, dj] = MOVES[from[i * width + j]];
    rows.push([di, dj]);
    i -= di;
    j -= dj;
  }
  return rows.reverse();
}

/** El texto de cada fila. */
export function rowTexts(rows: readonly Row[], base: readonly string[], translation: readonly string[]): { base: string; translation: string }[] {
  let i = 0;
  let j = 0;
  return rows.map(([di, dj]) => ({ base: joinBlocks(base.slice(i, (i += di))), translation: joinBlocks(translation.slice(j, (j += dj))) }));
}

const SPANISH = new Set('el los las una del que por con para como más está esto pero sus también cuando entre sin sobre este esta puede'.split(' '));
const ENGLISH = new Set('the of and to is that for it with as are this be you from we have not by or an can which their will'.split(' '));

/** Idioma aproximado, por sus palabras más comunes: solo sirve para elegir valores por omisión. */
export function looksSpanish(text: string): boolean {
  let es = 0;
  let en = 0;
  for (const word of text.slice(0, 20_000).toLowerCase().match(/\p{L}+/gu) ?? []) {
    if (SPANISH.has(word)) es++;
    else if (ENGLISH.has(word)) en++;
  }
  return es > en;
}

/** Idiomas a los que se traduce; por ahora, solo entre español e inglés. */
export type TranslationTarget = 'es' | 'en';

/** Lo que está en español se traduce al inglés; lo demás, al español. */
export const translationTarget = (text: string): TranslationTarget => (looksSpanish(text) ? 'en' : 'es');

/** El `content_json` de una versión editada a mano de una traducción. */
export function carryTranslation(json: unknown, before: string, after: string): unknown {
  const t = translationJson(json);
  if (!t?.rows) return json;
  return { ...t, rows: realign(t.rows, 1, splitBlocks(before), splitBlocks(after)).rows } satisfies TranslationJson;
}
