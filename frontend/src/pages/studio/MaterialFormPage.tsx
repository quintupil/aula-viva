import { type FormEvent, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import {
  categories,
  coursePath,
  findCourse,
  findNotebook,
  findTemplate,
  notebookPath,
  notebooks,
  reloadCatalog,
  templates,
  useCatalogVersion,
} from '../../content'
import {
  errorMessage,
  type MaterialForm,
  NOTEBOOK_STATUS_LABELS,
  type NotebookStatus,
  studioApi,
  type TemplateField,
} from '../../studio/api'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton } from '../../studio/ui'

const today = () => new Date().toISOString().slice(0, 10)

/** Selector de categoría con «+» para crear una nueva ahí mismo. */
export function CategoryPicker({ value, onChange, onError }: { value: string; onChange: (slug: string) => void; onError: (m: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const create = async () => {
    if (!draft?.trim()) return
    try {
      const created = await studioApi.createCategory(draft.trim())
      await reloadCatalog()
      onChange(created.slug)
      setDraft(null)
    } catch (error) {
      onError(errorMessage(error))
    }
  }
  if (draft !== null) {
    return (
      <span className="flex gap-2">
        <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className={inputClass} placeholder="Nombre de la categoría" />
        <button type="button" className={secondaryButton} onClick={() => void create()}>
          Crear
        </button>
        <button type="button" className={secondaryButton} onClick={() => setDraft(null)} aria-label="Cancelar">
          ✕
        </button>
      </span>
    )
  }
  return (
    <span className="flex gap-2">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">Sin categoría</option>
        {categories.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
      <button type="button" className={secondaryButton} onClick={() => setDraft('')} title="Crear categoría">
        +
      </button>
    </span>
  )
}

/** Campo de la ficha según su tipo en la plantilla. */
function TemplateFieldInput({ field, value, onChange }: { field: TemplateField; value: string; onChange: (v: string) => void }) {
  const type = field.type === 'text' ? 'text' : field.type
  return (
    <Field label={`${field.label}${field.required ? ' *' : ''}`}>
      <input
        type={type}
        required={field.required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
        placeholder={field.type === 'url' ? 'https://…' : undefined}
      />
    </Field>
  )
}

/**
 * Crear un material (`/cursos/:plataforma/nuevo`, `/cuadernos/:cuaderno/nuevo?plantilla=`) o
 * editarlo (`/cursos/:plataforma/:id/editar`). Los campos de la ficha salen de su plantilla.
 */
export function MaterialFormPage() {
  const { plataformaId, cursoId, cuadernoId } = useParams()
  const [params] = useSearchParams()
  useCatalogVersion()
  const navigate = useNavigate()
  const course = cursoId ? findCourse(cursoId) : undefined
  const editing = cursoId !== undefined
  const fixedNotebook = cuadernoId ? findNotebook(cuadernoId) : undefined

  const [form, setForm] = useState<MaterialForm>(() => ({
    templateKey: params.get('plantilla') ?? plataformaId ?? 'udemy',
    notebookId: fixedNotebook?.id ?? params.get('cuaderno') ?? '',
    notebookTitle: '',
    categorySlug: '',
    title: '',
    shortName: '',
    status: 'in_progress',
    startDate: today(),
    repoUrl: '',
    fields: {},
  }))
  const [loaded, setLoaded] = useState(!editing)
  const [status, setStatus] = useState<{ kind: 'idle' | 'saving' | 'error'; message?: string }>({ kind: 'idle' })
  const [confirmCode, setConfirmCode] = useState<string | null>(null)
  const materialId = course?.materialId

  // Al editar, los valores vienen de la base (el catálogo no trae los campos de la plantilla).
  useEffect(() => {
    if (!materialId) return
    let active = true
    studioApi
      .outline(materialId)
      .then(({ material }) => {
        if (!active) return
        setForm((f) => ({
          ...f,
          templateKey: material.templateKey,
          notebookId: material.notebookId,
          title: material.title,
          status: material.status,
          startDate: material.startDate ?? '',
          repoUrl: material.repoUrl ?? '',
          fields: Object.fromEntries(Object.entries(material.fields).map(([k, v]) => [k, String(v)])),
        }))
        setLoaded(true)
      })
      .catch((error: unknown) => active && setStatus({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [materialId])

  const template = findTemplate(form.templateKey)
  if ((editing && !course) || (cuadernoId && !fixedNotebook)) return <NotFound what={editing ? 'Material' : 'Cuaderno'} />

  const set = (key: 'title' | 'shortName' | 'startDate' | 'repoUrl' | 'notebookTitle') => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))
  const setField = (key: string) => (value: string) => setForm((f) => ({ ...f, fields: { ...f.fields, [key]: value } }))
  const fail = (message: string) => setStatus({ kind: 'error', message })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setStatus({ kind: 'saving' })
    // Solo los campos de la plantilla elegida (al cambiar de plantilla quedan restos).
    const fields = Object.fromEntries((template?.fields ?? []).map((f) => [f.key, form.fields[f.key] ?? '']))
    try {
      if (course) {
        const saved = await studioApi.updateMaterial(course.materialId, {
          title: form.title,
          status: form.status,
          startDate: form.startDate,
          repoUrl: form.repoUrl,
          fields,
          notebookId: form.notebookId,
        })
        await reloadCatalog()
        navigate(coursePath({ ...course, id: saved.code }))
      } else {
        const created = await studioApi.createMaterial({ ...form, fields })
        await reloadCatalog()
        navigate(`/cursos/${form.templateKey}/${created.code}/estructura`)
      }
    } catch (error) {
      fail(errorMessage(error))
    }
  }

  const remove = async () => {
    if (!course || confirmCode !== course.id) return
    try {
      await studioApi.deleteMaterial(course.materialId)
      await reloadCatalog()
      const notebook = notebooks.find((n) => n.id === course.notebookId)
      navigate(notebook ? notebookPath(notebook) : '/')
    } catch (error) {
      fail(errorMessage(error))
    }
  }

  const heading = course
    ? `Editar «${course.title}»`
    : form.templateKey === 'udemy'
      ? 'Nuevo curso de Udemy'
      : `Nuevo material: ${template?.name ?? form.templateKey}`
  const notebook = notebooks.find((n) => n.id === form.notebookId)

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          ...(notebook ? [{ label: notebook.title, to: notebookPath(notebook) }] : []),
          ...(course ? [{ label: course.title, to: coursePath(course) }, { label: 'Editar' }] : [{ label: heading }]),
        ]}
      />
      <h1 className="text-2xl font-bold tracking-tight">{heading}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        {template
          ? `${template.icon ?? ''} ${template.name}: ${template.levels.map((l) => l.plural).join(' › ')}.`
          : 'Elige una plantilla.'}{' '}
        Un material pertenece a un cuaderno (el tema que estudias).
      </p>

      {!loaded ? (
        status.kind === 'error' ? <Notice kind="error">{status.message}</Notice> : <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <Card className="p-5">
          <form onSubmit={(e) => void submit(e)} className="grid gap-4 sm:grid-cols-2">
            {!course && (
              <Field label="Plantilla *" hint={template?.description ?? undefined}>
                <select value={form.templateKey} onChange={(e) => setForm((f) => ({ ...f, templateKey: e.target.value }))} className={inputClass}>
                  {templates.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.icon} {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={course ? 'Cuaderno (mover a otro)' : 'Cuaderno *'}>
              <select
                value={form.notebookId}
                disabled={!!fixedNotebook}
                onChange={(e) => setForm((f) => ({ ...f, notebookId: e.target.value }))}
                className={inputClass}
              >
                {!course && <option value="">➕ Nuevo cuaderno</option>}
                {notebooks.map((n) => (
                  <option key={n.id} value={n.id}>
                    📓 {n.title}
                  </option>
                ))}
              </select>
            </Field>
            {!course && !form.notebookId && (
              <>
                <Field label="Nombre del cuaderno" hint="Vacío: el mismo nombre del material.">
                  <input value={form.notebookTitle} onChange={set('notebookTitle')} maxLength={200} className={inputClass} placeholder="AWS" />
                </Field>
                <Field label="Categoría del cuaderno">
                  <CategoryPicker value={form.categorySlug} onChange={(slug) => setForm((f) => ({ ...f, categorySlug: slug }))} onError={fail} />
                </Field>
              </>
            )}
            <Field label="Título *" wide>
              <input required minLength={2} maxLength={200} value={form.title} onChange={set('title')} className={inputClass} />
            </Field>
            {!course && (
              <Field label="Nombre corto *" hint={`Forma el código: ${template?.codePrefix ?? 'XX'}-NNN-${form.shortName ? form.shortName.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'nombre-corto'}.`}>
                <input required minLength={2} maxLength={60} value={form.shortName} onChange={set('shortName')} className={inputClass} />
              </Field>
            )}
            <Field label="Estado">
              <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as NotebookStatus }))} className={inputClass}>
                {(Object.keys(NOTEBOOK_STATUS_LABELS) as NotebookStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {NOTEBOOK_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Inicio">
              <input type="date" value={form.startDate} onChange={set('startDate')} className={inputClass} />
            </Field>
            <Field label="Repositorio de código">
              <input type="url" value={form.repoUrl} onChange={set('repoUrl')} className={inputClass} placeholder="https://github.com/..." />
            </Field>
            {template?.fields.map((field) => (
              <TemplateFieldInput key={field.key} field={field} value={form.fields[field.key] ?? ''} onChange={setField(field.key)} />
            ))}
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button type="submit" disabled={status.kind === 'saving' || !template} className={primaryButton}>
                {course ? 'Guardar cambios' : 'Crear material'}
              </button>
              <button type="button" className={secondaryButton} onClick={() => navigate(-1)}>
                Cancelar
              </button>
              {course && confirmCode === null && (
                <button type="button" className={`${dangerButton} ml-auto`} onClick={() => setConfirmCode('')}>
                  Borrar material
                </button>
              )}
            </div>
            {course && confirmCode !== null && (
              <div className="space-y-2 rounded-lg border border-rose-300 p-3 sm:col-span-2 dark:border-rose-800">
                <p className="text-sm">
                  Se borrará «{course.title}» con toda su estructura, transcripciones y síntesis. El cuaderno queda. <b>No se puede deshacer.</b>{' '}
                  Escribe <code className="font-mono">{course.id}</code> para confirmar.
                </p>
                <span className="flex gap-2">
                  <input value={confirmCode} onChange={(e) => setConfirmCode(e.target.value)} className={inputClass} aria-label="Código del material" />
                  <button type="button" disabled={confirmCode !== course.id} className={dangerButton} onClick={() => void remove()}>
                    Borrar definitivamente
                  </button>
                  <button type="button" className={secondaryButton} onClick={() => setConfirmCode(null)}>
                    Cancelar
                  </button>
                </span>
              </div>
            )}
            {status.kind === 'error' && (
              <div className="sm:col-span-2">
                <Notice kind="error">{status.message}</Notice>
              </div>
            )}
          </form>
        </Card>
      )}
    </div>
  )
}
