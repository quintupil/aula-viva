import { RpcException } from '@nestjs/microservices';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import {
  appendBase,
  artifactTitle,
  assertOutputKind,
  cleanArtifactMarkdown,
  keepsSourceStatus,
  leaseUntil,
  missingOutputs,
  nodePath,
  splitText,
  statusAfterFailure,
} from './processing-rules.js';
import { AGENT_TASKS, taskTemplate, translateTextTemplate } from './task-catalog.js';

const levels: TemplateLevel[] = [
  { kind: 'section', label: 'Sección', plural: 'Secciones', numbered: true },
  { kind: 'chapter', label: 'Capítulo', plural: 'Capítulos', numbered: true, sources: ['transcript'], tasks: ['format_and_summarize'] },
];

describe('processing-rules', () => {
  it('arma la ruta del nodo con las etiquetas de la plantilla', () => {
    expect(
      nodePath(levels, [
        { kind: 'section', number: 3, title: 'Intro' },
        { kind: 'chapter', number: 12, title: 'Docker' },
      ]),
    ).toBe('Sección 3: Intro › Capítulo 12: Docker');
    expect(nodePath(levels, [{ kind: 'clase', number: null, title: 'Libre' }])).toBe('clase: Libre');
  });

  it('un fallo vuelve a la cola mientras queden intentos', () => {
    expect(statusAfterFailure(1, 3)).toBe('queued');
    expect(statusAfterFailure(2, 3)).toBe('queued');
    expect(statusAfterFailure(3, 3)).toBe('failed');
  });

  it('calcula el vencimiento del lease', () => {
    expect(leaseUntil(new Date('2026-12-10T10:00:00Z'), 900).toISOString()).toBe('2026-12-10T10:15:00.000Z');
  });

  it('formatear y sintetizar exige la transcripción formateada y la síntesis', () => {
    const template = taskTemplate('format_and_summarize')!;
    expect(missingOutputs(template, [])).toEqual(['formatted_transcript', 'summary']);
    expect(missingOutputs(template, ['summary'])).toEqual(['formatted_transcript']);
    expect(missingOutputs(template, ['summary', 'formatted_transcript'])).toEqual([]);
    expect(() => assertOutputKind(template, 'summary')).not.toThrow();
    expect(() => assertOutputKind(template, 'note')).toThrow(RpcException);
    expect(() => assertOutputKind(template, 'lab')).toThrow(/los escribe una persona/);
  });

  it('ninguna tarea puede generar una nota, aunque su plantilla la declare', () => {
    const base = taskTemplate('format_and_summarize')!;
    const template = { ...base, outputs: [...base.outputs, { ...base.outputs[0], kind: 'note' as const }] };
    expect(() => assertOutputKind(template, 'note')).toThrow(RpcException);
    expect(() => assertOutputKind(template, 'lab')).toThrow(/los escribe una persona/);
  });

  it('el catálogo no declara notas como salida de ninguna tarea', () => {
    for (const task of AGENT_TASKS) {
      expect(taskTemplate(task)!.outputs.map((o) => o.kind)).not.toContain('note');
    }
  });

  it('el catálogo cubre las tareas que encolan las plantillas del sistema', () => {
    expect([...AGENT_TASKS].sort()).toEqual([
      'digest_text',
      'format_and_summarize',
      'format_text',
      'generate_guiding_questions',
      'generate_quiz',
      'generate_study_guide',
      'propose_book_outline',
      'summarize_book_chapter',
      'summarize_doc_page',
      'synthesize_text',
      'translate_book_chapter',
      'translate_text',
    ]);
    expect(taskTemplate('generate_flashcards')).toBeUndefined();
    // Las tareas que encola un nivel de plantilla dejan el texto de estudio del capítulo.
    for (const task of ['format_and_summarize', 'summarize_book_chapter', 'summarize_doc_page', 'translate_book_chapter'] as const) {
      expect(taskTemplate(task)!.outputs.some((o) => o.kind === 'summary')).toBe(true);
    }
  });

  it('D15: translate_text pide el idioma de destino', () => {
    expect(translateTextTemplate('es').instructions).toContain('Traduces al **español**');
    const en = translateTextTemplate('en');
    expect(en.instructions).toContain('Traduces al **inglés**');
    expect(JSON.stringify(en)).not.toContain('en español');
  });

  it('D15: format_text limpia el texto en su idioma, sin pedir que se escriba en español', () => {
    const format = taskTemplate('format_text')!;
    expect(format.outputs.map((o) => [o.kind, o.required])).toEqual([['formatted_text', true]]);
    expect(format.instructions).toContain('**idioma original**');
    expect(format.instructions).not.toContain('Escribe en **español**');
    expect(() => assertOutputKind(format, 'summary')).toThrow(RpcException);
  });

  it('fase 6, iteración 1: generate_quiz entrega por aula_guardar_preguntas y no toca el recurso', () => {
    const quiz = taskTemplate('generate_quiz')!;
    expect(quiz.outputs).toEqual([]);
    expect(quiz.instructions).toContain('aula_guardar_preguntas');
    expect(keepsSourceStatus('generate_quiz')).toBe(true);
    expect(keepsSourceStatus('translate_book_chapter')).toBe(false);
    expect(keepsSourceStatus('generate_guiding_questions')).toBe(true);
  });

  it('fase 4, iteración 2: preguntas guía, guía de estudio e índice', () => {
    const kinds = (task: Parameters<typeof taskTemplate>[0]) => taskTemplate(task)!.outputs.map((o) => [o.kind, o.required]);
    expect(kinds('translate_book_chapter')).toEqual([['summary', true], ['guiding_questions', true]]);
    expect(kinds('generate_guiding_questions')).toEqual([['guiding_questions', true]]);
    expect(kinds('generate_study_guide')).toEqual([['study_guide', true]]);
    // El índice no es un artefacto: llega por aula_proponer_estructura.
    expect(kinds('propose_book_outline')).toEqual([]);
    expect(() => assertOutputKind(taskTemplate('propose_book_outline')!, 'summary')).toThrow(/no guarda artefactos/);
  });

  it('normaliza el Markdown y rechaza uno vacío', () => {
    expect(cleanArtifactMarkdown('  # Hola\r\n\r\ntexto  ')).toBe('# Hola\n\ntexto\n');
    expect(() => cleanArtifactMarkdown('  \n ')).toThrow(RpcException);
  });

  it('el título sale del parámetro, del primer # o del nodo', () => {
    expect(artifactTitle('Dado', '# Otro', 'Nodo')).toBe('Dado');
    expect(artifactTitle(undefined, 'intro\n# Capítulo 5: Redes\n', 'Nodo')).toBe('Capítulo 5: Redes');
    expect(artifactTitle('  ', 'sin título', 'Nodo')).toBe('Nodo');
  });
});

describe('splitText', () => {
  it('un texto corto es una sola parte', () => {
    expect(splitText('hola', 100)).toEqual(['hola']);
    expect(splitText('', 100)).toEqual(['']);
  });

  it('corta antes de una marca de página y no pierde texto', () => {
    const page = (n: number) => `[p. ${n}]\n${'palabra '.repeat(10).trim()}`;
    const text = [1, 2, 3, 4, 5].map(page).join('\n\n');
    const parts = splitText(text, 160);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(160);
      expect(part.startsWith('[p. ')).toBe(true);
    }
    expect(parts.join('\n\n')).toBe(text);
  });

  it('sin marcas corta en un párrafo; sin saltos, en el límite', () => {
    const paragraphs = Array.from({ length: 6 }, (_, i) => `párrafo ${i} ${'x'.repeat(30)}`).join('\n\n');
    const parts = splitText(paragraphs, 100);
    expect(parts.every((p) => p.length <= 100 && p.startsWith('párrafo'))).toBe(true);
    expect(splitText('a'.repeat(250), 100).map((p) => p.length)).toEqual([100, 100, 50]);
  });

  describe('appendBase', () => {
    const v = (version: number, reviewStatus: string, contentMd = `v${version}`) => ({ version, reviewStatus, contentMd });

    it('parte de la versión del trabajo aprobada en la web', () => {
      expect(appendBase(v(3, 'approved'), v(3, 'approved'))).toBe('v3');
    });

    it('parte de la edición hecha en la página del capítulo (versión posterior, sin trabajo)', () => {
      expect(appendBase(v(4, 'approved', 'editado'), v(3, 'approved'))).toBe('editado');
    });

    it('no revive un borrador descartado ni usa la versión anterior al trabajo', () => {
      expect(appendBase(v(2, 'approved'), v(3, 'discarded'))).toBeNull();
      expect(appendBase(v(3, 'discarded'), v(3, 'discarded'))).toBeNull();
    });

    it('sin parte guardada antes por el trabajo, o sin versión vigente, no hay base', () => {
      expect(appendBase(v(2, 'approved'), null)).toBeNull();
      expect(appendBase(null, v(3, 'approved'))).toBeNull();
    });
  });
});
