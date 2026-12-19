import { describe, expect, it } from 'vitest';
import {
  alignByShape,
  carryTranslation,
  composeTranslation,
  looksSpanish,
  markBlocks,
  parseSegments,
  ranges,
  realign,
  type Row,
  rowsFit,
  rowTexts,
  splitBlocks,
  translationTarget,
} from './translation-rules.js';

const TEXT = `# Title

[p. 12]

First paragraph.

![Figura](/api/attachments/1/download?inline=1)

\`\`\`js
a()

b()
\`\`\`

- one

  still one
- two`;

describe('splitBlocks', () => {
  it('separa por líneas en blanco, sin cortar el código ni los puntos de una lista', () => {
    const blocks = splitBlocks(TEXT);
    expect(blocks).toHaveLength(6);
    expect(blocks[4]).toBe('```js\na()\n\nb()\n```');
    expect(blocks[5]).toBe('- one\n\n  still one\n- two');
    expect(blocks.join('\n\n')).toBe(TEXT);
  });
});

describe('entrega del agente', () => {
  const blocks = splitBlocks(TEXT);

  it('marca solo lo que hay que traducir', () => {
    const marked = markBlocks(blocks);
    expect([...marked.matchAll(/\[¶(\d+)\]/g)].map((m) => m[1])).toEqual(['1', '3', '6']);
  });

  it('arma la traducción con lo entregado, en cualquier orden, y copia el resto', () => {
    const { segments, errors } = parseSegments('[¶3]\nPrimer párrafo.\n\nEn dos.\n\n[¶1] # Título\n\n[¶6]\n- uno\n- dos', blocks);
    expect(errors).toEqual([]);
    const { contentMd, rows, missing } = composeTranslation(blocks, segments);
    expect(missing).toEqual([]);
    expect(rows).toEqual([[1, 1], [1, 1], [1, 2], [1, 1], [1, 1], [1, 1]]);
    expect(contentMd).toContain('# Título\n\n[p. 12]\n\nPrimer párrafo.\n\nEn dos.\n\n![Figura]');
    expect(rowsFit(rows, blocks, splitBlocks(contentMd))).toBe(true);
  });

  it('dice qué falta', () => {
    const { segments } = parseSegments('[¶1]\n# Título', blocks);
    expect(composeTranslation(blocks, segments).missing).toEqual([3, 6]);
    expect(ranges([1, 2, 3, 7, 9, 10])).toBe('1–3, 7, 9–10');
  });

  it('rechaza marcas desconocidas, repetidas o vacías, texto suelto e imágenes perdidas', () => {
    expect(parseSegments('sin marcas', blocks).errors).toHaveLength(1);
    expect(parseSegments('Aquí va:\n[¶1]\na\n[¶1]\nb\n[¶3]\n\n[¶99]\nx', blocks).errors).toHaveLength(4);
    const inline = ['Mira ![x](/api/attachments/9/download?inline=1) esto.'];
    expect(parseSegments('[¶1]\nMira esto.', inline).errors[0]).toContain('perdió la imagen');
  });

  it('avisa de un párrafo que quedó mucho más corto', () => {
    expect(parseSegments('[¶1]\nCorto.', ['x'.repeat(400)]).short).toEqual([1]);
  });
});

describe('realign', () => {
  const rows: Row[] = [[1, 1], [1, 2], [1, 1]];

  it('conserva las filas al editar, partir o borrar un párrafo', () => {
    expect(realign(rows, 1, ['a', 'b1', 'b2', 'c'], ['a', 'b1', 'B', 'c'])).toMatchObject({ rows, changed: [false, true, false] });
    expect(realign(rows, 0, ['A', 'B', 'C'], ['A', 'B1', 'B2', 'C']).rows).toEqual([[1, 1], [2, 2], [1, 1]]);
    expect(realign(rows, 0, ['A', 'B', 'C'], ['A', 'C']).rows).toEqual([[1, 1], [0, 2], [1, 1]]);
  });

  it('un párrafo agregado se suma a una fila vecina, sin perder ninguno', () => {
    for (const after of [['N', 'A', 'B', 'C'], ['A', 'N', 'B', 'C'], ['A', 'B', 'C', 'N']]) {
      const next = realign(rows, 0, ['A', 'B', 'C'], after);
      expect(next.rows.reduce((s, r) => s + r[0], 0)).toBe(4);
      expect(next.kept).toBe(1);
    }
  });

  it('una edición de la traducción actualiza su content_json', () => {
    const json = { base: { from: 'text', artifactId: 'x' }, rows };
    expect(carryTranslation(json, 'a\n\nb1\n\nb2\n\nc', 'a\n\nb\n\nc')).toEqual({ ...json, rows: [[1, 1], [1, 1], [1, 1]] });
    expect(carryTranslation(null, 'a', 'b')).toBeNull();
  });
});

describe('alignByShape', () => {
  it('calza por largo, tipo y páginas aunque un lado parta un párrafo', () => {
    const base = ['# Data', `The first idea ${'is long '.repeat(20)}and goes [p. 8] on ${'for a while '.repeat(12)}.`, 'Short.', '![Figura](/x/1)', 'The last one is a bit longer than short.'];
    const translation = ['# Datos', `La primera idea ${'es larga '.repeat(20)}y`, '*[p. 8]*', `sigue ${'por un buen rato '.repeat(10)}.`, 'Corto.', '![Figura 1](/x/1)', 'El último es un poco más largo que el corto.'];
    const rows = alignByShape(base, translation);
    expect(rows).toEqual([[1, 1], [1, 3], [1, 1], [1, 1], [1, 1]]);
    expect(rowTexts(rows, base, translation)[2]).toEqual({ base: 'Short.', translation: 'Corto.' });
  });

  it('acepta un lado vacío', () => {
    expect(alignByShape(['a'], [])).toEqual([[1, 0]]);
  });
});

describe('translationTarget', () => {
  it('lo que está en español va al inglés y lo demás, al español', () => {
    expect(translationTarget(markBlocks(['# Capítulo 1: Microservices', 'Los microservicios son servicios que colaboran por red.']))).toBe('en');
    expect(translationTarget(markBlocks(['# Capítulo 1: Microservices', 'Microservices are small services that work together.']))).toBe('es');
  });
});

describe('looksSpanish', () => {
  it('distingue español de inglés', () => {
    expect(looksSpanish('Los datos que se guardan en la base con una clave para cada registro.')).toBe(true);
    expect(looksSpanish('The data that is stored in the database with a key for each record.')).toBe(false);
  });
});
