import { describe, expect, it } from 'vitest';
import { type Bases, suggestBase } from './text.service.js';

const base = (id: string, characters: number) => ({ id, version: 1, contentMd: 'x'.repeat(characters) });
const bases = (b: Partial<Bases>): Bases => ({ text: null, formatted: null, original: null, ...b });

describe('suggestBase (D15)', () => {
  it('prefiere el texto formateado para traducir, sintetizar y resumir', () => {
    const all = bases({ text: base('t', 100), formatted: base('f', 90), original: base('o', 110) });
    for (const kind of ['translation', 'synthesis', 'digest'] as const) expect(suggestBase(kind, all)).toBe('formatted');
    expect(suggestBase('digest', bases({ formatted: base('f', 90) }))).toBe('formatted');
  });

  it('nunca formatea desde el formateado: usa el original o, si no hay, el texto del capítulo', () => {
    expect(suggestBase('formatted_text', bases({ text: base('t', 100), formatted: base('f', 90), original: base('o', 110) }))).toBe('original');
    expect(suggestBase('formatted_text', bases({ text: base('t', 100), formatted: base('f', 90) }))).toBe('text');
    expect(suggestBase('formatted_text', bases({ formatted: base('f', 90) }))).toBeNull();
  });

  it('sin formateado, sintetiza desde el original si el texto del capítulo ya es una síntesis', () => {
    const short = bases({ text: base('t', 40), original: base('o', 100) });
    expect(suggestBase('synthesis', short)).toBe('original');
    expect(suggestBase('translation', short)).toBe('text');
    expect(suggestBase('digest', bases({}))).toBeNull();
  });
});
