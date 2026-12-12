import { describe, expect, it } from 'vitest';
import type { QuestionInput } from '../../contracts/study.contracts.js';
import { cleanQuestion, cleanRefs, normalizeStem, questionCount, questionEditErrors, stemChecksum, validateQuestionBatch } from './question-rules.js';

const option = (text: string, isCorrect = false) => ({ text, isCorrect, feedback: `Porque ${text}` });
const question = (over: Partial<QuestionInput> = {}): QuestionInput => ({
  type: 'single_choice',
  stem: '¿Qué garantiza la linearizabilidad?',
  difficulty: 2,
  concepts: ['Linearizabilidad'],
  explanation: 'Se comporta como si hubiera una sola copia.',
  sourceRefs: [{ pages: '324–326' }],
  options: [option('Una sola copia', true), option('Consistencia eventual'), option('Nada')],
  ...over,
});
const concepts = [{ name: 'Linearizabilidad' }];
const none = new Set<string>();

describe('normalizeStem y stemChecksum', () => {
  it('ignora mayúsculas, tildes, puntuación y espacios', () => {
    expect(normalizeStem('¿Qué es  la Linearizabilidad?')).toBe('que es la linearizabilidad');
    expect(stemChecksum('¿Qué es la linearizabilidad?')).toBe(stemChecksum('que es la LINEARIZABILIDAD'));
    expect(stemChecksum('¿Qué es 2PC?')).not.toBe(stemChecksum('¿Qué es 3PC?'));
  });
});

describe('questionCount', () => {
  it('usa 10 por omisión y acota entre 1 y 30', () => {
    expect(questionCount(undefined)).toBe(10);
    expect(questionCount(0)).toBe(1);
    expect(questionCount(99)).toBe(30);
    expect(questionCount(7.8)).toBe(7);
  });
});

describe('cleanRefs', () => {
  it('quita las vacías y acota a 5', () => {
    expect(cleanRefs([{ pages: ' 12 ' }, { pages: '' }, {}])).toEqual([{ pages: '12' }]);
    expect(cleanRefs(Array.from({ length: 8 }, (_, i) => ({ pages: String(i) })))).toHaveLength(5);
  });
});

describe('validateQuestionBatch', () => {
  it('acepta una entrega correcta', () => {
    expect(validateQuestionBatch(concepts, [question()], none)).toEqual([]);
  });

  it('acepta conceptos que ya existen en el capítulo, sin importar mayúsculas', () => {
    expect(validateQuestionBatch([], [question({ concepts: ['linearizabilidad'] })], new Set(['linearizabilidad']))).toEqual([]);
  });

  it('rechaza conceptos desconocidos', () => {
    const errors = validateQuestionBatch([], [question()], none);
    expect(errors.join(' ')).toContain('«Linearizabilidad»');
  });

  it('exige una sola correcta en single_choice', () => {
    const errors = validateQuestionBatch(concepts, [question({ options: [option('a', true), option('b', true), option('c')] })], none);
    expect(errors[0]).toContain('exactamente una correcta');
  });

  it('exige al menos una correcta y una incorrecta en multiple_choice', () => {
    const all = [option('a', true), option('b', true), option('c', true)];
    expect(validateQuestionBatch(concepts, [question({ type: 'multiple_choice', options: all })], none)).toHaveLength(1);
    const ok = [option('a', true), option('b', true), option('c')];
    expect(validateQuestionBatch(concepts, [question({ type: 'multiple_choice', options: ok })], none)).toEqual([]);
  });

  it('exige dos alternativas en true_false', () => {
    const ok = [option('Verdadero', true), option('Falso')];
    expect(validateQuestionBatch(concepts, [question({ type: 'true_false', options: ok })], none)).toEqual([]);
    expect(validateQuestionBatch(concepts, [question({ type: 'true_false' })], none)).toHaveLength(1);
  });

  it('no acepta preguntas abiertas todavía', () => {
    expect(validateQuestionBatch(concepts, [question({ type: 'open', options: [] })], none)[0]).toContain('no se acepta');
  });

  it('pide feedback en cada alternativa, explicación y páginas', () => {
    const errors = validateQuestionBatch(
      concepts,
      [question({ explanation: ' ', sourceRefs: [], options: [option('a', true), { text: 'b', isCorrect: false, feedback: '' }, option('c')] })],
      none,
    );
    expect(errors).toHaveLength(3);
  });

  it('rechaza alternativas y conceptos repetidos', () => {
    const errors = validateQuestionBatch(
      [{ name: 'X' }, { name: 'x' }],
      [question({ concepts: ['X'], options: [option('Uno', true), option('uno.'), option('dos')] })],
      none,
    );
    expect(errors.some((e) => e.includes('repetido'))).toBe(true);
    expect(errors.some((e) => e.includes('repite otra alternativa'))).toBe(true);
  });
});

describe('cleanQuestion', () => {
  it('limpia textos, deduplica conceptos y numera las alternativas', () => {
    const q = cleanQuestion(question({ stem: '  ¿Qué?\r\n ', concepts: ['A', 'a', ' '] }));
    expect(q.stem).toBe('¿Qué?');
    expect(q.concepts).toEqual(['a']);
    expect(q.options.map((o) => o.position)).toEqual([0, 1, 2]);
    expect(q.checksum).toBe(stemChecksum('¿Qué?'));
  });
});

describe('questionEditErrors', () => {
  const current = { type: 'single_choice' as const, concepts: ['Linearizabilidad'], optionIds: ['a', 'b', 'c'] };
  const edited = (over: Record<string, unknown> = {}) => {
    const q = question();
    return { stem: q.stem, difficulty: q.difficulty, explanation: q.explanation, sourceRefs: q.sourceRefs, options: q.options.map((o, i) => ({ ...o, id: 'abc'[i] })), ...over };
  };

  it('acepta una edición válida con las mismas alternativas', () => {
    expect(questionEditErrors(current, edited())).toEqual([]);
  });

  it('no deja agregar, quitar ni cambiar alternativas', () => {
    const [a, b] = edited().options;
    expect(questionEditErrors(current, edited({ options: [a, b] }))[0]).toContain('no agregar ni quitar');
    expect(questionEditErrors(current, edited({ options: [a, b, { ...b, id: 'z' }] }))[0]).toContain('no agregar ni quitar');
  });

  it('aplica las reglas del tipo, sin el prefijo «Pregunta 1»', () => {
    const options = edited().options.map((o) => ({ ...o, isCorrect: true }));
    expect(questionEditErrors(current, edited({ options }))).toEqual([expect.stringMatching(/^single_choice lleva .*una correcta/)]);
    const blank = edited().options.map((o, i) => (i === 1 ? { ...o, feedback: ' ' } : o));
    expect(questionEditErrors(current, edited({ options: blank }))).toEqual(['Alternativa 2: falta el feedback (por qué es correcta o incorrecta).']);
    expect(questionEditErrors(current, edited({ stem: '' }))).toEqual(['falta el enunciado.']);
  });
});
