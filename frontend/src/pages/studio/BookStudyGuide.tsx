import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Markdown } from '../../components/Markdown'
import { Card } from '../../components/ui'
import { type ChapterArtifact, studioApi } from '../../studio/api'

/**
 * La guía de estudio de un libro (fase 4, iteración 2) en la ficha del material: ficha, tesis y
 * mapa de la obra, para leerla antes de empezar. Plegada si ya se empezó a leer; no se muestra
 * mientras no exista.
 */
export function BookStudyGuide({ materialId, courseId, bookLink }: { materialId: string; courseId: string; bookLink: string }) {
  const [guide, setGuide] = useState<ChapterArtifact | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let active = true
    studioApi
      .book(materialId)
      .then((view) => active && setGuide(view.studyGuide.artifact))
      // Sin PDF o sin permiso, simplemente no hay guía que mostrar.
      .catch(() => active && setGuide(null))
    return () => {
      active = false
    }
  }, [materialId])

  if (!guide) return null
  return (
    <Card className="mb-10 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-2 text-left">
          <span className={`inline-block text-xs text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
            {'\u25B6\uFE0E'}
          </span>
          <span className="text-lg font-semibold">📘 Guía de estudio</span>
          {guide.reviewStatus === 'draft' && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              Borrador
            </span>
          )}
        </button>
        <span className="flex gap-3 text-sm">
          {guide.reviewStatus === 'draft' && (
            <Link to="/revision" className="text-indigo-600 hover:underline dark:text-indigo-400">
              Revisar
            </Link>
          )}
          <Link to={bookLink} className="text-indigo-600 hover:underline dark:text-indigo-400">
            Regenerar
          </Link>
        </span>
      </div>
      {open && (
        <div className="mt-4">
          <Markdown markdown={guide.contentMd} courseId={courseId} />
        </div>
      )}
    </Card>
  )
}
