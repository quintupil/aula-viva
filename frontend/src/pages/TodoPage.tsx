import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Breadcrumbs, Card } from '../components/ui'
import { notebooks, useCatalogVersion } from '../content'
import { errorMessage, studioApi, type Todo, TODO_STATUSES, type TodoStatus } from '../studio/api'
import { indexTargets, NO_TARGET, targetKey, TODO_COLUMNS, type TodoTarget } from '../studio/todos'
import { inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../studio/ui'
import { TodoForm, type TodoFormState } from './TodoForm'

/** En Hecho se muestran las últimas; el resto, a pedido. */
const DONE_VISIBLE = 10

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })

/** Cómo queda la lista al soltar una tarea; el servidor aplica la misma regla (`placeBefore`). */
function moved(todos: Todo[], id: string, status: TodoStatus, beforeId: string | null): Todo[] {
  const todo = todos.find((t) => t.id === id)
  if (!todo) return todos
  const rest = todos.filter((t) => t.id !== id)
  const next = { ...todo, status, completedAt: status === 'done' ? (todo.completedAt ?? new Date().toISOString()) : null }
  const at = beforeId ? rest.findIndex((t) => t.id === beforeId) : -1
  return at < 0 ? [...rest, next] : [...rest.slice(0, at), next, ...rest.slice(at)]
}

/**
 * Tablero de tareas (D16, doc/as-to-be/17-tareas.md): Backlog, Por hacer, Haciendo y Hecho, como
 * columnas o como tabla (`?vista=tabla`). Se arrastra de un estado a otro o dentro del mismo; el
 * selector de cada tarea cambia el estado sin arrastrar (teclado y teléfono). `?cuaderno=`,
 * `?material=` y `?capitulo=` abren el formulario con ese enlace puesto.
 */
export function TodoPage() {
  useCatalogVersion()
  // El catálogo cambia de arreglo en cada recarga, así que sirve de dependencia.
  const catalog = notebooks
  const targets = useMemo(() => indexTargets(catalog), [catalog])
  const [params, setParams] = useSearchParams()
  const [todos, setTodos] = useState<Todo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [showAllDone, setShowAllDone] = useState(false)
  const [form, setForm] = useState<TodoFormState | null>(() => {
    const target = { notebookId: params.get('cuaderno'), materialId: params.get('material'), nodeId: params.get('capitulo') }
    return targetKey(target) ? { id: null, title: '', description: '', status: 'backlog', target } : null
  })
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<{ status: TodoStatus; beforeId: string | null } | null>(null)
  // Los movimientos se envían de a uno, en el orden en que se hicieron.
  const queue = useRef<Promise<void>>(Promise.resolve())

  const load = () =>
    studioApi
      .todos()
      .then(setTodos)
      .catch((e: unknown) => setError(errorMessage(e)))
  useEffect(() => {
    let active = true
    studioApi
      .todos()
      .then((list) => active && setTodos(list))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [])

  const table = params.get('vista') === 'tabla'
  const notebookFilter = params.get('de') ?? ''
  const changeParams = (changes: Record<string, string>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value)
          else next.delete(key)
        }
        return next
      },
      { replace: true },
    )
  const closeForm = () => {
    setForm(null)
    changeParams({ cuaderno: '', material: '', capitulo: '' })
  }

  const targetOf = (todo: Todo) => targets.get(targetKey(todo))
  const visible = (todos ?? []).filter((t) => !notebookFilter || targetOf(t)?.notebookId === notebookFilter)
  const groups = TODO_STATUSES.map((status) => {
    const all = visible.filter((t) => t.status === status)
    // Hecho se ordena solo: lo último terminado, primero.
    if (status === 'done') all.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    const items = status === 'done' && !showAllDone ? all.slice(0, DONE_VISIBLE) : all
    return { status, ...TODO_COLUMNS[status], total: all.length, items, hidden: all.length - items.length, isOver: over?.status === status }
  })

  const move = (id: string, status: TodoStatus, beforeId: string | null) => {
    const todo = todos?.find((t) => t.id === id)
    if (!todo || beforeId === id || (status === 'done' && todo.status === 'done')) return
    const before = status === 'done' ? null : beforeId
    setError(null)
    setTodos((list) => list && moved(list, id, status, before))
    if (todo.status !== status) setAnnouncement(`«${todo.title}» pasó a ${TODO_COLUMNS[status].label}.`)
    queue.current = queue.current.then(async () => {
      try {
        await studioApi.moveTodo(id, status, before)
      } catch (e) {
        await load()
        setError(`No se pudo mover «${todo.title}»: ${errorMessage(e)}`)
      }
    })
  }

  // ── Arrastrar ──

  const stopDragging = () => {
    setDragId(null)
    setOver(null)
  }

  // Se atiende también `dragenter`: si se suelta rápido, no alcanza a llegar un `dragover` y el
  // navegador cancelaría el arrastre.
  const accept = (e: DragEvent, status: TodoStatus, beforeId: string | null) => {
    e.preventDefault()
    e.stopPropagation()
    setOver((o) => (o?.status === status && o.beforeId === beforeId ? o : { status, beforeId }))
  }

  const zoneProps = (status: TodoStatus) => {
    const onZone = (e: DragEvent) => {
      if (dragId) accept(e, status, null)
    }
    return {
      onDragEnter: onZone,
      onDragOver: onZone,
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
      },
      onDrop: (e: DragEvent) => {
        if (!dragId) return
        e.preventDefault()
        move(dragId, status, over?.status === status ? over.beforeId : null)
        stopDragging()
      },
    }
  }

  /** Sobre la mitad de arriba de una tarea se suelta antes de ella; sobre la de abajo, después. */
  const itemProps = (todo: Todo, next: Todo | undefined) => {
    const onItem = (e: DragEvent) => {
      if (!dragId || todo.status === 'done') return
      const box = e.currentTarget.getBoundingClientRect()
      accept(e, todo.status, e.clientY < box.top + box.height / 2 ? todo.id : (next?.id ?? null))
    }
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', todo.title)
        setDragId(todo.id)
      },
      onDragEnd: stopDragging,
      onDragEnter: onItem,
      onDragOver: onItem,
    }
  }
  const isDropBefore = (todo: Todo) => dragId !== null && over?.status === todo.status && over.beforeId === todo.id

  // ── Piezas que comparten el tablero y la tabla ──

  const edit = ({ id, title, description, status, notebookId, materialId, nodeId }: Todo) =>
    setForm({ id, title, description, status, target: { notebookId, materialId, nodeId } })
  const add = (status: TodoStatus) =>
    setForm({ id: null, title: '', description: '', status, target: { ...NO_TARGET, notebookId: notebookFilter || null } })

  const statusSelect = (todo: Todo) => (
    <select
      aria-label={`Estado de «${todo.title}»`}
      value={todo.status}
      onChange={(e) => move(todo.id, e.target.value as TodoStatus, null)}
      className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
    >
      {TODO_STATUSES.map((s) => (
        <option key={s} value={s}>
          {TODO_COLUMNS[s].label}
        </option>
      ))}
    </select>
  )
  const heading = (g: (typeof groups)[number]) => (
    <span className="flex items-center justify-between">
      <span>
        {g.icon} {g.label} <span className="font-normal text-slate-500">({g.total})</span>
      </span>
      <button type="button" className={smallButton} aria-label={`Agregar en ${g.label}`} title="Agregar aquí" onClick={() => add(g.status)}>
        ＋
      </button>
    </span>
  )
  const footer = (g: (typeof groups)[number]) =>
    g.total === 0 ? (
      <p className="py-3 text-center text-xs text-slate-400">{notebookFilter ? 'Nada de este cuaderno.' : g.empty}</p>
    ) : g.hidden > 0 ? (
      <button type="button" className={`${smallButton} w-full text-slate-500`} onClick={() => setShowAllDone(true)}>
        Ver {g.hidden} más
      </button>
    ) : null

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Tareas' }]} />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">📋 Tareas</h1>
          <p className="mt-1 text-sm text-slate-500">Arrastra una tarea para cambiar su estado o su orden, o usa su selector.</p>
        </div>
        <button type="button" className={primaryButton} onClick={() => add('backlog')}>
          + Nueva tarea
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <div role="group" aria-label="Vista" className="flex gap-1">
          {[false, true].map((asTable) => (
            <button
              key={String(asTable)}
              type="button"
              aria-pressed={table === asTable}
              onClick={() => changeParams({ vista: asTable ? 'tabla' : '' })}
              className={`${secondaryButton} ${table === asTable ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' : ''}`}
            >
              {asTable ? 'Tabla' : 'Tablero'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <span className="text-slate-500">Cuaderno</span>
          <select className={inputClass} value={notebookFilter} onChange={(e) => changeParams({ de: e.target.value })}>
            <option value="">Todos</option>
            {notebooks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div className="mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {form && (
        <TodoForm
          key={`${form.id ?? 'nueva'}-${form.status}`}
          initial={form}
          targets={targets}
          onClose={closeForm}
          onChanged={async () => {
            closeForm()
            // Que la lista nueva ya traiga lo que se acaba de arrastrar.
            await queue.current
            await load()
          }}
        />
      )}

      {!todos ? (
        !error && <p className="text-sm text-slate-500">Cargando las tareas…</p>
      ) : table ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-2xl text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr>
                {['Tarea', 'Vinculada a', 'Estado', 'Fecha'].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.status} {...zoneProps(g.status)} className={g.isOver ? 'bg-indigo-50/60 dark:bg-indigo-950/40' : ''}>
                <tr className="border-t border-slate-200 bg-slate-100/60 dark:border-slate-800 dark:bg-slate-800/40">
                  <th colSpan={4} scope="rowgroup" className="px-4 py-1.5 text-left font-semibold">
                    {heading(g)}
                  </th>
                </tr>
                {g.items.map((todo, i) => (
                  <tr
                    key={todo.id}
                    {...itemProps(todo, g.items[i + 1])}
                    className={`cursor-grab border-t align-top ${
                      isDropBefore(todo) ? 'border-t-4 border-indigo-500' : 'border-slate-100 dark:border-slate-800'
                    } ${dragId === todo.id ? 'opacity-40' : ''}`}
                  >
                    <td className="px-4 py-2">
                      <TodoTitle todo={todo} onEdit={edit} />
                    </td>
                    <td className="max-w-64 px-4 py-2">
                      <TargetLink target={targetOf(todo)} />
                    </td>
                    <td className="px-4 py-2">{statusSelect(todo)}</td>
                    <td className="px-4 py-2 text-xs whitespace-nowrap text-slate-500">
                      {todo.completedAt ? `Hecha el ${formatDate(todo.completedAt)}` : `Creada el ${formatDate(todo.createdAt)}`}
                    </td>
                  </tr>
                ))}
                {(g.total === 0 || g.hidden > 0) && (
                  <tr>
                    <td colSpan={4} className="px-4 py-1">
                      {footer(g)}
                    </td>
                  </tr>
                )}
              </tbody>
            ))}
          </table>
        </Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
          {groups.map((g) => (
            <section
              key={g.status}
              aria-label={g.label}
              {...zoneProps(g.status)}
              className={`min-h-48 min-w-0 rounded-xl border border-t-4 border-slate-200 p-3 dark:border-slate-800 ${g.tone} ${
                g.isOver ? 'bg-indigo-50 dark:bg-indigo-950/40' : 'bg-slate-100/70 dark:bg-slate-900/60'
              }`}
            >
              <h2 className="mb-3 text-sm font-semibold">{heading(g)}</h2>
              <ul className="space-y-2">
                {g.items.map((todo, i) => (
                  <li
                    key={todo.id}
                    {...itemProps(todo, g.items[i + 1])}
                    className={`cursor-grab space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm active:cursor-grabbing dark:border-slate-700 dark:bg-slate-900 ${
                      isDropBefore(todo) ? 'shadow-[0_-4px_0_0_var(--color-indigo-500)]' : ''
                    } ${dragId === todo.id ? 'opacity-40' : ''}`}
                  >
                    <TodoTitle todo={todo} onEdit={edit} />
                    <TargetLink target={targetOf(todo)} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {statusSelect(todo)}
                      {todo.completedAt && <span className="text-xs text-slate-400">{formatDate(todo.completedAt)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
              {footer(g)}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

/** El título abre la edición; la descripción se ve recortada. */
function TodoTitle({ todo, onEdit }: { todo: Todo; onEdit: (todo: Todo) => void }) {
  return (
    <div>
      <button
        type="button"
        title="Editar"
        onClick={() => onEdit(todo)}
        className={`max-w-full text-left text-sm font-medium wrap-anywhere hover:text-indigo-600 hover:underline dark:hover:text-indigo-400 ${
          todo.status === 'done' ? 'text-slate-500 line-through' : ''
        }`}
      >
        {todo.title}
      </button>
      {todo.description && <p className="mt-0.5 line-clamp-2 text-xs whitespace-pre-line text-slate-500">{todo.description}</p>}
    </div>
  )
}

function TargetLink({ target }: { target: TodoTarget | undefined }) {
  if (!target) return null
  return (
    // draggable={false}: si no, el navegador arrastra el enlace en vez de la tarea.
    <Link draggable={false} to={target.to} className="block text-xs text-indigo-600 hover:underline dark:text-indigo-400">
      {target.icon} {target.label}
      {target.context && <span className="block truncate text-slate-500">{target.context}</span>}
    </Link>
  )
}
