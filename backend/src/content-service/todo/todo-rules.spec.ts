import { describe, expect, it } from 'vitest';
import { chapterTodoTitle, completedAtFor, placeBefore } from './todo-rules.js';

describe('placeBefore', () => {
  it('inserta una tarea que viene de otra columna delante de la indicada', () => {
    expect(placeBefore(['a', 'b'], ['x'], 'b')).toEqual(['a', 'x', 'b']);
    expect(placeBefore(['a', 'b'], ['x'], 'a')).toEqual(['x', 'a', 'b']);
  });

  it('sin referencia, o si ya no está en la columna, va al final', () => {
    expect(placeBefore(['a', 'b'], ['x'])).toEqual(['a', 'b', 'x']);
    expect(placeBefore(['a', 'b'], ['x'], null)).toEqual(['a', 'b', 'x']);
    expect(placeBefore(['a', 'b'], ['x'], 'z')).toEqual(['a', 'b', 'x']);
    expect(placeBefore([], ['x'])).toEqual(['x']);
  });

  it('reordena dentro de la misma columna, hacia arriba y hacia abajo', () => {
    expect(placeBefore(['a', 'b', 'c'], ['c'], 'a')).toEqual(['c', 'a', 'b']);
    expect(placeBefore(['a', 'b', 'c'], ['a'], 'c')).toEqual(['b', 'a', 'c']);
    expect(placeBefore(['a', 'b', 'c'], ['a'])).toEqual(['b', 'c', 'a']);
  });

  it('soltarla sobre sí misma no cambia nada', () => {
    expect(placeBefore(['a', 'b', 'c'], ['b'], 'b')).toEqual(['a', 'b', 'c']);
  });

  it('mueve varias juntas y en el orden recibido, aunque estuvieran separadas', () => {
    expect(placeBefore(['a', 'b'], ['x', 'y'], 'b')).toEqual(['a', 'x', 'y', 'b']);
    expect(placeBefore(['a', 'b', 'c', 'd'], ['b', 'd'], 'a')).toEqual(['b', 'd', 'a', 'c']);
    expect(placeBefore(['a', 'b', 'c', 'd'], ['a', 'c'])).toEqual(['b', 'd', 'a', 'c']);
  });

  it('un grupo soltado sobre una de las suyas queda delante de la siguiente que no se mueve', () => {
    expect(placeBefore(['a', 'b', 'c', 'd'], ['b', 'c'], 'b')).toEqual(['a', 'b', 'c', 'd']);
    expect(placeBefore(['a', 'b', 'c'], ['b', 'c'], 'c')).toEqual(['a', 'b', 'c']);
  });
});

describe('chapterTodoTitle', () => {
  it('lleva el número si el capítulo lo tiene y cabe en la columna', () => {
    expect(chapterTodoTitle({ number: 3, title: 'Roles' })).toBe('3. Roles');
    expect(chapterTodoTitle({ number: null, title: 'Prólogo' })).toBe('Prólogo');
    expect(chapterTodoTitle({ number: 1, title: 'x'.repeat(300) })).toHaveLength(200);
  });
});

describe('completedAtFor', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  const before = new Date('2026-12-01T12:00:00Z');

  it('se pone al llegar a Hecho y se conserva al reordenar', () => {
    expect(completedAtFor('done', null, now)).toBe(now);
    expect(completedAtFor('done', before, now)).toBe(before);
  });

  it('se quita al volver a otra columna', () => {
    expect(completedAtFor('doing', before, now)).toBeNull();
  });
});
