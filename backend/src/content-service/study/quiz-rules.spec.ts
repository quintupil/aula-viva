import { describe, expect, it } from 'vitest';
import {
  answerErrors,
  deadlineFor,
  isCorrectAnswer,
  mastery,
  masteryLevel,
  recipeOf,
  recipeStats,
  isPastDeadline,
  pickByStrategy,
  pickQuestions,
  pickWarnings,
  questionLevel,
  strategyWarnings,
  type QuestionHistory,
  revealsResult,
  quizConfig,
  quizDuration,
  quizScore,
  quizSettings,
  shuffle,
  timeSpent,
} from './quiz-rules.js';

/** Generador determinista para los sorteos. */
const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

describe('quizConfig', () => {
  it('aplica los valores por omisión', () => {
    expect(quizConfig({})).toEqual({
      questionCount: 10,
      timeLimitSeconds: null,
      scopeNodeIds: [],
      selectionStrategy: 'random',
      settings: { feedbackMode: 'immediate', shuffleOptions: true, avoidRecent: 2 },
    });
  });

  it('parte de una configuración base y quita capítulos repetidos', () => {
    const base = quizConfig({ questionCount: 20, timeLimitSeconds: 900 });
    const config = quizConfig({ scopeNodeIds: ['a', 'a', 'b'], shuffleOptions: false }, base);
    expect(config).toMatchObject({ questionCount: 20, timeLimitSeconds: 900, scopeNodeIds: ['a', 'b'], settings: { feedbackMode: 'immediate', shuffleOptions: false, avoidRecent: 2 } });
  });

  it('null quita el límite de tiempo de la base', () => {
    expect(quizConfig({ timeLimitSeconds: null }, quizConfig({ timeLimitSeconds: 600 })).timeLimitSeconds).toBeNull();
  });

  it('completa settings incompletos', () => {
    expect(quizSettings({ avoidRecent: 0 })).toEqual({ feedbackMode: 'immediate', shuffleOptions: true, avoidRecent: 0 });
    expect(quizSettings(null)).toEqual({ feedbackMode: 'immediate', shuffleOptions: true, avoidRecent: 2 });
    expect(quizSettings({ feedbackMode: 'otro' as never }).feedbackMode).toBe('immediate');
  });

  it('una prueba repetida conserva el feedback al final salvo que se cambie', () => {
    const base = quizConfig({ feedbackMode: 'end', timeLimitSeconds: 600 });
    expect(quizConfig({}, base).settings.feedbackMode).toBe('end');
    expect(quizConfig({ feedbackMode: 'immediate', timeLimitSeconds: null }, base)).toMatchObject({
      timeLimitSeconds: null,
      settings: { feedbackMode: 'immediate' },
    });
  });
});

describe('sorteo', () => {
  it('shuffle no pierde ni repite elementos', () => {
    const out = shuffle([1, 2, 3, 4, 5], seeded());
    expect([...out].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('prefiere las preguntas que no salieron hace poco', () => {
    const picked = pickQuestions(['a', 'b', 'c', 'd'], new Set(['a', 'b']), 2, seeded());
    expect(new Set(picked)).toEqual(new Set(['c', 'd']));
  });

  it('completa con las recientes si no alcanzan, y avisa', () => {
    const recent = new Set(['a', 'b']);
    const picked = pickQuestions(['a', 'b', 'c'], recent, 3, seeded());
    expect(picked).toHaveLength(3);
    expect(picked[0]).toBe('c');
    expect(pickWarnings(3, picked, recent)).toEqual([expect.stringContaining('2 pregunta(s) ya salieron')]);
  });

  it('avisa si el banco no alcanza para la cantidad pedida', () => {
    const picked = pickQuestions(['a'], new Set(), 10, seeded());
    expect(picked).toEqual(['a']);
    expect(pickWarnings(10, picked, new Set())[0]).toContain('pediste 10');
  });
});

describe('respuestas', () => {
  const options = ['o1', 'o2', 'o3'];

  it('valida la forma de la respuesta', () => {
    expect(answerErrors('single_choice', [], options)).toContain('al menos una');
    expect(answerErrors('single_choice', ['o1', 'o2'], options)).toContain('una sola');
    expect(answerErrors('true_false', ['o1', 'o1'], options)).toContain('repetidas');
    expect(answerErrors('multiple_choice', ['o1', 'x'], options)).toContain('no es de esta pregunta');
    expect(answerErrors('multiple_choice', ['o1', 'o3'], options)).toBeNull();
  });

  it('corrige sin puntaje parcial', () => {
    expect(isCorrectAnswer(['o1'], ['o1'])).toBe(true);
    expect(isCorrectAnswer(['o3', 'o1'], ['o1', 'o3'])).toBe(true);
    expect(isCorrectAnswer(['o1'], ['o1', 'o3'])).toBe(false);
    expect(isCorrectAnswer(['o1', 'o2'], ['o1'])).toBe(false);
  });
});

describe('plazo y nota', () => {
  const start = new Date('2026-12-11T10:00:00Z');

  it('fija el plazo con el límite de tiempo', () => {
    expect(deadlineFor(start, 900)?.toISOString()).toBe('2026-12-11T10:15:00.000Z');
    expect(deadlineFor(start, null)).toBeNull();
  });

  it('da un margen de red antes de rechazar', () => {
    const deadline = deadlineFor(start, 60)!;
    expect(isPastDeadline(deadline, new Date('2026-12-11T10:01:02Z'))).toBe(false);
    expect(isPastDeadline(deadline, new Date('2026-12-11T10:01:04Z'))).toBe(true);
    expect(isPastDeadline(null, new Date('2030-01-01T00:00:00Z'))).toBe(false);
  });

  it('acota el tiempo dedicado', () => {
    expect(timeSpent(start, new Date('2026-12-11T10:00:30Z'))).toBe(30_000);
    expect(timeSpent(start, new Date('2026-12-11T15:00:00Z'))).toBe(60 * 60 * 1000);
    expect(timeSpent(start, new Date('2026-12-11T09:00:00Z'))).toBe(0);
  });

  it('muestra el resultado según el modo de feedback', () => {
    expect(revealsResult('immediate', false, true)).toBe(true);
    expect(revealsResult('immediate', false, false)).toBe(false);
    expect(revealsResult('end', false, true)).toBe(false);
    expect(revealsResult('end', true, false)).toBe(true);
  });

  it('mide la duración de la prueba', () => {
    expect(quizDuration(start, new Date('2026-12-11T10:12:31.400Z'))).toBe(751);
    expect(quizDuration(start, null)).toBeNull();
  });

  it('calcula la nota con las sin responder como incorrectas', () => {
    expect(quizScore(7, 10)).toBe(0.7);
    expect(quizScore(2, 3)).toBe(0.667);
    expect(quizScore(0, 0)).toBe(0);
  });
});

describe('mastery', () => {
  const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));
  const answers = (pattern: string) => pattern.split('').map((c, i) => ({ correct: c === '1', at: at(i) }));

  it('sin respuestas, el tema está sin practicar', () => {
    expect(mastery([])).toEqual({ answered: 0, correct: 0, rate: null, recentRate: null, level: 'unpracticed', lastAt: null });
  });

  it('el nivel sale del acierto de las últimas respuestas', () => {
    // 10 incorrectas antiguas y 10 correctas recientes: el total es 50 %, pero ahora lo dominas.
    const stat = mastery(answers('00000000001111111111'));
    expect(stat).toMatchObject({ answered: 20, correct: 10, rate: 0.5, recentRate: 1, level: 'mastered', lastAt: at(19).toISOString() });
  });

  it('ordena por fecha antes de tomar las recientes', () => {
    const list = answers('1111111111' + '0000000000').reverse();
    expect(mastery(list).recentRate).toBe(0);
  });

  it('distingue débil, en progreso y dominado', () => {
    expect(masteryLevel(0.5, 10)).toBe('weak');
    expect(masteryLevel(0.7, 10)).toBe('improving');
    expect(masteryLevel(0.9, 10)).toBe('mastered');
    // Pocas respuestas no alcanzan para darlo por dominado.
    expect(masteryLevel(1, 2)).toBe('improving');
  });
});

describe('recipeStats', () => {
  it('agrupa por receta en orden cronológico y omite las pruebas rápidas', () => {
    const d = (n: number) => new Date(Date.UTC(2026, 0, n));
    const stats = recipeStats([
      { id: 's2', recipeId: 'r1', startedAt: d(2), score: 0.9 },
      { id: 's1', recipeId: 'r1', startedAt: d(1), score: 0.5 },
      { id: 's3', recipeId: null, startedAt: d(3), score: 1 },
    ]);
    expect(stats).toEqual([
      {
        blueprintId: 'r1',
        attempts: 2,
        bestScore: 0.9,
        lastScore: 0.9,
        scores: [
          { sessionId: 's1', startedAt: d(1).toISOString(), score: 0.5 },
          { sessionId: 's2', startedAt: d(2).toISOString(), score: 0.9 },
        ],
      },
    ]);
  });

  it('una repetición cuenta para la receta de la original', () => {
    expect(recipeOf(null, { originBlueprintId: 'r1' })).toBe('r1');
    expect(recipeOf('r2', { originBlueprintId: 'r1' })).toBe('r2');
    expect(recipeOf(null, undefined)).toBeNull();
  });
});

describe('sorteo según el dominio', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day));
  const wrong = (day: number) => ({ correct: false, at: at(day) });
  const right = (day: number) => ({ correct: true, at: at(day) });
  const h = (answers: QuestionHistory['answers'], conceptLevels: QuestionHistory['conceptLevels'] = []): QuestionHistory => ({ answers, conceptLevels });

  it('questionLevel toma el peor nivel conocido entre la pregunta y sus conceptos', () => {
    expect(questionLevel(undefined)).toBe('unpracticed');
    expect(questionLevel(h([]))).toBe('unpracticed');
    expect(questionLevel(h([wrong(1)]))).toBe('weak');
    // Nueva, pero de un concepto débil: es débil.
    expect(questionLevel(h([], ['weak', 'mastered']))).toBe('weak');
    // Bien respondida una vez y con su concepto dominado: en progreso (pocas respuestas propias).
    expect(questionLevel(h([right(1)], ['mastered']))).toBe('improving');
    expect(questionLevel(h([right(1), right(2), right(3)], ['mastered']))).toBe('mastered');
  });

  it('weak_first pone primero las débiles, después las sin practicar y al final las dominadas', () => {
    const history = new Map<string, QuestionHistory>([
      ['dominada', h([right(1), right(2), right(3)])],
      ['fallada', h([wrong(1)])],
      ['concepto-debil', h([], ['weak'])],
      ['nueva', h([])],
      ['en-progreso', h([right(1)])],
    ]);
    const picked = pickByStrategy('weak_first', [...history.keys()], new Set(), 5, history, seeded());
    expect(new Set(picked.slice(0, 2))).toEqual(new Set(['fallada', 'concepto-debil']));
    expect(picked.slice(2)).toEqual(['nueva', 'en-progreso', 'dominada']);
  });

  it('weak_first deja al final de cada nivel las preguntas recientes', () => {
    const history = new Map<string, QuestionHistory>([
      ['a', h([wrong(1)])],
      ['b', h([wrong(1)])],
      ['c', h([])],
    ]);
    expect(pickByStrategy('weak_first', ['a', 'b', 'c'], new Set(['a']), 3, history, seeded())).toEqual(['b', 'a', 'c']);
  });

  it('unseen_first pone primero las nunca vistas y después la respondida hace más tiempo', () => {
    const history = new Map<string, QuestionHistory>([
      ['vista-ayer', h([wrong(10)])],
      ['nueva-1', h([])],
      ['vista-hace-tiempo', h([right(1), wrong(2)])],
      ['nueva-2', h([])],
    ]);
    const picked = pickByStrategy('unseen_first', [...history.keys()], new Set(), 4, history, seeded());
    expect(new Set(picked.slice(0, 2))).toEqual(new Set(['nueva-1', 'nueva-2']));
    expect(picked.slice(2)).toEqual(['vista-hace-tiempo', 'vista-ayer']);
    expect(strategyWarnings('unseen_first', 4, picked, new Set(), history)).toEqual([expect.stringContaining('2 pregunta(s) ya te habían tocado')]);
  });

  it('random sigue igual que antes', () => {
    const picked = pickByStrategy('random', ['a', 'b', 'c', 'd'], new Set(['a', 'b']), 2, new Map(), seeded());
    expect(new Set(picked)).toEqual(new Set(['c', 'd']));
  });

  it('weak_first sin respuestas avisa que fue al azar, y no avisa por repetir recientes', () => {
    const empty = new Map<string, QuestionHistory>([['a', h([])], ['b', h([])]]);
    expect(strategyWarnings('weak_first', 2, ['a', 'b'], new Set(['a']), empty)).toEqual([expect.stringContaining('al azar')]);
    const known = new Map<string, QuestionHistory>([['a', h([wrong(1)])]]);
    expect(strategyWarnings('weak_first', 1, ['a'], new Set(['a']), known)).toEqual([]);
  });
});
