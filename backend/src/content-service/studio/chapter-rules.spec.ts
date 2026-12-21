import { describe, expect, it } from 'vitest';
import { chapterSaveAction, noteCreationDates, originalSaveError } from './chapter-rules.js';

describe('chapterSaveAction', () => {
  it('crea la versión 1 si el capítulo no tiene el artefacto', () => {
    expect(chapterSaveAction(null, 'abc')).toBe('create');
  });

  it('aprueba con edición si la vigente es un borrador, aunque el contenido sea el mismo', () => {
    expect(chapterSaveAction({ checksum: 'abc', reviewStatus: 'draft' }, 'abc')).toBe('approveDraft');
    expect(chapterSaveAction({ checksum: 'abc', reviewStatus: 'draft' }, 'xyz')).toBe('approveDraft');
  });

  it('no crea una versión si el contenido aprobado no cambió', () => {
    expect(chapterSaveAction({ checksum: 'abc', reviewStatus: 'approved' }, 'abc')).toBe('unchanged');
  });

  it('crea una versión nueva si el contenido aprobado cambió', () => {
    expect(chapterSaveAction({ checksum: 'abc', reviewStatus: 'approved' }, 'xyz')).toBe('newVersion');
    expect(chapterSaveAction({ checksum: null, reviewStatus: 'approved' }, 'xyz')).toBe('newVersion');
  });
});

describe('originalSaveError', () => {
  it('deja crear el texto o reemplazar uno aprobado', () => {
    expect(originalSaveError('summary', 'create')).toBeNull();
    expect(originalSaveError('summary', 'newVersion')).toBeNull();
    expect(originalSaveError('summary', 'unchanged')).toBeNull();
  });

  it('no aprueba un borrador pendiente ni reemplaza otros textos', () => {
    expect(originalSaveError('summary', 'approveDraft')?.statusCode).toBe(409);
    expect(originalSaveError('translation', 'newVersion')?.statusCode).toBe(400);
  });
});

describe('noteCreationDates', () => {
  it('toma la fecha de la primera versión de cada nota, en cualquier orden', () => {
    const d = (day: number) => new Date(Date.UTC(2026, 11, day));
    const dates = noteCreationDates([
      { slug: 'dudas', createdAt: d(5) },
      { slug: 'dudas', createdAt: d(2) },
      { slug: 'comandos', createdAt: d(3) },
      { slug: null, createdAt: d(1) },
    ]);
    expect(dates.get('dudas')).toEqual(d(2));
    expect(dates.get('comandos')).toEqual(d(3));
    expect(dates.size).toBe(2);
  });
});
