import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Card } from '../components/ui'
import { type Course, notebooks } from '../content'
import { errorMessage, studioApi, type Todo, TODO_STATUSES, type TodoStatus } from '../studio/api'
import { chapterGroups, chapterLabel, chaptersOf, targetKey, TODO_COLUMNS, type TodoTarget, type TodoTargetIds } from '../studio/todos'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../studio/ui'

/** `id` null: tarea nueva. */
export interface TodoFormState {
  id: string | null
  title: string
  description: string
  status: TodoStatus
  target: TodoTargetIds
  /** Slug de una sección del material: sus capítulos parten marcados. */
  section?: string | null
}

/** De un enlace guardado a los tres selectores: cuaderno › material › capítulo. */
function selectionOf(target: TodoTargetIds) {
  for (const n of notebooks) {
    if (n.id === target.notebookId) return { notebook: n.id, material: '', chapter: '' }
    const material =
      n.planned.find((p) => p.id === target.materialId)?.id ?? n.materials.find((m) => m.materialId === target.materialId)?.materialId
    if (material) return { notebook: n.id, material, chapter: '' }
    const owner = target.nodeId ? n.materials.find((m) => chaptersOf(m).some((c) => c.nodeId === target.nodeId)) : undefined
    if (owner && target.nodeId) return { notebook: n.id, material: owner.materialId, chapter: target.nodeId }
  }
  return { notebook: '', material: '', chapter: '' }
}

/** Solo se guarda el enlace más preciso: el capítulo ya dice de qué material y cuaderno es. */
const targetOfSelection = ({ notebook, material, chapter }: ReturnType<typeof selectionOf>): TodoTargetIds => ({
  nodeId: chapter || null,
  materialId: (!chapter && material) || null,
  notebookId: (!material && notebook) || null,
})

/** Crear o editar una tarea del tablero, con su enlace opcional a un cuaderno, material o capítulo. */
export function TodoForm({
  initial,
  targets,
  todos,
  onClose,
  onChanged,
}: {
  initial: TodoFormState
  targets: Map<string, TodoTarget>
  todos: Todo[]
  onClose: () => void
  /** `message`: qué se hizo, si no se ve a simple vista. */
  onChanged: (message?: string) => Promise<void>
}) {
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description)
  const [status, setStatus] = useState(initial.status)
  const [selection, setSelection] = useState(() => selectionOf(initial.target))
  // Capítulos con una tarea sin terminar, y en qué columna está.
  const taken = new Map(todos.flatMap((t) => (t.nodeId && t.status !== 'done' ? [[t.nodeId, t.status] as const] : [])))
  // Al crear se pueden elegir varios capítulos; al editar, uno (`selection.chapter`).
  const [chapters, setChapters] = useState<ReadonlySet<string>>(() => {
    if (selection.chapter) return new Set([selection.chapter])
    const course = notebooks.flatMap((n) => n.materials).find((m) => m.materialId === selection.material)
    const section = initial.section && course ? chapterGroups(course).find((g) => g.key === initial.section) : undefined
    return new Set(section?.chapters.map((c) => c.nodeId).filter((nodeId) => !taken.has(nodeId)))
  })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  const { id } = initial
  const notebook = notebooks.find((n) => n.id === selection.notebook)
  const material = notebook?.materials.find((m) => m.materialId === selection.material)
  const several = !id && chapters.size > 1
  const target = targetOfSelection(id ? selection : { ...selection, chapter: chapters.size === 1 ? [...chapters][0] : '' })
  const linked = targets.get(targetKey(target))

  /** `action` devuelve el mensaje que se muestra al terminar, si hace falta. */
  const run = async (action: () => Promise<string | void>) => {
    setBusy(true)
    setError(null)
    try {
      const message = await action()
      await onChanged(message ?? undefined)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    // Sin título, la tarea se llama como lo enlazado.
    const body = { title: title.trim() || (linked?.label ?? '').slice(0, 200), description, status, ...target }
    void run(async () => {
      if (id) await studioApi.updateTodo(id, body)
      else if (!several) await studioApi.createTodo(body)
      else {
        // En el orden de lectura, no en el que se marcaron.
        const nodeIds = material ? chapterGroups(material).flatMap((g) => g.chapters.map((c) => c.nodeId)).filter((x) => chapters.has(x)) : []
        const { created, skipped } = await studioApi.createChapterTodos({ nodeIds, status, description })
        const added = created === 1 ? 'Se agregó 1 tarea' : `Se agregaron ${created} tareas`
        const repeated = skipped === 1 ? '1 capítulo ya tenía' : `${skipped} capítulos ya tenían`
        return `${added} en ${TODO_COLUMNS[status].label}.${skipped ? ` ${repeated} una sin terminar.` : ''}`
      }
    })
  }

  const picker = (label: string, value: string, onChange: (value: string) => void, none: string, options: ReactNode, disabled = false) => (
    <Field label={label}>
      <select className={inputClass} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {options}
      </select>
    </Field>
  )

  return (
    <div ref={box} className="mb-6 scroll-mt-20">
      <Card className="p-4 sm:p-6">
        <form onSubmit={submit} className="space-y-4">
          <h2 className="font-semibold">{id ? 'Editar tarea' : 'Nueva tarea'}</h2>
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field label="Qué hay que hacer" hint={several ? 'Se crea una tarea por capítulo, con su nombre.' : linked ? 'Si lo dejas vacío, se llama como lo que enlaces.' : undefined}>
              <input
                autoFocus
                className={inputClass}
                value={several ? '' : title}
                disabled={several}
                maxLength={200}
                required={!linked}
                placeholder={several ? `${chapters.size} capítulos` : (linked?.label ?? 'Repasar los apuntes')}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field label="Estado">
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as TodoStatus)}>
                {TODO_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TODO_COLUMNS[s].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-xs text-slate-500">Opcional: a qué cuaderno, material o capítulo se refiere</legend>
            {picker(
              'Cuaderno',
              selection.notebook,
              (v) => {
                setSelection({ notebook: v, material: '', chapter: '' })
                setChapters(new Set())
              },
              'Ninguno',
              notebooks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              )),
            )}
            {picker(
              'Material',
              selection.material,
              (v) => {
                setSelection((s) => ({ ...s, material: v, chapter: '' }))
                setChapters(new Set())
              },
              'Todo el cuaderno',
              <>
                {notebook?.materials.map((m) => (
                  <option key={m.materialId} value={m.materialId}>
                    {m.title}
                  </option>
                ))}
                {notebook?.planned.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} (planificado)
                  </option>
                ))}
              </>,
              !notebook,
            )}
            {id &&
              picker(
              'Capítulo',
              selection.chapter,
              (v) => setSelection((s) => ({ ...s, chapter: v })),
              'Todo el material',
              material &&
                chaptersOf(material).map((c) => (
                  <option key={c.nodeId} value={c.nodeId}>
                    {chapterLabel(c)}
                  </option>
                )),
              !material,
            )}
          </fieldset>
          {!id && material && <ChapterChecklist key={material.materialId} course={material} chosen={chapters} taken={taken} onChange={setChapters} />}
          <Field label="Detalle (opcional)">
            <textarea className={inputClass} rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? 'Guardando…' : several ? `Crear ${chapters.size} tareas` : 'Guardar'}
            </button>
            <button type="button" disabled={busy} className={secondaryButton} onClick={onClose}>
              Cancelar
            </button>
            {id && (
              <button
                type="button"
                disabled={busy}
                className={`${dangerButton} ml-auto`}
                onClick={() => (confirmDelete ? void run(() => studioApi.deleteTodo(id)) : setConfirmDelete(true))}
              >
                {confirmDelete ? '¿Borrar? Pulsa otra vez' : 'Borrar'}
              </button>
            )}
          </div>
        </form>
      </Card>
    </div>
  )
}

/**
 * Los capítulos del material por sección, para agregar varios a la vez. Los que ya tienen una tarea
 * sin terminar no se pueden marcar (salvo el que ya venía elegido desde su página).
 */
function ChapterChecklist({
  course,
  chosen,
  taken,
  onChange,
}: {
  course: Course
  chosen: ReadonlySet<string>
  taken: Map<string, TodoStatus>
  onChange: (chosen: ReadonlySet<string>) => void
}) {
  const groups = chapterGroups(course)
  // Se abren las secciones con algo marcado al llegar; después las maneja la persona.
  const [opened] = useState(() => new Set(groups.filter((g) => groups.length === 1 || g.chapters.some((c) => chosen.has(c.nodeId))).map((g) => g.key)))
  const free = (g: (typeof groups)[number]) => g.chapters.map((c) => c.nodeId).filter((x) => !taken.has(x))
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(chosen)
    for (const x of ids) {
      if (on) next.add(x)
      else next.delete(x)
    }
    onChange(next)
  }
  const everyFree = groups.flatMap(free)

  if (groups.length === 0) return <p className="text-sm text-slate-500">Este material todavía no tiene capítulos.</p>
  return (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">Capítulos</legend>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {chosen.size === 0 ? 'Sin marcar ninguno, la tarea es sobre todo el material.' : chosen.size === 1 ? '1 capítulo elegido.' : `${chosen.size} capítulos elegidos: una tarea para cada uno.`}
        </span>
        <span className="flex gap-1">
          <button type="button" className={smallButton} disabled={everyFree.length === 0} onClick={() => toggle(everyFree, true)}>
            Marcar todos
          </button>
          <button type="button" className={smallButton} disabled={chosen.size === 0} onClick={() => onChange(new Set())}>
            Quitar todos
          </button>
        </span>
      </div>
      <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
        {groups.map((g) => {
          const ids = free(g)
          const marked = g.chapters.filter((c) => chosen.has(c.nodeId)).length
          const all = ids.length > 0 && ids.every((x) => chosen.has(x))
          return (
            <div key={g.key} className="flex items-start gap-2 border-b border-slate-100 px-3 py-2 last:border-b-0 dark:border-slate-800">
              <input
                type="checkbox"
                className="mt-1"
                aria-label={`Todos los de ${g.title}`}
                checked={all}
                disabled={ids.length === 0}
                ref={(el) => {
                  if (el) el.indeterminate = marked > 0 && !all
                }}
                onChange={() => toggle(all ? g.chapters.map((c) => c.nodeId) : ids, !all)}
              />
              <details open={opened.has(g.key)} className="min-w-0 flex-1">
                <summary className="cursor-pointer font-medium">
                  {g.title}{' '}
                  <span className="font-normal text-slate-500">
                    ({marked > 0 ? `${marked} de ` : ''}
                    {g.chapters.length})
                  </span>
                </summary>
                <ul className="mt-1 space-y-1">
                  {g.chapters.map((c) => {
                    const status = taken.get(c.nodeId)
                    const checked = chosen.has(c.nodeId)
                    return (
                      <li key={c.nodeId}>
                        <label className={`flex items-start gap-2 ${status && !checked ? 'text-slate-400' : ''}`}>
                          <input type="checkbox" className="mt-1" checked={checked} disabled={!!status && !checked} onChange={() => toggle([c.nodeId], !checked)} />
                          <span>
                            {chapterLabel(c)}
                            {status && <span className="ml-2 text-xs text-slate-500">ya está en {TODO_COLUMNS[status].label}</span>}
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </details>
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}
