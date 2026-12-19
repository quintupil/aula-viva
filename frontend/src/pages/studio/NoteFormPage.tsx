import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import { coursePath, findCourseIn, notebookOf, notebookPath, reloadCatalog, useCatalogVersion } from '../../content'
import { errorMessage } from '../../studio/api'
import { clearDraft } from '../../studio/drafts'
import { materialDocs, PERSONAL, type PersonalKind } from '../../studio/personal'
import { dangerButton, Notice, secondaryButton } from '../../studio/ui'
import { MarkdownEditor } from './MarkdownEditor'

/**
 * Crear o editar una nota o un laboratorio de un material, en Markdown. El título es el primer
 * `# ` (la misma regla que los archivos de `notas/`). Rutas: `.../notas/nueva`,
 * `.../notas/:notaId/editar`, `.../laboratorios/nuevo` y `.../laboratorios/:labId/editar`.
 */
export function NoteFormPage({ kind }: { kind: PersonalKind }) {
  useCatalogVersion()
  const { plataformaId, cursoId, notaId, labId } = useParams()
  const navigate = useNavigate()
  const text = PERSONAL[kind]
  const api = materialDocs(kind)
  const slug = notaId ?? labId
  const course = findCourseIn(plataformaId, cursoId)
  const doc = slug && course ? text.of(course).find((n) => n.slug === slug) : undefined
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!course || (slug && !doc)) {
    return <NotFound what={text.name} up={course ? { to: coursePath(course), label: `Ir a ${course.title}` } : undefined} />
  }
  const notebook = notebookOf(course)
  const base = coursePath(course)
  const draftKey = `material:${course.materialId}:${kind}:${doc?.slug ?? ''}`

  const remove = async () => {
    if (!doc) return
    setBusy(true)
    setError(null)
    try {
      await api.remove(course.materialId, doc.slug)
      clearDraft(draftKey)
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
          ...(doc ? [{ label: doc.title, to: `${base}/${text.segment}/${doc.slug}` }, { label: 'Editar' }] : [{ label: text.createTitle }]),
        ]}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{doc ? `Editar ${text.one}` : text.createTitle}</h1>
        {doc &&
          (confirmDelete ? (
            <span className="flex items-center gap-2 text-sm">
              ¿Borrar «{doc.title}»?
              <button type="button" disabled={busy} className={dangerButton} onClick={() => void remove()}>
                Sí, borrar
              </button>
              <button type="button" className={secondaryButton} onClick={() => setConfirmDelete(false)}>
                No
              </button>
            </span>
          ) : (
            <button type="button" className={dangerButton} onClick={() => setConfirmDelete(true)}>
              Borrar {text.one}
            </button>
          ))}
      </div>
      {error && (
        <div className="mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <Card className="p-4 sm:p-6">
        <MarkdownEditor
          key={draftKey}
          initial={doc?.markdown ?? text.template}
          courseId={course.id}
          scope={{ material: course.materialId }}
          draftKey={draftKey}
          ariaLabel={`Contenido (${text.one}) en Markdown`}
          hint={`La primera línea que empieza con «# » es el título${doc ? '; su dirección no cambia.' : ' y forma su dirección.'}`}
          maxLength={200_000}
          onSave={(contentMd) => (doc ? api.update(course.materialId, doc.slug, contentMd) : api.create(course.materialId, contentMd))}
          onSaved={async ({ slug: savedSlug }) => {
            await reloadCatalog()
            navigate(`${base}/${text.segment}/${savedSlug}`)
          }}
          onCancel={() => navigate(doc ? `${base}/${text.segment}/${doc.slug}` : base)}
        />
      </Card>
    </div>
  )
}
