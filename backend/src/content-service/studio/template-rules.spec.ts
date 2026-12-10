import { describe, expect, it } from 'vitest';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import {
  cleanFields,
  nextMaterialCode,
  parentError,
  roadmapFieldValues,
  type TemplateShape,
  templateChangeErrors,
  templateErrors,
  textSourceKind,
} from './template-rules.js';

const levels: TemplateLevel[] = [
  { kind: 'section', label: 'Sección', plural: 'Secciones', numbered: true },
  { kind: 'chapter', label: 'Capítulo', plural: 'Capítulos', numbered: true, sources: ['transcript'], tasks: ['format_and_summarize'] },
];
const udemy: TemplateShape = {
  codePrefix: 'UD',
  outlineImport: 'udemy',
  levels,
  fields: [{ key: 'courseUrl', label: 'URL del curso', type: 'url' }],
};

describe('templateErrors', () => {
  it('acepta la plantilla de Udemy', () => {
    expect(templateErrors(udemy)).toEqual([]);
  });

  it('rechaza niveles y campos repetidos, claves reservadas y un temario sin dos niveles', () => {
    const errors = templateErrors({
      codePrefix: 'X',
      outlineImport: 'udemy',
      levels: [levels[0], levels[0]],
      fields: [
        { key: 'a', label: 'A', type: 'text' },
        { key: 'a', label: 'A2', type: 'text' },
        { key: 'roadmap', label: 'R', type: 'text' },
      ],
    });
    expect(errors.join(' ')).toMatch(/nivel repetidos: section/);
    expect(errors.join(' ')).toMatch(/campo repetidas: a/);
    expect(errors.join(' ')).toMatch(/reservadas: roadmap/);
    expect(templateErrors({ ...udemy, levels: [levels[1]] }).join(' ')).toMatch(/dos niveles numerados/);
  });
});

describe('templateChangeErrors', () => {
  const extra: TemplateLevel = { kind: 'exercise', label: 'Ejercicio', plural: 'Ejercicios', numbered: false };

  it('sin materiales, todo cambio vale', () => {
    expect(templateChangeErrors(udemy, { ...udemy, levels: [extra], codePrefix: 'ZZ' }, false)).toEqual([]);
  });

  it('con materiales, solo se agregan niveles al final y se cambian etiquetas', () => {
    const relabeled = [{ ...levels[0], label: 'Módulo' }, { ...levels[1], label: 'Clase' }, extra];
    expect(templateChangeErrors(udemy, { ...udemy, levels: relabeled }, true)).toEqual([]);
    expect(templateChangeErrors(udemy, { ...udemy, levels: [levels[1], levels[0]] }, true)).toHaveLength(1);
    expect(templateChangeErrors(udemy, { ...udemy, levels: [levels[0]] }, true)).toHaveLength(1);
    expect(templateChangeErrors(udemy, { ...udemy, codePrefix: 'UX' }, true)).toHaveLength(1);
  });
});

describe('cleanFields', () => {
  const fields = [
    { key: 'courseUrl', label: 'URL', type: 'url' as const },
    { key: 'year', label: 'Año', type: 'number' as const, required: true },
    { key: 'released', label: 'Publicado', type: 'date' as const },
  ];

  it('limpia, convierte números y omite los vacíos', () => {
    expect(cleanFields(fields, { courseUrl: ' https://x.dev ', year: '2024', released: '' })).toEqual({
      values: { courseUrl: 'https://x.dev', year: 2024 },
      errors: [],
    });
  });

  it('informa tipos inválidos, obligatorios y campos desconocidos', () => {
    const { errors } = cleanFields(fields, { courseUrl: 'ftp://x', released: '9/12/2026', otro: 'x' });
    expect(errors).toEqual([
      'El campo «otro» no existe en la plantilla.',
      '«URL» debe ser una URL (http o https).',
      '«Año» es obligatorio.',
      '«Publicado» debe ser una fecha AAAA-MM-DD.',
    ]);
  });
});

describe('estructura y códigos', () => {
  it('un nodo cuelga de un nivel anterior o de la raíz', () => {
    expect(parentError(levels, 'chapter', 'section')).toBeNull();
    expect(parentError(levels, 'chapter', null)).toBeNull();
    expect(parentError(levels, 'section', 'chapter')).toMatch(/no puede colgar/);
    expect(parentError(levels, 'page', null)).toMatch(/no tiene el nivel/);
  });

  it('elige el recurso de texto que acepta el nivel', () => {
    expect(textSourceKind(levels[1])).toBe('transcript');
    expect(textSourceKind({ ...levels[1], sources: ['pdf', 'markdown'] })).toBe('markdown');
    expect(textSourceKind(levels[0])).toBeNull();
  });

  it('numera el código por prefijo', () => {
    expect(nextMaterialCode('UD', ['UD-001-a', 'UD-002-b', 'LB-009-c', null], 'Docker K8s')).toBe('UD-003-docker-k8s');
    expect(nextMaterialCode('LB', [], 'AWS in Action')).toBe('LB-001-aws-in-action');
  });
});

describe('roadmapFieldValues', () => {
  const fields = [
    { key: 'courseUrl', label: 'URL del curso en Udemy', type: 'url' as const },
    { key: 'instructor', label: 'Instructor', type: 'text' as const },
  ];
  const roadmap = { url: 'https://www.udemy.com/course/x/', author: 'Ana' };

  it('completa la URL y el autor vacíos con los del roadmap', () => {
    expect(roadmapFieldValues(fields, {}, roadmap)).toEqual({ courseUrl: roadmap.url, instructor: 'Ana' });
  });

  it('no pisa valores que ya tiene el material', () => {
    expect(roadmapFieldValues(fields, { courseUrl: 'https://otra/', instructor: 'Luis' }, roadmap)).toEqual({});
  });

  it('sin roadmap o sin campos que calcen no devuelve nada', () => {
    expect(roadmapFieldValues(fields, {}, undefined)).toEqual({});
    expect(roadmapFieldValues([{ key: 'isbn', label: 'ISBN', type: 'text' }], {}, roadmap)).toEqual({});
  });
});
