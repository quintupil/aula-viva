import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Breadcrumbs, Card, EmptyState, NotFound, StatusBadge } from '../../components/ui'
import {
  categoryName,
  coursePath,
  findNotebook,
  findTemplate,
  type Notebook,
  notebookPath,
  reloadCatalog,
  ROADMAP_PATH,
  templates,
  useCatalogVersion,
} from '../../content'
import { errorMessage, studioApi } from '../../studio/api'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton } from '../../studio/ui'
import { CategoryPicker } from './MaterialFormPage'
import { StartMaterial } from './StartMaterial'

interface NotebookFields {
  title: string
  categorySlug: string
  description: string
}

function NotebookFormCard({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: NotebookFields
  submitLabel: string
  onSubmit: (values: NotebookFields) => Promise<void>
  onCancel: () => void
}) {
  const [values, setValues] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await onSubmit(values)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }
  return (
    <Card className="p-5">
      <form onSubmit={(e) => void submit(e)} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre *" hint="El tema que estudias: «AWS», «Claude Code», «Arquitectura limpia».">
          <input
            required
            minLength={2}
            maxLength={200}
            autoFocus
            value={values.title}
            onChange={(e) => setValues({ ...values, title: e.target.value })}
            className={inputClass}
          />
        </Field>
        <Field label="Categoría">
          <CategoryPicker value={values.categorySlug} onChange={(slug) => setValues({ ...values, categorySlug: slug })} onError={setError} />
        </Field>
        <Field label="Descripción" wide>
          <textarea
            rows={3}
            maxLength={2000}
            value={values.description}
            onChange={(e) => setValues({ ...values, description: e.target.value })}
            className={inputClass}
          />
        </Field>
        <span className="flex gap-2 sm:col-span-2">
          <button type="submit" disabled={saving} className={primaryButton}>
            {submitLabel}
          </button>
          <button type="button" className={secondaryButton} onClick={onCancel}>
            Cancelar
          </button>
        </span>
        {error && (
          <div className="sm:col-span-2">
            <Notice kind="error">{error}</Notice>
          </div>
        )}
      </form>
    </Card>
  )
}

/** Cuaderno nuevo (`/cuadernos/nuevo`). */
export function NewNotebookPage() {
  const navigate = useNavigate()
  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Nuevo cuaderno' }]} />
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Nuevo cuaderno</h1>
      <NotebookFormCard
        initial={{ title: '', categorySlug: '', description: '' }}
        submitLabel="Crear cuaderno"
        onCancel={() => navigate(-1)}
        onSubmit={async (values) => {
          const created = await studioApi.createNotebook({
            title: values.title,
            categorySlug: values.categorySlug || undefined,
            description: values.description,
          })
          await reloadCatalog()
          navigate(notebookPath(created))
        }}
      />
    </div>
  )
}

/** Ficha del cuaderno (`/cuadernos/:cuadernoId`): sus materiales y «+ Agregar material». */
export function NotebookPage() {
  const { cuadernoId } = useParams()
  useCatalogVersion()
  const navigate = useNavigate()
  const notebook = findNotebook(cuadernoId)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!notebook) return <NotFound what="Cuaderno" />

  const remove = async () => {
    try {
      await studioApi.deleteNotebook(notebook.id)
      await reloadCatalog()
      navigate('/')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: notebook.title }]} />
      {editing ? (
        <NotebookFormCard
          initial={{ title: notebook.title, categorySlug: notebook.categorySlug ?? '', description: notebook.description ?? '' }}
          submitLabel="Guardar cambios"
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            await studioApi.updateNotebook(notebook.id, {
              title: values.title,
              categorySlug: values.categorySlug || null,
              description: values.description,
            })
            await reloadCatalog()
            setEditing(false)
          }}
        />
      ) : (
        <header className="mb-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">📓 {notebook.title}</h1>
              <p className="mt-1 text-sm text-slate-500">
                {categoryName(notebook.categorySlug)} · {notebook.materials.length} material(es)
                {notebook.planned.length > 0 && ` · ${notebook.planned.length} planificado(s)`}
              </p>
            </div>
            <span className="flex gap-2">
              <button type="button" className={secondaryButton} onClick={() => setEditing(true)}>
                Editar cuaderno
              </button>
              {confirm === null && (
                <button type="button" className={dangerButton} onClick={() => setConfirm('')}>
                  Borrar
                </button>
              )}
            </span>
          </div>
          {notebook.description && <p className="mt-3 whitespace-pre-line text-slate-700 dark:text-slate-300">{notebook.description}</p>}
          {confirm !== null && (
            <div className="mt-4 space-y-2 rounded-lg border border-rose-300 p-3 dark:border-rose-800">
              <p className="text-sm">
                Se borrará el cuaderno con <b>todos sus materiales</b> ({notebook.materials.length + notebook.planned.length}, también los planificados del
                roadmap), su estructura, transcripciones y síntesis.{' '}
                <b>No se puede deshacer.</b> Escribe <code className="font-mono">{notebook.slug}</code> para confirmar.
              </p>
              <span className="flex gap-2">
                <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} aria-label="Identificador del cuaderno" />
                <button type="button" disabled={confirm !== notebook.slug} className={dangerButton} onClick={() => void remove()}>
                  Borrar definitivamente
                </button>
                <button type="button" className={secondaryButton} onClick={() => setConfirm(null)}>
                  Cancelar
                </button>
              </span>
            </div>
          )}
          {error && (
            <div className="mt-4">
              <Notice kind="error">{error}</Notice>
            </div>
          )}
        </header>
      )}

      <section className="mt-8">
        <h2 className="mb-4 text-lg font-semibold">Materiales</h2>
        {notebook.materials.length === 0 ? (
          <EmptyState>Este cuaderno aún no tiene materiales. Agrega un curso, un libro o una documentación.</EmptyState>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {notebook.materials.map((course) => (
              <Card key={course.id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <Link to={coursePath(course)} className="font-semibold hover:text-indigo-600 dark:hover:text-indigo-400">
                    {findTemplate(course.platformSlug)?.icon} {course.title}
                  </Link>
                  <StatusBadge status={course.status} />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {findTemplate(course.platformSlug)?.name} · <span className="font-mono">{course.id}</span>
                </p>
                <p className="mt-3 flex gap-3 text-sm">
                  <Link to={`${coursePath(course)}/estructura`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                    Estructura
                  </Link>
                  <Link to={`${coursePath(course)}/editar`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                    Editar
                  </Link>
                </p>
              </Card>
            ))}
          </div>
        )}
        <AddMaterial notebook={notebook} />
      </section>

      <Planned notebook={notebook} />
    </div>
  )
}

/** Materiales planificados del cuaderno (en el roadmap, sin código todavía). */
function Planned({ notebook }: { notebook: Notebook }) {
  return (
    <section className="mt-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Planificados</h2>
        <Link to={`${ROADMAP_PATH}?cuaderno=${notebook.id}`} className={secondaryButton}>
          + Planificar material
        </Link>
      </div>
      {notebook.planned.length === 0 ? (
        <p className="text-sm text-slate-500">Nada planificado en este cuaderno. Lo que agregues al roadmap aquí se empieza con «▶ Empezar».</p>
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {notebook.planned.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">
                    {findTemplate(p.templateKey)?.icon} {p.title}
                  </span>
                  <span className="ml-2 text-xs text-slate-500">
                    {findTemplate(p.templateKey)?.name}
                    {p.priority && ` · prioridad ${p.priority}`}
                  </span>
                  {p.url && (
                    <a href={p.url} target="_blank" rel="noreferrer" className="ml-2 text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                      Abrir ↗
                    </a>
                  )}
                </span>
                <StartMaterial materialId={p.id} templateKey={p.templateKey} defaultShortName={p.shortTitle || p.title} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}

/** Botones para agregar un material de cada plantilla. */
function AddMaterial({ notebook }: { notebook: Notebook }) {
  return (
    <div className="mt-6">
      <h3 className="mb-2 text-sm font-semibold text-slate-600 dark:text-slate-300">+ Agregar material</h3>
      <div className="flex flex-wrap gap-2">
        {templates.map((t) => (
          <Link
            key={t.key}
            to={`${notebookPath(notebook)}/nuevo?plantilla=${t.key}`}
            className={secondaryButton}
            title={t.description ?? undefined}
          >
            {t.icon} {t.name}
          </Link>
        ))}
        <Link to="/plantillas" className="px-2 py-1.5 text-sm text-slate-500 hover:underline">
          Gestionar plantillas…
        </Link>
      </div>
    </div>
  )
}
