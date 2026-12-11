import { describe, expect, it } from 'vitest';
import { partStep } from './format.js';

describe('partStep', () => {
  it('guarda parte por parte en las tareas que traducen o formatean', () => {
    expect(partStep('translate_book_chapter', 2, 5)).toContain('agregar: true');
    expect(partStep('translate_book_chapter', 5, 5)).toContain('última parte');
  });

  it('en generate_quiz pide leer todo y entregar con aula_guardar_preguntas', () => {
    expect(partStep('generate_quiz', 2, 5)).toBe('No entregues nada todavía: pide la parte 3.');
    const last = partStep('generate_quiz', 5, 5);
    expect(last).toContain('aula_guardar_preguntas');
    expect(last).not.toContain('agregar');
  });

  it('en propose_book_outline entrega con aula_proponer_estructura', () => {
    expect(partStep('propose_book_outline', 3, 3)).toContain('aula_proponer_estructura');
  });
});
