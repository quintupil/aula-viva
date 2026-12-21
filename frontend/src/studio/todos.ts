import { coursePath, type Course, type Notebook, notebookPath } from '../content'
import type { Todo, TodoStatus } from './api'

/** Columnas del tablero de tareas (D16), con su presentación. */
export const TODO_COLUMNS: Record<TodoStatus, { label: string; icon: string; tone: string; empty: string }> = {
  backlog: { label: 'Backlog', icon: '🗃️', tone: 'border-t-slate-400', empty: 'Ideas y pendientes para más adelante.' },
  todo: { label: 'Por hacer', icon: '📌', tone: 'border-t-amber-400', empty: 'Lo próximo que vas a hacer.' },
  doing: { label: 'Haciendo', icon: '🚧', tone: 'border-t-indigo-500', empty: 'Arrastra aquí lo que empieces.' },
  done: { label: 'Hecho', icon: '✅', tone: 'border-t-emerald-500', empty: 'Todavía no hay nada terminado.' },
}

/** A qué se refiere una tarea: como mucho, uno de los tres. */
export type TodoTargetIds = Pick<Todo, 'notebookId' | 'materialId' | 'nodeId'>
export const NO_TARGET: TodoTargetIds = { notebookId: null, materialId: null, nodeId: null }

export interface TodoTarget {
  icon: string
  label: string
  /** Dónde está: el cuaderno de un material o el material de un capítulo. */
  context: string | null
  to: string
  notebookId: string
}

/**
 * Clave del enlace en `indexTargets`; vacía si no hay. Lleva el tipo porque un cuaderno anterior
 * a la fase 2.5 tiene el mismo id que su material.
 */
export const targetKey = (t: TodoTargetIds): string =>
  t.nodeId ? `capitulo:${t.nodeId}` : t.materialId ? `material:${t.materialId}` : t.notebookId ? `cuaderno:${t.notebookId}` : ''

/** Capítulos con página propia, con o sin texto, en orden de lectura. */
export const chaptersOf = (course: Course) =>
  [...course.modules, ...course.blanks]
    .filter((c): c is typeof c & { nodeId: string } => c.nodeId !== null)
    .sort((a, b) => a.number - b.number || a.slug.localeCompare(b.slug))

export const chapterLabel = (c: { number: number; title: string }) => (Number.isFinite(c.number) ? `${c.number}. ${c.title}` : c.title)

/** Cuadernos, materiales y capítulos del catálogo, por `targetKey`. */
export function indexTargets(notebooks: Notebook[]): Map<string, TodoTarget> {
  const index = new Map<string, TodoTarget>()
  const add = (ids: Partial<TodoTargetIds>, target: TodoTarget) => index.set(targetKey({ ...NO_TARGET, ...ids }), target)
  for (const n of notebooks) {
    add({ notebookId: n.id }, { icon: '📓', label: n.title, context: null, to: notebookPath(n), notebookId: n.id })
    for (const p of n.planned) add({ materialId: p.id }, { icon: '🗺️', label: p.title, context: n.title, to: notebookPath(n), notebookId: n.id })
    for (const m of n.materials) {
      add({ materialId: m.materialId }, { icon: '📚', label: m.title, context: n.title, to: coursePath(m), notebookId: n.id })
      for (const c of chaptersOf(m)) {
        add({ nodeId: c.nodeId }, { icon: '📖', label: chapterLabel(c), context: m.title, to: `${coursePath(m)}/modulos/${c.slug}`, notebookId: n.id })
      }
    }
  }
  return index
}
