/**
 * Reglas puras del tiempo de lectura (D11-a). La interfaz cuenta los segundos con la página
 * visible y en uso, y los informa cada minuto; el servidor no confía ciegamente en ese número.
 */

/** Holgura para el reloj del navegador y la latencia de la red. */
const SLACK_SECONDS = 10;

/**
 * Segundos activos que se guardan para una sesión: nunca bajan (un aviso viejo que llega tarde
 * no borra tiempo), y nunca superan el tiempo real desde que se abrió la página.
 */
export function acceptedActiveSeconds(previous: number, reported: number, startedAt: Date, now: Date): number {
  const elapsed = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 1000)) + SLACK_SECONDS;
  const capped = Math.min(Math.max(0, Math.floor(reported)), elapsed);
  return Math.max(previous, capped);
}

/** Una sesión sin actividad durante este tiempo ya no acepta avisos: la página se cerró. */
export const SESSION_STALE_SECONDS = 6 * 60 * 60;

export function isStaleSession(lastSeenAt: Date, now: Date): boolean {
  return now.getTime() - lastSeenAt.getTime() > SESSION_STALE_SECONDS * 1000;
}
