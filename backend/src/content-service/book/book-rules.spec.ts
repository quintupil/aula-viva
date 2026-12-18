import { describe, expect, it } from 'vitest';
import {
  type BookmarkItem,
  CHAPTER_OPENING_CHARS,
  chapterText,
  FRONT_MATTER_PAGES,
  isNoOutlineWarning,
  NO_OUTLINE_WARNING,
  keepImage,
  OUTLINE_FULL_PAGES,
  OUTLINE_HEAD_CHARS,
  outlineErrors,
  outlineFromBookmarks,
  outlineFromProposal,
  outlineRequestText,
  parseBookToc,
  replaceBlockedMessage,
  studyGuideText,
  withClosedRanges,
} from './book-rules.js';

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

describe('replaceBlockedMessage', () => {
  it('sin nodos con contenido propio, se puede reemplazar', () => {
    expect(replaceBlockedMessage([])).toBeNull();
  });

  it('nombra hasta 5 nodos con su motivo y cuenta el resto', () => {
    const message = replaceBlockedMessage(Array.from({ length: 7 }, (_, i) => ({ title: `C${i + 1}`, reason: 'tiene adjuntos' })));
    expect(message).toContain('«C1» (tiene adjuntos)');
    expect(message).toContain('«C5»');
    expect(message).not.toContain('«C6»');
    expect(message).toContain('y 2 más');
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


describe('estudio del libro (iteración 2)', () => {
  const page = (n: number, text: string, label: string | null = null) => ({ page: n, label, text });

  it('withClosedRanges cierra los rangos sin tocar la entrada', () => {
    const outline = {
      parts: [{ number: 1, title: 'Fundamentos', chapters: [{ number: 1, title: 'Uno', pageStart: 10, pageEnd: 10 }, { number: 2, title: 'Dos', pageStart: 30, pageEnd: 30 }] }],
      chapters: [{ number: 3, title: 'Apéndice', pageStart: 50, pageEnd: 50 }],
    };
    const closed = withClosedRanges(outline, 60);
    expect(closed.parts[0].chapters.map((c) => [c.pageStart, c.pageEnd])).toEqual([[10, 29], [30, 49]]);
    expect(closed.chapters[0].pageEnd).toBe(60);
    expect(outline.parts[0].chapters[0].pageEnd).toBe(10);
  });

  it('studyGuideText trae la estructura con páginas impresas, el prefacio y el comienzo de cada capítulo', () => {
    const outline = {
      parts: [{ number: 1, title: 'Fundamentos', chapters: [{ number: 1, title: 'Uno', pageStart: 3, pageEnd: 4 }] }],
      chapters: [{ number: 2, title: 'Dos', pageStart: 5, pageEnd: 5 }],
    };
    const pages = [page(1, 'Copyright'), page(2, 'Prefacio: este libro trata de datos', 'xi'), page(3, 'Capítulo uno empieza', '1'), page(4, 'sigue', '2'), page(5, 'x'.repeat(2000), '3')];
    const text = studyGuideText(outline, pages);
    expect(text).toContain('- Parte 1: Fundamentos\n  - Capítulo 1: Uno (págs. 1–2)\n- Capítulo 2: Dos (p. 3)');
    expect(text).toContain('[p. xi]\nPrefacio: este libro trata de datos');
    expect(text).toContain('## Capítulo 1: Uno\n\n[p. 1]\nCapítulo uno empieza');
    expect(text).not.toContain('sigue');
    expect(text).toContain(`${'x'.repeat(CHAPTER_OPENING_CHARS)} […]`);
    expect(studyGuideText({ parts: [], chapters: [] }, pages)).toBe('');
  });

  it('studyGuideText toma solo las últimas páginas antes del primer capítulo', () => {
    const pages = Array.from({ length: FRONT_MATTER_PAGES + 5 }, (_, i) => page(i + 1, `pág ${i + 1}`));
    const text = studyGuideText({ parts: [], chapters: [{ number: 1, title: 'Uno', pageStart: FRONT_MATTER_PAGES + 5, pageEnd: FRONT_MATTER_PAGES + 5 }] }, pages);
    expect(text).not.toContain('[p. 4]\npág 4');
    expect(text).toContain('[p. 5]\npág 5');
  });

  it('outlineRequestText da las primeras páginas enteras y el comienzo de las demás', () => {
    const pages = [page(1, 'Contents\n1. Intro ..... 1'), page(OUTLINE_FULL_PAGES + 1, `CHAPTER 3\n\nStorage   and retrieval ${'z'.repeat(300)}`, '15'), page(OUTLINE_FULL_PAGES + 2, '  ')];
    const text = outlineRequestText(pages);
    expect(text).toContain('[archivo 1]\nContents\n1. Intro ..... 1');
    const head = text.split('\n').find((l) => l.startsWith(`[archivo ${OUTLINE_FULL_PAGES + 1}`))!;
    expect(head.startsWith(`[archivo ${OUTLINE_FULL_PAGES + 1} · p. 15] CHAPTER 3 Storage and retrieval`)).toBe(true);
    expect(head.length).toBeLessThan(OUTLINE_HEAD_CHARS + 40);
    expect(text).not.toContain(`[archivo ${OUTLINE_FULL_PAGES + 2}`);
  });
});

describe('outlineFromProposal', () => {
  const ch = (number: number, title: string, pageStart: number) => ({ number, title, pageStart });

  it('arma la estructura con los rangos cerrados', () => {
    const { outline, errors } = outlineFromProposal([{ number: 1, title: ' Base ', chapters: [ch(1, 'Uno', 12), ch(2, 'Dos', 30)] }, { number: 2, title: 'Vacía', chapters: [] }], [ch(3, 'Apéndice', 80)], 90);
    expect(errors).toEqual([]);
    expect(outline.parts).toHaveLength(1);
    expect(outline.parts[0].title).toBe('Base');
    expect(outline.parts[0].chapters.map((c) => [c.pageStart, c.pageEnd])).toEqual([[12, 29], [30, 79]]);
    expect(outline.chapters[0]).toEqual({ number: 3, title: 'Apéndice', pageStart: 80, pageEnd: 90 });
  });

  it('rechaza páginas fuera del PDF, números repetidos y propuestas vacías', () => {
    expect(outlineFromProposal([], [ch(1, 'Uno', 0), ch(2, 'Dos', 120)], 100).errors[0]).toContain('fuera del PDF (1–100): 1, 2');
    expect(outlineFromProposal([], [ch(1, 'Uno', 5), ch(1, 'Otro', 9)], 100).errors).toEqual(['Capítulos con el mismo número: 1.']);
    expect(outlineFromProposal([], [], 100).errors).toEqual(['La propuesta no trae ningún capítulo.']);
  });
});

describe('avisos del índice', () => {
  it('reconoce el aviso de «sin índice», también con la redacción anterior', () => {
    expect(isNoOutlineWarning(NO_OUTLINE_WARNING)).toBe(true);
    expect(isNoOutlineWarning('El PDF no trae índice: pega el índice del libro.')).toBe(true);
    expect(isNoOutlineWarning('3 entradas del índice no apuntan a una página y se omitieron.')).toBe(false);
  });

  it('la guía avisa cuando el PDF no trae números impresos', () => {
    const outline = { parts: [], chapters: [{ number: 1, title: 'Uno', pageStart: 2, pageEnd: 2 }] };
    expect(studyGuideText(outline, [{ page: 2, label: null, text: 'x' }])).toContain('las páginas son las del archivo');
    expect(studyGuideText(outline, [{ page: 2, label: '1', text: 'x' }])).not.toContain('las páginas son las del archivo');
  });
});
