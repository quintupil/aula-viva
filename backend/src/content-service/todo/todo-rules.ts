import type { TodoStatus } from '../../contracts/todo.contracts.js';

/**
 * Orden de una columna después de poner en ella `ids`, juntas y en ese orden, delante de `beforeId`.
 * Sin `beforeId`, o si esa tarea ya no está en la columna (la movieron en otra pestaña), quedan al
 * final. Si `beforeId` es una de las que se mueven, cuenta la siguiente que no se mueve: soltar una
 * tarea sobre sí misma la deja donde estaba.
 */
export function placeBefore(column: string[], ids: string[], beforeId?: string | null): string[] {
  const moving = new Set(ids);
  const from = beforeId ? column.indexOf(beforeId) : -1;
  const anchor = from < 0 ? undefined : column.slice(from).find((x) => !moving.has(x));
  const rest = column.filter((x) => !moving.has(x));
  const at = anchor === undefined ? rest.length : rest.indexOf(anchor);
  return [...rest.slice(0, at), ...ids, ...rest.slice(at)];
}

/** Título de la tarea de un capítulo: `3. Roles`, como lo muestra la web, dentro del largo de la columna. */
export const chapterTodoTitle = (node: { number: number | null; title: string }): string =>
  (node.number === null ? node.title : `${node.number}. ${node.title}`).slice(0, 200);

/** Fecha de término: se pone al llegar a Hecho, se conserva mientras siga ahí y se quita al salir. */
export const completedAtFor = (status: TodoStatus, current: Date | null, now: Date): Date | null =>
  status === 'done' ? (current ?? now) : null;
