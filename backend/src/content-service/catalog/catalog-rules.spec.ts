import { describe, expect, it } from 'vitest';
import type { RoadmapItemDto } from '../../contracts/catalog.contracts.js';
import { isoDate, priorityFromText, sameUrl, stableJson, statusFromText, validateRoadmapRow } from './catalog-rules.js';

const known = { categories: ['03-IA'], courseIds: ['UD-002-x'] };
const item = (values: Partial<RoadmapItemDto>) => ({ title: 'Curso', ...values }) as RoadmapItemDto;
const rpcMessage = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as { getError(): { statusCode: number; message: string } }).getError();
  }
  throw new Error('no lanzó');
};

describe('catalog-rules', () => {
  it('traduce los textos de los .md a los enums', () => {
    expect(statusFromText('En curso', 'planned')).toBe('in_progress');
    expect(statusFromText('cualquier cosa', 'planned')).toBe('planned');
    expect(priorityFromText('alta')).toBe('high');
    expect(priorityFromText('')).toBeNull();
  });

  it('acepta solo fechas reales YYYY-MM-DD', () => {
    expect(isoDate('2026-10-02')).toBe('2026-10-02');
    expect(isoDate('2026-02-30')).toBeNull();
    expect(isoDate('octubre')).toBeNull();
  });

  it('compara JSON sin depender del orden de las claves (jsonb lo reordena)', () => {
    expect(stableJson({ b: 1, a: { d: 2, c: 3 } })).toBe(stableJson({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it('detecta la misma URL de Udemy con otro subdominio o clase', () => {
    expect(sameUrl('https://www.udemy.com/course/x/', 'https://empresa.udemy.com/course/x/learn/lecture/1')).toBe(true);
    expect(sameUrl('', '')).toBe(false);
  });

  it('limpia la fila y aplica las reglas del roadmap', () => {
    const row = validateRoadmapRow(item({ title: '  A | B\n', priority: 'ALTA', courseId: 'UD-002-x' }), known);
    expect(row).toMatchObject({ title: 'A / B', priority: 'alta', courseId: 'UD-002-x', url: '' });

    expect(rpcMessage(() => validateRoadmapRow(item({ title: ' ' }), known))).toEqual({
      statusCode: 400,
      message: 'El nombre del curso es obligatorio.',
    });
    expect(rpcMessage(() => validateRoadmapRow(item({ url: 'ftp://x' }), known)).message).toBe(
      'La URL debe empezar con https://',
    );
    expect(rpcMessage(() => validateRoadmapRow(item({ category: '01-x' }), known)).message).toContain('no existe');
    expect(rpcMessage(() => validateRoadmapRow(item({ courseId: 'UD-9' }), known)).message).toContain('no existe');
    expect(rpcMessage(() => validateRoadmapRow(item({ status: 'listo' }), known)).message).toContain('pendiente');
  });
});
