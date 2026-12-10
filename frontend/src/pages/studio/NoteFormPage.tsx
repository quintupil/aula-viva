import { type FormEvent, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Markdown } from '../../components/Markdown'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import { coursePath, findCourseIn, notebookOf, notebookPath, reloadCatalog, useCatalogVersion } from '../../content'
import { errorMessage, studioApi } from '../../studio/api'
import { dangerButton, inputClass, Notice, primaryButton, secondaryButton } from '../../studio/ui'

const NEW_NOTE = '# Título de la nota\n\n'

/**
 * Crear o editar una nota de un material, en Markdown. El título es el primer `# `
 * (la misma regla que los archivos de `notas/`). Rutas: `.../notas/nueva` y `.../notas/:notaId/editar`.
 */
export function NoteFormPage() {
  useCatalogVersion()
  const { plataformaId, cursoId, notaId } = useParams()
  const navigate = useNavigate()
  const course = findCourseIn(plataformaId, cursoId)
  const note = notaId ? course?.notes.find((n) => n.slug === notaId) : undefined
  const [markdown, setMarkdown] = useState(note?.markdown ?? NEW_NOTE)
  const [preview, setPreview] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!course || (notaId && !note)) return <NotFound what="Nota" up={course ? { to: coursePath(course), label: `Ir a ${course.title}` } : undefined} />
  const notebook = notebookOf(course)
  const base = coursePath(course)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const saved = note
        ? await studioApi.updateNote(course.materialId, note.slug, markdown)
        : await studioApi.createNote(course.materialId, markdown)
      await reloadCatalog()
      navigate(`${base}/notas/${saved.slug}`)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!note) return
    setBusy(true)
    setError(null)
    try {
      await studioApi.deleteNote(course.materialId, note.slug)
      await reloadCatalog()
      navigate(base)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          ...(notebook ? [{ label: notebook.title, to: notebookPath(notebook) }] : []),
          { label: course.title, to: base },
          ...(note ? [{ label: note.title, to: `${base}/notas/${note.slug}` }, { label: 'Editar' }] : [{ label: 'Nueva nota' }]),
        ]}
      />
      <h1 className="mb-4 text-2xl font-bold">{note ? 'Editar nota' : 'Nueva nota'}</h1>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <div className="flex gap-2 text-sm">
          <button type="button" className={preview ? secondaryButton : `${secondaryButton} bg-slate-100 dark:bg-slate-800`} onClick={() => setPreview(false)}>
            Escribir
          </button>
          <button type="button" className={preview ? `${secondaryButton} bg-slate-100 dark:bg-slate-800` : secondaryButton} onClick={() => setPreview(true)}>
            Vista previa
          </button>
        </div>
        {preview ? (
          <Card className="min-h-[24rem] p-6 sm:p-10">
            <Markdown markdown={markdown} courseId={course.id} />
          </Card>
        ) : (
          <textarea
            autoFocus
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            rows={24}
            maxLength={200_000}
            spellCheck
            aria-label="Contenido de la nota en Markdown"
            className={`${inputClass} font-mono`}
          />
        )}
        <p className="text-xs text-slate-500">
          Markdown. La primera línea que empieza con «# » es el título de la nota{note ? '; su dirección no cambia.' : ' y forma su dirección.'}
        </p>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy} className={primaryButton}>
            Guardar
          </button>
          <button type="button" className={secondaryButton} onClick={() => navigate(note ? `${base}/notas/${note.slug}` : base)}>
            Cancelar
          </button>
          {note &&
            (confirmDelete ? (
              <span className="ml-auto flex items-center gap-2 text-sm">
                ¿Borrar «{note.title}»?
                <button type="button" disabled={busy} className={dangerButton} onClick={() => void remove()}>
                  Sí, borrar
                </button>
                <button type="button" className={secondaryButton} onClick={() => setConfirmDelete(false)}>
                  No
                </button>
              </span>
            ) : (
              <button type="button" className={`${dangerButton} ml-auto`} onClick={() => setConfirmDelete(true)}>
                Borrar nota
              </button>
            ))}
        </div>
      </form>
    </div>
  )
}
