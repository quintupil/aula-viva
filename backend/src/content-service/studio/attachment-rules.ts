/**
 * Reglas puras de los adjuntos (D10, iteración 2). Se acepta cualquier tipo de archivo
 * (D10-d); el nombre que manda el navegador es solo un dato y se sanea antes de guardarlo.
 */

const MAX_FILENAME = 255;

/**
 * Nombre de archivo apto para mostrar y para `Content-Disposition`: sin ruta (`../`, `C:\`),
 * sin caracteres de control y de a lo sumo 255 caracteres, conservando la extensión.
 * Nunca se usa para formar una ruta en el disco: allí el archivo se llama por su id.
 */
export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean || /^\.+$/.test(clean)) return 'archivo';
  if (clean.length <= MAX_FILENAME) return clean;
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 && clean.length - dot <= 16 ? clean.slice(dot) : '';
  return clean.slice(0, MAX_FILENAME - ext.length) + ext;
}

/** Título por omisión de un archivo: su nombre sin la extensión. */
export function titleFromFilename(filename: string): string {
  const dot = filename.lastIndexOf('.');
  const title = (dot > 0 ? filename.slice(0, dot) : filename).trim();
  return (title || filename).slice(0, 300);
}

/** Título por omisión de un enlace: el dominio y la ruta, sin el protocolo. */
export function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    return `${u.hostname}${path}`.slice(0, 300);
  } catch {
    return url.slice(0, 300);
  }
}

/**
 * Tipos que el navegador puede abrir sin riesgo de ejecutar código en el origen de la app:
 * PDF e imágenes rasterizadas. Es el mismo criterio de `serveFile` de `@nestjs/storage`
 * (que igual manda como adjunto lo que no es seguro); aquí sirve para mostrar «Abrir».
 * El tipo viene de los primeros bytes del archivo, no de lo que dijo el navegador.
 */
const INLINE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);

export function isInlineType(contentType: string): boolean {
  return INLINE_TYPES.has(contentType.split(';')[0].trim().toLowerCase());
}
