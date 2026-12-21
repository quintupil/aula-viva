import type { TodoStatus } from '../../contracts/todo.contracts.js';

/**
 * Orden de una columna después de poner en ella `id` delante de `beforeId`. Sin `beforeId`, o si
 * esa tarea ya no está en la columna (la movieron en otra pestaña), queda al final.
 */
export function placeBefore(column: string[], id: string, beforeId?: string | null): string[] {
  const rest = column.filter((x) => x !== id);
  const at = beforeId && beforeId !== id ? rest.indexOf(beforeId) : -1;
  // Soltarla sobre sí misma la deja donde estaba.
  if (beforeId === id && column.includes(id)) return column;
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** Fecha de término: se pone al llegar a Hecho, se conserva mientras siga ahí y se quita al salir. */
export const completedAtFor = (status: TodoStatus, current: Date | null, now: Date): Date | null =>
  status === 'done' ? (current ?? now) : null;
