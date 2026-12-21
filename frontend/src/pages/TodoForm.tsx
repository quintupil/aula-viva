import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Card } from '../components/ui'
import { notebooks } from '../content'
import { errorMessage, studioApi, TODO_STATUSES, type TodoStatus } from '../studio/api'
import { chapterLabel, chaptersOf, targetKey, TODO_COLUMNS, type TodoTarget, type TodoTargetIds } from '../studio/todos'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton } from '../studio/ui'

/** `id` null: tarea nueva. */
export interface TodoFormState {
  id: string | null
  title: string
  description: string
  status: TodoStatus
  target: TodoTargetIds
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
  onClose,
  onChanged,
}: {
  initial: TodoFormState
  targets: Map<string, TodoTarget>
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description)
  const [status, setStatus] = useState(initial.status)
  const [selection, setSelection] = useState(() => selectionOf(initial.target))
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
  const target = targetOfSelection(selection)
  const linked = targets.get(targetKey(target))

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      await onChanged()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    // Sin título, la tarea se llama como lo enlazado.
    const body = { title: title.trim() || (linked?.label ?? '').slice(0, 200), description, status, ...target }
    void run(() => (id ? studioApi.updateTodo(id, body) : studioApi.createTodo(body)))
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
            <Field label="Qué hay que hacer" hint={linked ? 'Si lo dejas vacío, se llama como lo que enlaces.' : undefined}>
              <input
                autoFocus
                className={inputClass}
                value={title}
                maxLength={200}
                required={!linked}
                placeholder={linked?.label ?? 'Repasar los apuntes'}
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
              (v) => setSelection({ notebook: v, material: '', chapter: '' }),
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
              (v) => setSelection((s) => ({ ...s, material: v, chapter: '' })),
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
            {picker(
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
          <Field label="Detalle (opcional)">
            <textarea className={inputClass} rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? 'Guardando…' : 'Guardar'}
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
