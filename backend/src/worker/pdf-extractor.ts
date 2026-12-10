import { extractOutline, extractText, getDocumentProxy } from 'unpdf';
import type { BookmarkItem } from '../content-service/book/book-rules.js';
import type { WorkerPage } from '../contracts/book.contracts.js';

/** Páginas por lote: cada lote se guarda y renueva el lease. */
export const PAGE_BATCH = 50;
/** Menos caracteres que esto en una página = sin texto (portada, figura, página escaneada). */
const MIN_TEXT_CHARS = 20;

type OutlineItem = Awaited<ReturnType<typeof extractOutline>>[number];

const toBookmark = (item: OutlineItem): BookmarkItem => ({
  title: item.title,
  page: item.targetPageNumber,
  children: item.items.map(toBookmark),
});

/** Une las líneas cortadas y quita los espacios de más que deja la extracción. */
export function tidyPageText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface PdfExtraction {
  pageCount: number;
  bookmarks: BookmarkItem[];
  /** Cuenta las páginas con texto; `onBatch` recibe cada lote para guardarlo. */
  readPages(onBatch: (pages: WorkerPage[]) => Promise<void>): Promise<number>;
  close(): Promise<void>;
}

/**
 * Abre el PDF (D12-a) y entrega su índice (bookmarks, con la página ya resuelta), sus
 * etiquetas de página impresas (D12-f) y el texto página por página, en lotes.
 */
export async function openPdf(bytes: Uint8Array): Promise<PdfExtraction> {
  const pdf = await getDocumentProxy(bytes);
  const pageCount = pdf.numPages;
  const bookmarks = (await extractOutline(pdf)).map(toBookmark);
  const labels = ((await pdf.getPageLabels()) ?? []) as (string | null)[];

  return {
    pageCount,
    bookmarks,
    async readPages(onBatch) {
      let withText = 0;
      for (let first = 1; first <= pageCount; first += PAGE_BATCH) {
        const numbers = Array.from({ length: Math.min(PAGE_BATCH, pageCount - first + 1) }, (_, i) => first + i);
        const { text } = await extractText(pdf, { pages: numbers });
        const pages = numbers.map((page, i) => {
          const clean = tidyPageText(text[i] ?? '');
          if (clean.length >= MIN_TEXT_CHARS) withText++;
          return { page, label: labels[page - 1]?.trim() || null, text: clean };
        });
        await onBatch(pages);
      }
      return withText;
    },
    close: () => pdf.loadingTask.destroy(),
  };
}
