import { describe, expect, it } from 'vitest';
import { type BookmarkItem, chapterText, keepImage, outlineErrors, outlineFromBookmarks, parseBookToc } from './book-rules.js';

const item = (title: string, page: number | null, children: BookmarkItem[] = []): BookmarkItem => ({ title, page, children });

describe('outlineFromBookmarks', () => {
  it('primer nivel con hijos = partes; los capítulos se numeran de corrido y cierran su rango', () => {
    const { outline, warnings } = outlineFromBookmarks(
      [item('Prólogo', 3), item('Parte I: Fundamentos', 5, [item('Uno', 5), item('Dos', 20)]), item('Parte II', 40, [item('Tres', 41)])],
      100,
    );
    expect(warnings).toEqual([]);
    expect(outline?.parts.map((p) => [p.number, p.title, p.chapters.map((c) => [c.number, c.pageStart, c.pageEnd])])).toEqual([
      [1, 'Parte I: Fundamentos', [[2, 5, 19], [3, 20, 40]]],
      [2, 'Parte II', [[4, 41, 100]]],
    ]);
    expect(outline?.chapters).toEqual([{ number: 1, title: 'Prólogo', pageStart: 3, pageEnd: 4 }]);
  });

  it('avisa de entradas sin página y de un tercer nivel; sin nada útil no hay propuesta', () => {
    const { outline, warnings } = outlineFromBookmarks([item('Uno', 1, []), item('Sin destino', null), item('Dos', 10, [])], 30);
    expect(outline?.chapters.map((c) => c.title)).toEqual(['Uno', 'Dos']);
    expect(warnings[0]).toMatch(/1 entradas/);
    expect(outlineFromBookmarks([item('x', null)], 10).outline).toBeNull();
  });
});

describe('parseBookToc', () => {
  it('un capítulo sin número que choca con otro hace numerar todos de corrido, por página', () => {
    const { outline, warnings } = parseBookToc('Prólogo ..... 1\nParte I: Uno\n1. A ..... 4\n2. B ..... 7', [], 14, 2);
    expect(outline.chapters.map((c) => [c.number, c.title, c.pageStart])).toEqual([[1, 'Prólogo', 3]]);
    expect(outline.parts[0].chapters.map((c) => [c.number, c.title])).toEqual([
      [2, 'A'],
      [3, 'B'],
    ]);
    expect(warnings.some((w) => w.includes('de corrido'))).toBe(true);
  });

  it('pasa las páginas impresas a páginas del archivo por su etiqueta', () => {
    const labels = [null, 'i', 'ii', '1', '2', '3', '4', '5', '6', '7'];
    const { outline, ignored } = parseBookToc('Contenido\nParte 1: Inicio\n1. Primero ....... 1\n2. Segundo 4\nApéndice ..... 7', labels, 10);
    expect(ignored).toBe(1);
    expect(outline.parts[0].chapters.map((c) => [c.number, c.title, c.pageStart, c.pageEnd])).toEqual([
      [1, 'Primero', 4, 6],
      [2, 'Segundo', 7, 9],
      [3, 'Apéndice', 10, 10],
    ]);
  });

  it('sin etiquetas suma el desplazamiento y avisa de las páginas fuera del PDF', () => {
    const { outline, warnings } = parseBookToc('Capítulo 1: Uno 1\nCapítulo 2: Dos 15\nCapítulo 3: Tres 99', [], 20, 4);
    expect(outline.chapters.map((c) => [c.number, c.pageStart, c.pageEnd])).toEqual([
      [1, 5, 18],
      [2, 19, 20],
    ]);
    expect(warnings[0]).toMatch(/fuera del PDF/);
  });
});

describe('outlineErrors y chapterText', () => {
  it('detecta números repetidos y rangos inválidos', () => {
    const errors = outlineErrors(
      { parts: [], chapters: [{ number: 1, title: 'a', pageStart: 5, pageEnd: 3 }, { number: 1, title: 'b', pageStart: 6, pageEnd: 50 }] },
      40,
    );
    expect(errors).toHaveLength(3);
  });

  it('marca cada página con su número impreso y omite las vacías', () => {
    expect(chapterText([{ page: 6, label: null, text: 'b' }, { page: 5, label: '12', text: ' a ' }, { page: 7, label: '14', text: '  ' }])).toBe(
      '[p. 12]\na\n\n[p. 6]\nb',
    );
  });
});

describe('chapterText con imágenes', () => {
  it('marca cada imagen al final de su página, en orden, y conserva una página que solo tiene imagen', () => {
    const text = chapterText(
      [
        { page: 27, label: '5', text: 'Figure 1-1. Una arquitectura.' },
        { page: 28, label: '6', text: '' },
        { page: 29, label: '7', text: 'Sin imagen.' },
      ],
      [
        { page: 27, position: 2, url: '/img/b' },
        { page: 27, position: 1, url: '/img/a' },
        { page: 28, position: 1, url: '/img/c' },
      ],
    );
    expect(text).toBe(
      '[p. 5]\nFigure 1-1. Una arquitectura.\n[imagen 1 de la p. 5: /img/a]\n[imagen 2 de la p. 5: /img/b]\n\n[p. 6]\n[imagen 1 de la p. 6: /img/c]\n\n[p. 7]\nSin imagen.',
    );
  });

  it('descarta íconos chicos', () => {
    expect(keepImage(394, 514)).toBe(false);
    expect(keepImage(2880, 1037)).toBe(true);
  });
});

