import type { ReviewStatus } from '../../contracts/content.contracts.js';

/**
 * Qué hace guardar desde la página del capítulo la síntesis o la transcripción formateada (D10):
 *
 * - `create`: el capítulo todavía no tiene ese artefacto; se crea la versión 1, aprobada.
 * - `unchanged`: el contenido es el mismo; no se crea una versión.
 * - `approveDraft`: la vigente es un borrador de un trabajo; guardar equivale a aprobarlo con
 *   edición, como en Revisión (así no hay dos caminos con reglas distintas).
 * - `newVersion`: la vigente está aprobada; se guarda una versión nueva y la anterior queda en
 *   el historial.
 */
export type ChapterSaveAction = 'create' | 'unchanged' | 'approveDraft' | 'newVersion';

export function chapterSaveAction(
  current: { checksum: string | null; reviewStatus: ReviewStatus } | null,
  checksum: string,
): ChapterSaveAction {
  if (!current) return 'create';
  if (current.reviewStatus === 'draft') return 'approveDraft';
  return current.checksum === checksum ? 'unchanged' : 'newVersion';
}

/** Quién firma una versión guardada desde la página: la persona, a mano o partiendo del texto original. */
export type ChapterAuthor = 'user' | 'original';

/**
 * Por qué no se puede guardar el texto original como texto del capítulo, o null si se puede. Con
 * un borrador pendiente, guardar lo aprobaría sin querer: primero se revisa.
 */
export function originalSaveError(kind: string, action: ChapterSaveAction): { statusCode: 400 | 409; message: string } | null {
  if (kind !== 'summary') return { statusCode: 400, message: 'El texto original solo puede reemplazar el texto del capítulo.' };
  if (action === 'approveDraft') {
    return { statusCode: 409, message: 'Hay un borrador pendiente de revisión: apruébalo o descártalo antes de reemplazar el texto por el original.' };
  }
  return null;
}

/** Momento en que se creó cada nota: la fecha de su primera versión. */
export function noteCreationDates(versions: { slug: string | null; createdAt: Date }[]): Map<string, Date> {
  const first = new Map<string, Date>();
  for (const { slug, createdAt } of versions) {
    if (slug === null) continue;
    const seen = first.get(slug);
    if (!seen || createdAt < seen) first.set(slug, createdAt);
  }
  return first;
}
