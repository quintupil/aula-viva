import { type FormEvent, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import { coursePath, findCourseIn, findPlatform, platformPath, reloadCatalog, useCatalogVersion } from '../../content'
import { errorMessage, NOTEBOOK_STATUS_LABELS, type NotebookForm, type NotebookStatus, studioApi } from '../../studio/api'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton } from '../../studio/ui'

const EMPTY: NotebookForm = {
  title: '',
  shortName: '',
  categorySlug: '',
  status: 'in_progress',
  startDate: new Date().toISOString().slice(0, 10),
  repoUrl: '',
  courseUrl: '',
}

/** Crear un curso (`/cursos/:plataforma/nuevo`) o editar uno (`/cursos/:plataforma/:id/editar`). */
export function NotebookFormPage() {
  const { plataformaId, cursoId } = useParams()
  useCatalogVersion()
  const navigate = useNavigate()
  const platform = findPlatform(plataformaId)
  const course = cursoId ? findCourseIn(plataformaId, cursoId) : undefined
  const editing = cursoId !== undefined

  const [form, setForm] = useState<NotebookForm>(EMPTY)
  const [loaded, setLoaded] = useState(!editing)
  const [status, setStatus] = useState<{ kind: 'idle' | 'saving' | 'error'; message?: string }>({ kind: 'idle' })
  const [newCategory, setNewCategory] = useState<string | null>(null)
  // Borrar exige escribir el código del curso (null: confirmación cerrada).
  const [confirmCode, setConfirmCode] = useState<string | null>(null)

  // Al editar, los valores vienen de la base (el catálogo no trae la URL del curso ni el estado como enum).
  useEffect(() => {
    if (!course) return
    let active = true
    studioApi
      .outline(course.notebookId)
      .then(({ notebook }) => {
        if (!active) return
        setForm({
          title: notebook.title,
          categorySlug: notebook.categorySlug ?? '',
          status: notebook.status,
          startDate: notebook.startDate ?? '',
          repoUrl: notebook.repoUrl ?? '',
          courseUrl: notebook.courseUrl ?? '',
        })
        setLoaded(true)
      })
      .catch((error: unknown) => active && setStatus({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [course])

  if (!platform || (editing && !course)) return <NotFound what={editing ? 'Cuaderno' : 'Plataforma'} />

  const set = (key: keyof NotebookForm) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const addCategory = async () => {
    if (!newCategory?.trim()) return
    try {
      const created = await studioApi.createCategory(newCategory.trim())
      await reloadCatalog()
      setForm((f) => ({ ...f, categorySlug: created.slug }))
      setNewCategory(null)
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setStatus({ kind: 'saving' })
    try {
      if (course) {
        const { shortName: _ignored, ...changes } = form
        await studioApi.updateNotebook(course.notebookId, changes)
        await reloadCatalog()
        navigate(coursePath(course))
      } else {
        const created = await studioApi.createNotebook(form)
        await reloadCatalog()
        navigate(`${platformPath(platform.slug)}/${created.code}/estructura`)
      }
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  const remove = async () => {
    if (!course || confirmCode !== course.id) return
    try {
      await studioApi.deleteNotebook(course.notebookId)
      await reloadCatalog()
      navigate(platformPath(platform.slug))
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          { label: platform.name, to: platformPath(platform.slug) },
          ...(course ? [{ label: course.title, to: coursePath(course) }, { label: 'Editar' }] : [{ label: 'Nuevo curso de Udemy' }]),
        ]}
      />
      <h1 className="mb-6 text-2xl font-bold tracking-tight">{course ? `Editar «${course.title}»` : 'Nuevo curso de Udemy'}</h1>
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        {course ? 'Cuaderno de tipo curso de Udemy.' : 'Crea un cuaderno de tipo curso de Udemy: se organiza en secciones y capítulos, con una transcripción por capítulo.'}
      </p>

      {!loaded ? (
        status.kind === 'error' ? <Notice kind="error">{status.message}</Notice> : <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <Card className="p-5">
          <form onSubmit={(e) => void submit(e)} className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre *" wide>
              <input required minLength={2} maxLength={200} value={form.title} onChange={set('title')} className={inputClass} placeholder="Docker y Kubernetes: guía práctica" />
            </Field>
            {!course && (
              <Field label="Nombre corto *" hint="Forma el código del cuaderno: UD-003-docker-k8s.">
                <input required minLength={2} maxLength={60} value={form.shortName} onChange={set('shortName')} className={inputClass} placeholder="docker-k8s" />
              </Field>
            )}
            <Field label="Categoría *">
              {newCategory === null ? (
                <span className="flex gap-2">
                  <select required value={form.categorySlug} onChange={set('categorySlug')} className={inputClass}>
                    <option value="">— Elige —</option>
                    {platform.categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={secondaryButton} onClick={() => setNewCategory('')} title="Crear categoría">
                    +
                  </button>
                </span>
              ) : (
                <span className="flex gap-2">
                  <input autoFocus value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className={inputClass} placeholder="Nombre de la categoría" />
                  <button type="button" className={secondaryButton} onClick={() => void addCategory()}>
                    Crear
                  </button>
                  <button type="button" className={secondaryButton} onClick={() => setNewCategory(null)}>
                    ✕
                  </button>
                </span>
              )}
            </Field>
            <Field label="Estado">
              <select value={form.status} onChange={set('status')} className={inputClass}>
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
            <Field label="URL del curso en Udemy">
              <input type="url" value={form.courseUrl} onChange={set('courseUrl')} className={inputClass} placeholder="https://www.udemy.com/course/..." />
            </Field>
            <Field label="Repositorio de código" wide>
              <input type="url" value={form.repoUrl} onChange={set('repoUrl')} className={inputClass} placeholder="https://github.com/..." />
            </Field>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button type="submit" disabled={status.kind === 'saving'} className={primaryButton}>
                {course ? 'Guardar cambios' : 'Crear cuaderno'}
              </button>
              <button type="button" className={secondaryButton} onClick={() => navigate(-1)}>
                Cancelar
              </button>
              {course && confirmCode === null && (
                <button type="button" className={`${dangerButton} ml-auto`} onClick={() => setConfirmCode('')}>
                  Borrar cuaderno
                </button>
              )}
            </div>
            {course && confirmCode !== null && (
              <div className="space-y-2 rounded-lg border border-rose-300 p-3 sm:col-span-2 dark:border-rose-800">
                <p className="text-sm">
                  Se borrará «{course.title}» con toda su estructura, transcripciones y síntesis. <b>No se puede deshacer.</b> Escribe{' '}
                  <code className="font-mono">{course.id}</code> para confirmar.
                </p>
                <span className="flex gap-2">
                  <input value={confirmCode} onChange={(e) => setConfirmCode(e.target.value)} className={inputClass} aria-label="Código del cuaderno" />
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
