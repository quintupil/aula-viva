import { coursePath, type Course, type Notebook, notebookPath, type RoadmapEntry } from '../content'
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
  /** El material al que pertenece, para agrupar; null en la tarea de un cuaderno. */
  material: { id: string; title: string; icon: string; to: string } | null
  /** La sección de un capítulo, si su material tiene secciones. */
  section: { key: string; title: string } | null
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

/** Los capítulos de un material por sección; al final, los que no están en ninguna. */
export function chapterGroups(course: Course) {
  const rest = new Map(chaptersOf(course).map((c) => [c.slug, c]))
  const groups = course.sections.map((s) => ({
    key: s.slug,
    title: Number.isFinite(s.number) ? `Sección ${s.number}: ${s.title}` : s.title,
    chapters: s.chapters.flatMap((ch) => {
      const chapter = rest.get(ch.moduleSlug)
      rest.delete(ch.moduleSlug)
      return chapter ? [chapter] : []
    }),
  }))
  return [...groups, { key: '', title: 'Sin sección', chapters: [...rest.values()] }].filter((g) => g.chapters.length > 0)
}

/** Cuadernos, materiales y capítulos del catálogo, por `targetKey`. */
export function indexTargets(notebooks: Notebook[]): Map<string, TodoTarget> {
  const index = new Map<string, TodoTarget>()
  const none = { material: null, section: null }
  const add = (ids: Partial<TodoTargetIds>, target: TodoTarget) => index.set(targetKey({ ...NO_TARGET, ...ids }), target)
  for (const n of notebooks) {
    add({ notebookId: n.id }, { icon: '📓', label: n.title, context: null, to: notebookPath(n), notebookId: n.id, ...none })
    for (const p of n.planned) {
      const material = { id: p.id, title: p.title, icon: '🗺️', to: notebookPath(n) }
      add({ materialId: p.id }, { icon: material.icon, label: p.title, context: n.title, to: material.to, notebookId: n.id, material, section: null })
    }
    for (const m of n.materials) {
      const material = { id: m.materialId, title: m.title, icon: '📚', to: coursePath(m) }
      add({ materialId: m.materialId }, { icon: material.icon, label: m.title, context: n.title, to: material.to, notebookId: n.id, material, section: null })
      const sections = chapterGroups(m)
      for (const s of sections) {
        const section = sections.length > 1 ? { key: s.key, title: s.title } : null
        for (const c of s.chapters) {
          add({ nodeId: c.nodeId }, { icon: '📖', label: chapterLabel(c), context: m.title, to: `${material.to}/modulos/${c.slug}`, notebookId: n.id, material, section })
        }
      }
    }
  }
  return index
}

// ─── Cuadernos con materiales sin empezar ─────────────────────────────────────

/** Sugerencia del Backlog: un cuaderno o, con `level` 1, uno de sus materiales. No es una tarea guardada. */
export interface UnstartedRow {
  key: string
  level: 0 | 1
  title: string
  target: TodoTargetIds
  /** Del cuaderno: cuántos materiales tiene sin empezar. */
  count: number
}

/**
 * Los cuadernos con materiales sin empezar, cada uno con esos materiales. «Sin empezar» es lo mismo
 * que en el Roadmap: estado «pendiente» (el de su fila o, si no está en el Roadmap, el del material).
 * Se omite lo que ya tiene una tarea sin terminar, porque ya está en el tablero. Una tarea enlazada al
 * cuaderno puede ser sobre cualquier cosa suya: solo cuenta para lo que se llama igual que ella.
 */
export function unstartedNotebooks(
  notebooks: Notebook[],
  roadmap: RoadmapEntry[],
  todos: Todo[],
  targetOf: (todo: Todo) => TodoTarget | undefined,
): { notebook: UnstartedRow; materials: UnstartedRow[] }[] {
  const rowStatus = new Map(roadmap.map((r) => [r.id, r.status]))
  const isPending = (id: string, own: string) => (rowStatus.get(id) || own).trim().toLowerCase() === 'pendiente'
  const open = todos.filter((t) => t.status !== 'done')
  const named = new Set(open.filter((t) => t.notebookId).map((t) => `${t.notebookId}:${t.title}`))
  const isNamed = (notebookId: string, title: string) => named.has(`${notebookId}:${title.trim().slice(0, 200)}`)
  const busyMaterials = new Set(open.map((t) => targetOf(t)?.material?.id))
  return notebooks
    .filter((n) => !isNamed(n.id, n.title))
    .map((n) => {
      const materials = [
        ...n.materials.filter((m) => isPending(m.materialId, m.status)).map((m) => ({ id: m.materialId, title: m.title })),
        ...n.planned.filter((p) => isPending(p.id, 'pendiente')),
      ]
        .filter((m) => !busyMaterials.has(m.id) && !isNamed(n.id, m.title))
        .map((m): UnstartedRow => {
          const target = { ...NO_TARGET, materialId: m.id }
          return { key: targetKey(target), level: 1, title: m.title, target, count: 0 }
        })
      const target = { ...NO_TARGET, notebookId: n.id }
      return { notebook: { key: targetKey(target), level: 0 as const, title: n.title, target, count: materials.length }, materials }
    })
    .filter((n) => n.materials.length > 0)
}

// ─── Agrupar una columna por material y sección ───────────────────────────────

/** Tareas de una sección; sin `title`, las que son sobre todo el material o no tienen sección. */
interface TodoSection {
  key: string
  title: string | null
  todos: Todo[]
}
/** Un material con sus tareas o, sin `material`, una tarea suelta. */
export interface TodoEntry {
  key: string
  material: TodoTarget['material']
  sections: TodoSection[]
}
const entryTodos = (e: TodoEntry) => e.sections.flatMap((s) => s.todos)
export const countTodos = (entries: TodoEntry[]) => entries.reduce((sum, e) => sum + entryTodos(e).length, 0)

/**
 * Junta las tareas de un mismo material (desde dos) y, dentro, las de una misma sección. Cada grupo
 * va donde está su primera tarea, y adentro se conserva el orden de la columna.
 */
export function groupTodos(todos: Todo[], targetOf: (todo: Todo) => TodoTarget | undefined, grouped: boolean): TodoEntry[] {
  const byMaterial = new Map<string, Todo[]>()
  for (const todo of todos) {
    const key = (grouped && targetOf(todo)?.material?.id) || `tarea:${todo.id}`
    byMaterial.set(key, [...(byMaterial.get(key) ?? []), todo])
  }
  return [...byMaterial].map(([key, own]) => {
    if (own.length === 1) return { key: `tarea:${own[0].id}`, material: null, sections: [{ key: '', title: null, todos: own }] }
    const sections = new Map<string, TodoSection>()
    for (const todo of own) {
      const section = targetOf(todo)?.section
      const sectionKey = section ? `seccion:${section.key}` : ''
      const found = sections.get(sectionKey)
      if (found) found.todos.push(todo)
      else sections.set(sectionKey, { key: sectionKey, title: section?.title ?? null, todos: [todo] })
    }
    return { key, material: targetOf(own[0])?.material ?? null, sections: [...sections.values()] }
  })
}

/** Lo que acepta el servidor en un movimiento (`TodoIdsDto`). */
const MAX_MOVE = 1000

/**
 * Qué enviar al soltar `moving` delante de `beforeId` en una columna agrupada. Un grupo muestra juntas
 * tareas que en la columna pueden estar separadas por otras, y entonces moverlas sin más puede no
 * dejarlas donde se soltaron. En ese caso se envía el orden que se ve, solo del tramo que cambia.
 */
export function dropInGroups(
  column: Todo[],
  targetOf: (todo: Todo) => TodoTarget | undefined,
  moving: Todo[],
  beforeId: string | null,
): { ids: string[]; beforeId: string | null } {
  const plain = { ids: moving.map((t) => t.id), beforeId }
  const shown = (list: Todo[]) => groupTodos(list, targetOf, true).flatMap(entryTodos)
  const drop = (list: Todo[]) => {
    const rest = list.filter((t) => !plain.ids.includes(t.id))
    const at = rest.findIndex((t) => t.id === beforeId)
    return at < 0 ? [...rest, ...moving] : [...rest.slice(0, at), ...moving, ...rest.slice(at)]
  }
  const wanted = shown(drop(shown(column)))
  if (shown(drop(column)).every((t, i) => t === wanted[i])) return plain

  let start = 0
  while (wanted[start] === column[start]) start++
  let end = 0
  while (wanted.at(-1 - end) === column.at(-1 - end)) end++
  const ids = wanted.slice(start, wanted.length - end).map((t) => t.id)
  return ids.length > MAX_MOVE ? plain : { ids, beforeId: wanted[wanted.length - end]?.id ?? null }
}

/**
 * Una fila visible del tablero o de la tabla: la cabecera de un grupo o una tarea. `ids` es lo que
 * se arrastra; `nextId`, la tarea que sigue a la fila entera (con lo que tenga plegado).
 */
export type TodoRow = { key: string; level: number; ids: string[]; nextId: string | null; first: boolean } & (
  | { kind: 'todo'; todo: Todo }
  | { kind: 'group'; title: string; open: boolean; material: TodoTarget['material'] }
)

/** Las filas que se ven, según qué grupos están abiertos. */
export function todoRows(entries: TodoEntry[], isOpen: (key: string, byDefault: boolean) => boolean, openMaterials: boolean): TodoRow[] {
  const rows: TodoRow[] = []
  const order = entries.flatMap(entryTodos).map((t) => t.id)
  const next = new Map(order.map((id, i) => [id, order[i + 1] ?? null]))
  // `first`: abre su grupo, así que la marca de «soltar aquí» ya la muestra la cabecera.
  const base = (key: string, level: number, todos: Todo[], first: boolean) => {
    const ids = todos.map((t) => t.id)
    return { key, level, ids, nextId: next.get(ids[ids.length - 1]) ?? null, first }
  }
  for (const e of entries) {
    const group = e.material
    if (group) {
      const open = isOpen(e.key, openMaterials)
      rows.push({ ...base(e.key, 0, entryTodos(e), false), kind: 'group', title: group.title, open, material: group })
      if (!open) continue
    }
    e.sections.forEach((s, at) => {
      if (s.title !== null) {
        const key = `${e.key}/${s.key}`
        const open = isOpen(key, e.sections.length === 1)
        rows.push({ ...base(key, 1, s.todos, at === 0), kind: 'group', title: s.title, open, material: null })
        if (!open) return
      }
      const level = !group ? 0 : s.title === null ? 1 : 2
      s.todos.forEach((todo, i) => rows.push({ ...base(todo.id, level, [todo], !!group && i === 0 && (s.title !== null || at === 0)), kind: 'todo', todo }))
    })
  }
  return rows
}
