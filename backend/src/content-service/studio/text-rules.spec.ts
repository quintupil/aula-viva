import { describe, expect, it } from 'vitest';
import { canMoveJob, canMoveSource } from './state-rules.js';
import { cleanTranscript, nodeSlug, noteTitle, parseTemario, slugify, transcriptFormat } from './text-rules.js';

describe('slugify / nodeSlug', () => {
  it('quita tildes y signos, y antepone el número con dos dígitos', () => {
    expect(slugify('Introducción a JS: ¿qué es?')).toBe('introduccion-a-js-que-es');
    expect(slugify('¡¡!!')).toBe('sin-titulo');
    expect(nodeSlug(8, 'JavaScript y su historia')).toBe('08-javascript-y-su-historia');
    expect(nodeSlug(null, 'Recursos')).toBe('recursos');
  });
});

describe('cleanTranscript', () => {
  it('limpia un .vtt: cabecera, NOTE, tiempos, etiquetas y líneas repetidas', () => {
    const vtt = [
      'WEBVTT',
      'Kind: captions',
      '',
      'NOTE esto no va',
      'tampoco esto',
      '',
      '1',
      '00:00:01.000 --> 00:00:03.000',
      '<v Ana>Hola a todos.',
      '',
      '00:00:03.000 --> 00:00:05.000 align:start',
      '<c>Hola a todos.</c>',
      '',
      '00:00:05.000 --> 00:00:07.000',
      'Hoy veremos JavaScript.',
    ].join('\r\n');
    expect(cleanTranscript(vtt, 'clase.vtt')).toBe('Hola a todos. Hoy veremos JavaScript.');
  });

  it('limpia un .srt y arma párrafos de cuatro frases', () => {
    const srt = Array.from({ length: 5 }, (_, i) => `${i + 1}\n00:00:0${i},000 --> 00:00:0${i + 1},000\nFrase ${i + 1}.\n`).join('\n');
    expect(transcriptFormat(undefined, srt)).toBe('srt');
    expect(cleanTranscript(srt)).toBe('Frase 1. Frase 2. Frase 3. Frase 4.\n\nFrase 5.');
  });

  it('deja un texto plano igual, salvo espacios y finales de línea', () => {
    expect(cleanTranscript('﻿  Hola\r\nmundo  \n', 'nota.txt')).toBe('Hola\nmundo');
  });
});

describe('parseTemario', () => {
  it('lee el temario copiado de Udemy e ignora duraciones y botones', () => {
    const text = `
Sección 2: Introducción a JavaScript
0/3 | 23 min
8. JavaScript y su historia
Vista previa
05:12
9. ¿Qué es ECMAScript? 7min
Section 3: Variables 0/2 | 10min
10. let y const
02:30
11. [Opcional] var
`;
    const temario = parseTemario(text);
    expect(temario.sections).toEqual([
      {
        number: 2,
        title: 'Introducción a JavaScript',
        chapters: [
          { number: 8, title: 'JavaScript y su historia' },
          { number: 9, title: '¿Qué es ECMAScript?' },
        ],
      },
      {
        number: 3,
        title: 'Variables',
        chapters: [
          { number: 10, title: 'let y const' },
          { number: 11, title: '[Opcional] var' },
        ],
      },
    ]);
    expect(temario.orphanChapters).toEqual([]);
    expect(temario.ignoredLines).toBe(4);
  });

  it('acepta un temario en Markdown, con las secciones como encabezados', () => {
    const text = '# Temario: AWS\n\n## Sección 1: Inicio (12 min)\n\n1. Bienvenida (2 min)\n\n### Sección 2: IAM\n\n- 2. Usuarios\n- Cuestionario 1: IAM';
    const temario = parseTemario(text);
    expect(temario.sections).toEqual([
      { number: 1, title: 'Inicio (12 min)', chapters: [{ number: 1, title: 'Bienvenida (2 min)' }] },
      { number: 2, title: 'IAM', chapters: [{ number: 2, title: 'Usuarios' }] },
    ]);
    expect(temario.orphanChapters).toEqual([]);
  });

  it('separa los capítulos que aparecen antes de la primera sección', () => {
    expect(parseTemario('1. Bienvenida\nSección 1: Inicio').orphanChapters).toEqual([{ number: 1, title: 'Bienvenida' }]);
  });
});

describe('state-rules', () => {
  it('permite y rechaza transiciones según las máquinas de estado', () => {
    expect(canMoveSource('failed', 'pending')).toBe(true);
    expect(canMoveSource('approved', 'discarded')).toBe(false);
    expect(canMoveJob('failed', 'queued')).toBe(true);
    expect(canMoveJob('completed', 'queued')).toBe(false);
  });
});

describe('noteTitle', () => {
  it('toma el primer encabezado # y quita los # de cierre', () => {
    expect(noteTitle('Intro\n\n# Comandos útiles #\n\n## Otro')).toBe('Comandos útiles');
  });

  it('ignora los encabezados ## y devuelve null si no hay #', () => {
    expect(noteTitle('## Solo subtítulo\ntexto')).toBeNull();
    expect(noteTitle('')).toBeNull();
  });
});
