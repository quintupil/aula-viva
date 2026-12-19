import type { Course, Note } from '../content'
import { studioApi } from './api'

/** Lo que escribe la persona, varios por capítulo o por material: notas y laboratorios (D14). */
export type PersonalKind = 'note' | 'lab'

const LAB_TEMPLATE = ['# ', '## Objetivo', '', '## Pasos', '1. ', '## Resultado', '', '## Problemas y cómo los resolví', ''].join('\n\n')

/** Textos y rutas de cada tipo: las pantallas son las mismas para los dos. */
export const PERSONAL = {
  note: {
    icon: '📝',
    one: 'nota',
    /** Nombre con mayúscula para «No se encontró». */
    name: 'Nota',
    title: 'Notas',
    create: '+ Nueva nota',
    createTitle: 'Nueva nota',
    segment: 'notas',
    newSegment: 'nueva',
    empty: 'Todavía no hay notas. Agrega una con «+ Nueva nota».',
    template: '# \n\n',
    of: (course: Course): Note[] => course.notes,
  },
  lab: {
    icon: '🧪',
    one: 'laboratorio',
    name: 'Laboratorio',
    title: 'Laboratorios',
    create: '+ Nuevo laboratorio',
    createTitle: 'Nuevo laboratorio',
    segment: 'laboratorios',
    newSegment: 'nuevo',
    empty: 'Todavía no hay laboratorios. Documenta uno, con texto e imágenes, con «+ Nuevo laboratorio».',
    template: LAB_TEMPLATE,
    of: (course: Course): Note[] => course.labs,
  },
} as const

/** Crear, guardar y borrar los de un material. */
export const materialDocs = (kind: PersonalKind) =>
  kind === 'note'
    ? { create: studioApi.createNote, update: studioApi.updateNote, remove: studioApi.deleteNote }
    : { create: studioApi.createLab, update: studioApi.updateLab, remove: studioApi.deleteLab }

/** Crear, guardar y borrar los de un capítulo. */
export const chapterDocs = (kind: PersonalKind) =>
  kind === 'note'
    ? { create: studioApi.createChapterNote, update: studioApi.updateChapterNote, remove: studioApi.deleteChapterNote }
    : { create: studioApi.createChapterLab, update: studioApi.updateChapterLab, remove: studioApi.deleteChapterLab }
