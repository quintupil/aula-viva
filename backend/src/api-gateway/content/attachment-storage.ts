import { randomUUID } from 'node:crypto';

/**
 * Archivos adjuntos en el disco (D10, iteración 2; D10-c: `@nestjs/storage`).
 *
 * La clave es `{2 primeros caracteres del id}/{id}`: solo ids generados aquí, nunca el nombre
 * que manda el navegador, y repartidos en subcarpetas para no juntar miles en una. El id es
 * también el de la fila en `content.files`. El dueño no va en la clave: la clave se arma
 * mientras llega la subida, y quien decide los permisos es la base de datos.
 */
export const storageKeyFor = (fileId: string) => `${fileId.slice(0, 2)}/${fileId}`;

/** Una clave nueva para una subida. */
export const newStorageKey = () => storageKeyFor(randomUUID());

/** El id del archivo a partir de su clave (la última parte). */
export const fileIdOf = (storageKey: string) => storageKey.slice(storageKey.lastIndexOf('/') + 1);

/**
 * 500 MB por archivo (D10-d; eran 100 MB hasta el 2026-12-10). Se lee al cargar el módulo: el
 * límite de multer es estático. El frontend lo pide con `GET /api/attachments/limits`.
 */
export const DEFAULT_FILES_MAX_BYTES = 500 * 1024 * 1024;

export function filesMaxBytes(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_FILES_MAX_BYTES;
}
