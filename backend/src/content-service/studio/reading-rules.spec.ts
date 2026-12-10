import { describe, expect, it } from 'vitest';
import { acceptedActiveSeconds, isStaleSession, SESSION_STALE_SECONDS } from './reading-rules.js';

const start = new Date('2026-12-10T10:00:00Z');
const at = (seconds: number) => new Date(start.getTime() + seconds * 1000);

describe('acceptedActiveSeconds', () => {
  it('acepta lo informado si cabe en el tiempo real', () => {
    expect(acceptedActiveSeconds(0, 120, start, at(300))).toBe(120);
  });

  it('nunca baja: un aviso viejo no borra tiempo', () => {
    expect(acceptedActiveSeconds(200, 120, start, at(300))).toBe(200);
  });

  it('no supera el tiempo desde que se abrió la página (con 10 s de holgura)', () => {
    expect(acceptedActiveSeconds(0, 10_000, start, at(60))).toBe(70);
  });

  it('ignora valores negativos o con decimales', () => {
    expect(acceptedActiveSeconds(0, -5, start, at(60))).toBe(0);
    expect(acceptedActiveSeconds(0, 42.9, start, at(60))).toBe(42);
  });
});

describe('isStaleSession', () => {
  it('una sesión sin avisos por más de 6 horas está cerrada', () => {
    expect(isStaleSession(start, at(SESSION_STALE_SECONDS - 1))).toBe(false);
    expect(isStaleSession(start, at(SESSION_STALE_SECONDS + 1))).toBe(true);
  });
});
