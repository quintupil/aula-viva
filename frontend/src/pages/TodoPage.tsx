import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Breadcrumbs, Card } from '../components/ui'
import { notebooks, roadmap, useCatalogVersion } from '../content'
import { errorMessage, studioApi, type Todo, TODO_STATUSES, type TodoStatus } from '../studio/api'
import { countTodos, dropInGroups, groupTodos, indexTargets, NO_TARGET, targetKey, TODO_COLUMNS, type TodoRow, todoRows, type TodoTarget, unstartedNotebooks, type UnstartedRow } from '../studio/todos'
import { inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../studio/ui'
import { TodoForm, type TodoFormState } from './TodoForm'

/** En Hecho se muestran las últimas (un grupo cuenta como una); el resto, a pedido. */
const DONE_VISIBLE = 10

/** Si se muestran los cuadernos sin empezar; se recuerda en este navegador. */
const UNSTARTED_KEY = 'todos-show-unstarted'

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })

/** Cómo queda la lista al soltar unas tareas; el servidor aplica la misma regla (`placeBefore`). */
function moved(todos: Todo[], ids: string[], status: TodoStatus, beforeId: string | null): Todo[] {
  const moving = new Set(ids)
  const byId = new Map(todos.map((t) => [t.id, t]))
  const now = new Date().toISOString()
  const next = ids
    .flatMap((id) => byId.get(id) ?? [])
    .map((t) => ({ ...t, status, completedAt: status === 'done' ? (t.completedAt ?? now) : null }))
  const rest = todos.filter((t) => !moving.has(t.id))
  const at = beforeId ? rest.findIndex((t) => t.id === beforeId) : -1
  return at < 0 ? [...rest, ...next] : [...rest.slice(0, at), ...next, ...rest.slice(at)]
}

/**
 * Tablero de tareas (D16, doc/as-to-be/17-tareas.md): Backlog, Por hacer, Haciendo y Hecho, como
 * columnas o como tabla (`?vista=tabla`). Se arrastra de un estado a otro o dentro del mismo; el
 * selector de cada tarea cambia el estado sin arrastrar (teclado y teléfono). Las tareas de un mismo
 * material se juntan en un grupo plegable, por sección, que se mueve y se borra entero
 * (`?agrupar=no` las muestra sueltas). Al final del Backlog se sugieren los cuadernos con materiales
 * sin empezar, que se pueden ocultar; al arrastrarlos se crea su tarea. `?de=` y `?curso=` filtran por cuaderno y material. `?cuaderno=`,
 * `?material=` (con `&seccion=`, sus capítulos marcados) y `?capitulo=` abren el formulario con ese enlace puesto.
 */
export function TodoPage() {
  useCatalogVersion()
  // El catálogo cambia de arreglo en cada recarga, así que sirve de dependencia.
  const catalog = notebooks
  const targets = useMemo(() => indexTargets(catalog), [catalog])
  const [params, setParams] = useSearchParams()
  const [todos, setTodos] = useState<Todo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [showAllDone, setShowAllDone] = useState(false)
  const [form, setForm] = useState<TodoFormState | null>(() => {
    const target = { notebookId: params.get('cuaderno'), materialId: params.get('material'), nodeId: params.get('capitulo') }
    return targetKey(target) ? { id: null, title: '', description: '', status: 'backlog', target, section: params.get('seccion') } : null
  })
  const [dragIds, setDragIds] = useState<string[] | null>(null)
  /** Lo que se arrastra es una sugerencia (con `dragIds` vacío): al soltarla se crea la tarea. */
  const [dragNew, setDragNew] = useState<UnstartedRow | null>(null)
  /** Sugerencias cuya tarea se está creando. */
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set())
  const [showUnstarted, setShowUnstarted] = useState(() => localStorage.getItem(UNSTARTED_KEY) !== 'false')
  /** Grupos que la persona abrió o cerró; los demás, según el caso. */
  const [openGroups, setOpenGroups] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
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
  const grouped = params.get('agrupar') !== 'no'
  const notebookFilter = params.get('de') ?? ''
  const materialFilter = params.get('curso') ?? ''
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
    changeParams({ cuaderno: '', material: '', capitulo: '', seccion: '' })
  }

  const targetOf = (todo: Todo) => targets.get(targetKey(todo))
  const inNotebook = (todos ?? []).filter((t) => !notebookFilter || targetOf(t)?.notebookId === notebookFilter)
  const visible = inNotebook.filter((t) => !materialFilter || targetOf(t)?.material?.id === materialFilter)
  // Los materiales con tareas (para filtrar) y cuántas lleva hechas cada uno, en todas las columnas.
  const progress = new Map<string, { title: string; done: number; total: number }>()
  for (const t of inNotebook) {
    const material = targetOf(t)?.material
    if (!material) continue
    const p = progress.get(material.id) ?? { title: material.title, done: 0, total: 0 }
    progress.set(material.id, { ...p, done: p.done + (t.status === 'done' ? 1 : 0), total: p.total + 1 })
  }
  const materialOptions = [...progress].sort(([, a], [, b]) => a.title.localeCompare(b.title))
  if (materialFilter && !progress.has(materialFilter)) {
    materialOptions.push([materialFilter, { title: targets.get(targetKey({ ...NO_TARGET, materialId: materialFilter }))?.label ?? 'Otro', done: 0, total: 0 }])
  }
  const groups = TODO_STATUSES.map((status) => {
    const all = visible.filter((t) => t.status === status)
    // Hecho se ordena solo: lo último terminado, primero.
    if (status === 'done') all.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    const every = groupTodos(all, targetOf, grouped)
    const entries = status === 'done' && !showAllDone ? every.slice(0, DONE_VISIBLE) : every
    const rows = todoRows(entries, (key, byDefault) => openGroups.get(`${status}/${key}`) ?? byDefault, materialFilter !== '')
    return { status, ...TODO_COLUMNS[status], total: all.length, rows, hidden: all.length - countTodos(entries), isOver: over?.status === status }
  })

  const unstarted = unstartedNotebooks(catalog, roadmap, todos ?? [], targetOf)
    .filter((n) => !notebookFilter || n.notebook.target.notebookId === notebookFilter)
    .filter((n) => !materialFilter || n.materials.some((m) => m.target.materialId === materialFilter))
  const unstartedRows = (showUnstarted ? unstarted : [])
    .flatMap((n) => [n.notebook, ...(openGroups.get(n.notebook.key) ? n.materials : [])])
    .filter((r) => !adding.has(r.key))
  const toggleUnstarted = (show: boolean) => {
    setShowUnstarted(show)
    localStorage.setItem(UNSTARTED_KEY, String(show))
  }

  /** Convierte una sugerencia en tarea. */
  const addUnstarted = (row: UnstartedRow, status: TodoStatus, beforeId: string | null) => {
    setError(null)
    setAdding((keys) => new Set(keys).add(row.key))
    queue.current = queue.current.then(async () => {
      try {
        const todo = await studioApi.createTodo({ title: row.title.slice(0, 200), description: '', status, ...row.target })
        if (beforeId) await studioApi.moveTodo(todo.id, status, beforeId)
        setAnnouncement(`«${row.title}» → ${TODO_COLUMNS[status].label}.`)
      } catch (e) {
        setError(`No se pudo agregar «${row.title}»: ${errorMessage(e)}`)
      }
      await load()
      setAdding((keys) => new Set([...keys].filter((k) => k !== row.key)))
    })
  }

  const move = (asked: string[], status: TodoStatus, beforeId: string | null) => {
    if (beforeId && asked.includes(beforeId)) return
    const moving = asked.flatMap((id) => todos?.find((t) => t.id === id) ?? []).filter((t) => status !== 'done' || t.status !== 'done')
    if (moving.length === 0) return
    const what = moving.length === 1 ? `«${moving[0].title}»` : `${moving.length} tareas`
    // Hecho se ordena por fecha, no por posición.
    const { ids, beforeId: before } =
      status === 'done' || !grouped
        ? { ids: moving.map((t) => t.id), beforeId: status === 'done' ? null : beforeId }
        : dropInGroups((todos ?? []).filter((t) => t.status === status), targetOf, moving, beforeId)
    setError(null)
    setTodos((list) => list && moved(list, ids, status, before))
    if (moving.some((t) => t.status !== status)) setAnnouncement(`${what} → ${TODO_COLUMNS[status].label}.`)
    queue.current = queue.current.then(async () => {
      try {
        if (ids.length === 1) await studioApi.moveTodo(ids[0], status, before)
        else await studioApi.moveTodos(ids, status, before)
      } catch (e) {
        await load()
        setError(`No se pudo mover ${what}: ${errorMessage(e)}`)
      }
    })
  }

  const removeGroup = (ids: string[]) => {
    setConfirmDelete(null)
    setError(null)
    setNotice(null)
    // Después de los movimientos pendientes, en el mismo orden en que se hicieron.
    queue.current = queue.current.then(async () => {
      try {
        const { affected } = await studioApi.deleteTodos(ids)
        setNotice(affected === 1 ? 'Se borró 1 tarea.' : `Se borraron ${affected} tareas.`)
      } catch (e) {
        setError(`No se pudo borrar el grupo: ${errorMessage(e)}`)
      }
      await load()
    })
  }

  // ── Arrastrar ──

  const stopDragging = () => {
    setDragIds(null)
    setDragNew(null)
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
      if (!dragIds) return
      // Una sugerencia ya se ve en el Backlog: ahí solo se agrega si se suelta entre las tareas.
      if (dragNew && (status === 'backlog' || status === 'done')) setOver(null)
      else accept(e, status, null)
    }
    return {
      onDragEnter: onZone,
      onDragOver: onZone,
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
      },
      onDrop: (e: DragEvent) => {
        if (!dragIds) return
        e.preventDefault()
        const before = over?.status === status ? over.beforeId : null
        if (!dragNew) move(dragIds, status, before)
        else if (status !== 'done' && (status !== 'backlog' || before)) addUnstarted(dragNew, status, before)
        stopDragging()
      },
    }
  }

  /** Sobre la mitad de arriba de una fila se suelta antes de ella; sobre la de abajo, después. */
  const itemProps = (status: TodoStatus, row: TodoRow) => {
    const onItem = (e: DragEvent) => {
      if (!dragIds || status === 'done') return
      const box = e.currentTarget.getBoundingClientRect()
      // Debajo de la cabecera de un grupo abierto viene lo primero que tiene adentro.
      const after = row.kind === 'group' && row.open ? row.ids[0] : row.nextId
      accept(e, status, e.clientY < box.top + box.height / 2 ? row.ids[0] : after)
    }
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', row.kind === 'group' ? row.title : row.todo.title)
        setDragIds(row.ids)
      },
      onDragEnd: stopDragging,
      onDragEnter: onItem,
      onDragOver: onItem,
    }
  }
  const isDropBefore = (status: TodoStatus, row: TodoRow) =>
    dragIds !== null && !row.first && over?.status === status && over.beforeId === row.ids[0]
  const isDragged = (row: TodoRow) => dragIds !== null && row.ids.every((id) => dragIds.includes(id))

  // ── Piezas que comparten el tablero y la tabla ──

  const openForm = (next: TodoFormState) => {
    setNotice(null)
    setForm(next)
  }
  const edit = ({ id, title, description, status, notebookId, materialId, nodeId }: Todo) =>
    openForm({ id, title, description, status, target: { notebookId, materialId, nodeId } })
  const add = (status: TodoStatus) =>
    openForm({ id: null, title: '', description: '', status, target: { ...NO_TARGET, ...(materialFilter ? { materialId: materialFilter } : { notebookId: notebookFilter || null }) } })

  const statusSelect = (status: TodoStatus, row: TodoRow) => (
    <select
      aria-label={row.kind === 'group' ? `Mover las ${row.ids.length} tareas de «${row.title}»` : `Estado de «${row.todo.title}»`}
      value={status}
      onChange={(e) => move(row.ids, e.target.value as TodoStatus, null)}
      className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
    >
      {TODO_STATUSES.map((s) => (
        <option key={s} value={s}>
          {TODO_COLUMNS[s].label}
        </option>
      ))}
    </select>
  )
  const deleteGroup = (status: TodoStatus, row: TodoRow & { kind: 'group' }) => {
    const key = `${status}/${row.key}`
    const confirming = confirmDelete === key
    return (
      <button
        type="button"
        // Pegado a la derecha y corto: al confirmar no cambia de lugar y el segundo clic cae en él.
        className={`${smallButton} ml-auto whitespace-nowrap ${confirming ? 'font-medium text-rose-700 dark:text-rose-300' : 'text-slate-500'}`}
        aria-label={confirming ? `Confirmar: borrar las ${row.ids.length} tareas de «${row.title}»` : `Borrar las ${row.ids.length} tareas de «${row.title}» en ${TODO_COLUMNS[status].label}`}
        title={confirming ? 'Pulsa otra vez para borrar' : 'Borrar las tareas de este grupo'}
        onClick={() => (confirming ? removeGroup(row.ids) : setConfirmDelete(key))}
        onBlur={() => setConfirmDelete((k) => (k === key ? null : k))}
      >
        {confirming ? `¿Borrar ${row.ids.length}?` : '🗑️'}
      </button>
    )
  }
  const groupTitle = (status: TodoStatus, row: TodoRow & { kind: 'group' }) => {
    const total = row.material && progress.get(row.material.id)
    return (
      <div className="min-w-0">
        <button
          type="button"
          aria-expanded={row.open}
          onClick={() => setOpenGroups((open) => new Map(open).set(`${status}/${row.key}`, !row.open))}
          className={`max-w-full text-left text-sm wrap-anywhere hover:text-indigo-600 dark:hover:text-indigo-400 ${row.material ? 'font-semibold' : 'font-medium'}`}
        >
          <span aria-hidden="true">{row.open ? '▾' : '▸'}</span> {row.material && `${row.material.icon} `}
          {row.title} <span className="font-normal text-slate-500">({row.ids.length})</span>
        </button>
        {row.material && total && (
          <div className="mt-1 space-y-1 text-xs text-slate-500">
            <span className="flex flex-wrap justify-between gap-2">
              <span>
                {total.done} de {total.total} hechas
              </span>
              <Link draggable={false} to={row.material.to} aria-label={`Abrir ${row.title}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                Abrir
              </Link>
            </span>
            <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(100 * total.done) / total.total}%` }} />
            </span>
          </div>
        )}
      </div>
    )
  }
  const unstartedProps = (row: UnstartedRow) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', row.title)
      setDragIds([])
      setDragNew(row)
    },
    onDragEnd: stopDragging,
  })
  const unstartedTitle = (row: UnstartedRow) => {
    const target = targets.get(row.key)
    const open = openGroups.get(row.key) ?? false
    return (
      <div className="min-w-0 text-sm">
        {row.level === 0 ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpenGroups((groups) => new Map(groups).set(row.key, !open))}
            className="max-w-full text-left font-medium wrap-anywhere hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            <span aria-hidden="true">{open ? '▾' : '▸'}</span> 📓 {row.title}{' '}
            <span className="font-normal text-slate-500">({row.count === 1 ? '1 material' : `${row.count} materiales`})</span>
          </button>
        ) : (
          <span className="wrap-anywhere">{row.title}</span>
        )}
        {target && row.level === 0 && (
          <Link draggable={false} to={target.to} aria-label={`Abrir ${row.title}`} className="block text-xs text-indigo-600 hover:underline dark:text-indigo-400">
            Abrir
          </Link>
        )}
      </div>
    )
  }
  const unstartedSelect = (row: UnstartedRow) => (
    <select
      aria-label={`Agregar «${row.title}» a las tareas`}
      value=""
      onChange={(e) => addUnstarted(row, e.target.value as TodoStatus, null)}
      className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
    >
      <option value="" disabled>
        Agregar a…
      </option>
      {TODO_STATUSES.filter((s) => s !== 'done').map((s) => (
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
    g.total === 0 && g.status === 'backlog' && unstartedRows.length > 0 ? null : g.total === 0 ? (
      <p className="py-3 text-center text-xs text-slate-400">{notebookFilter || materialFilter ? 'Nada con este filtro.' : g.empty}</p>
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
          <p className="mt-1 text-sm text-slate-500">Arrastra una tarea o un grupo para cambiar su estado o su orden, o usa su selector.</p>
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
          <select className={inputClass} value={notebookFilter} onChange={(e) => changeParams({ de: e.target.value, curso: '' })}>
            <option value="">Todos</option>
            {notebooks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="text-slate-500">Material</span>
          <select className={`${inputClass} max-w-72`} value={materialFilter} onChange={(e) => changeParams({ curso: e.target.value })}>
            <option value="">Todos</option>
            {materialOptions.map(([id, m]) => (
              <option key={id} value={id}>
                {m.title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="whitespace-nowrap text-slate-500">Agrupar por</span>
          <select className={inputClass} value={grouped ? '' : 'no'} onChange={(e) => changeParams({ agrupar: e.target.value })}>
            <option value="">Material y sección</option>
            <option value="no">Nada</option>
          </select>
        </label>
        <label className="flex items-center gap-2" title="Los muestra u oculta al final del Backlog">
          <input type="checkbox" checked={showUnstarted} onChange={(e) => toggleUnstarted(e.target.checked)} />
          <span>
            Cuadernos sin empezar <span className="text-slate-500">({unstarted.length})</span>
          </span>
        </label>
      </div>

      {/* Fijo arriba: el error puede venir de una tarea que está mucho más abajo. */}
      {error && (
        <div className="sticky top-20 z-10 mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Notice kind="ok">{notice}</Notice>
        </div>
      )}
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {/* Con la lista ya cargada: el formulario marca los capítulos que tienen tarea. */}
      {form && todos && (
        <TodoForm
          key={`${form.id ?? 'nueva'}-${form.status}`}
          initial={form}
          targets={targets}
          todos={todos}
          onClose={closeForm}
          onChanged={async (message) => {
            closeForm()
            setNotice(message ?? null)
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
                {g.rows.map((row) => (
                  <tr
                    key={row.key}
                    {...itemProps(g.status, row)}
                    className={`cursor-grab border-t align-top ${
                      isDropBefore(g.status, row) ? 'border-t-4 border-indigo-500' : 'border-slate-100 dark:border-slate-800'
                    } ${row.kind === 'group' ? 'bg-slate-50 dark:bg-slate-800/30' : ''} ${isDragged(row) ? 'opacity-40' : ''}`}
                  >
                    <td className={`py-2 pr-4 ${['pl-4', 'pl-10', 'pl-16'][row.level]}`} colSpan={row.kind === 'group' ? 2 : 1}>
                      {row.kind === 'group' ? groupTitle(g.status, row) : <TodoTitle todo={row.todo} onEdit={edit} />}
                    </td>
                    {row.kind === 'todo' && (
                      <td className="max-w-64 px-4 py-2">
                        <TargetLink target={targetOf(row.todo)} title={row.todo.title} inGroup={row.level > 0} />
                      </td>
                    )}
                    <td className="px-4 py-2">{statusSelect(g.status, row)}</td>
                    <td className="px-4 py-2 text-xs whitespace-nowrap text-slate-500">
                      {row.kind === 'group'
                        ? deleteGroup(g.status, row)
                        : row.todo.completedAt
                          ? `Hecha el ${formatDate(row.todo.completedAt)}`
                          : `Creada el ${formatDate(row.todo.createdAt)}`}
                    </td>
                  </tr>
                ))}
                {g.status === 'backlog' &&
                  unstartedRows.map((row) => (
                    <tr
                      key={row.key}
                      {...unstartedProps(row)}
                      className={`cursor-grab border-t border-dashed border-slate-300 align-top dark:border-slate-700 ${dragNew?.key === row.key ? 'opacity-40' : ''}`}
                    >
                      <td className={`py-2 pr-4 ${['pl-4', 'pl-10'][row.level]}`} colSpan={2}>
                        {unstartedTitle(row)}
                      </td>
                      <td className="px-4 py-2">{unstartedSelect(row)}</td>
                      <td className="px-4 py-2 text-xs whitespace-nowrap text-slate-500">Sin empezar</td>
                    </tr>
                  ))}
                {((g.total === 0 && footer(g)) || g.hidden > 0) && (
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
                {g.rows.map((row) => (
                  <li
                    key={row.key}
                    {...itemProps(g.status, row)}
                    className={`cursor-grab space-y-2 rounded-lg border p-3 shadow-sm active:cursor-grabbing ${['', 'ml-3', 'ml-6'][row.level]} ${
                      row.kind === 'group'
                        ? 'border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800'
                        : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                    } ${isDropBefore(g.status, row) ? 'shadow-[0_-4px_0_0_var(--color-indigo-500)]' : ''} ${isDragged(row) ? 'opacity-40' : ''}`}
                  >
                    {row.kind === 'group' ? (
                      groupTitle(g.status, row)
                    ) : (
                      <>
                        <TodoTitle todo={row.todo} onEdit={edit} />
                        <TargetLink target={targetOf(row.todo)} title={row.todo.title} inGroup={row.level > 0} />
                      </>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {statusSelect(g.status, row)}
                      {row.kind === 'group'
                        ? deleteGroup(g.status, row)
                        : row.todo.completedAt && <span className="text-xs text-slate-400">{formatDate(row.todo.completedAt)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
              {footer(g)}
              {g.status === 'backlog' && unstartedRows.length > 0 && (
                <div className={g.total > 0 ? 'mt-4' : ''}>
                  <h3 className="mb-2 text-xs font-medium text-slate-500">Cuadernos sin empezar</h3>
                  <ul className="space-y-2">
                    {unstartedRows.map((row) => (
                      <li
                        key={row.key}
                        {...unstartedProps(row)}
                        className={`cursor-grab space-y-2 rounded-lg border border-dashed border-slate-300 p-3 active:cursor-grabbing dark:border-slate-600 ${['', 'ml-3'][row.level]} ${
                          dragNew?.key === row.key ? 'opacity-40' : ''
                        }`}
                      >
                        {unstartedTitle(row)}
                        {unstartedSelect(row)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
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

/** A dónde lleva la tarea; si se llama igual que lo enlazado, no repite el nombre. En un grupo, el material y la sección ya se ven arriba. */
function TargetLink({ target, title, inGroup }: { target: TodoTarget | undefined; title: string; inGroup: boolean }) {
  if (!target) return null
  return (
    // draggable={false}: si no, el navegador arrastra el enlace en vez de la tarea.
    <Link draggable={false} to={target.to} aria-label={`Abrir ${target.label}`} className="block text-xs text-indigo-600 hover:underline dark:text-indigo-400">
      {target.icon} {target.label === title ? 'Abrir' : target.label}
      {!inGroup && target.context && <span className="block truncate text-slate-500">{target.context}</span>}
      {!inGroup && target.section && <span className="block truncate text-slate-500">{target.section.title}</span>}
    </Link>
  )
}
