import { useEffect, useState } from 'react'
import { Breadcrumbs, Card, EmptyState } from '../../components/ui'
import { Markdown } from '../../components/Markdown'
import { reloadCatalog } from '../../content'
import { errorMessage, type ReviewItem, type ReviewQuestionGroup, studioApi } from '../../studio/api'
import { dangerButton, inputClass, Notice, primaryButton, secondaryButton } from '../../studio/ui'
import { QuestionGroupCard } from './ReviewQuestions'

const KIND_LABELS: Record<string, string> = {
  summary: 'Síntesis',
  formatted_transcript: 'Transcripción formateada',
  note: 'Nota',
  overview: 'Ficha',
  guiding_questions: 'Preguntas guía',
  study_guide: 'Guía de estudio',
  formatted_text: 'Texto formateado',
  translation: 'Traducción',
  synthesis: 'Síntesis',
  digest: 'Resumen',
}

/**
 * Revisión (`/revision`): lo que generó un procesador queda en borrador hasta que lo apruebas
 * (tal cual o editado, lo que guarda una versión nueva) o lo descartas.
 */
export function ReviewPage() {
  const [items, setItems] = useState<ReviewItem[] | null>(null)
  const [groups, setGroups] = useState<ReviewQuestionGroup[]>([])
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([studioApi.review(), studioApi.reviewQuestions()])
      .then(([list, questions]) => {
        if (!active) return
        setItems(list)
        setGroups(questions)
      })
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [version])

  const act = async (action: () => Promise<unknown>, ok: string) => {
    try {
      await action()
      setFlash({ kind: 'ok', message: ok })
      setVersion((v) => v + 1)
      await reloadCatalog()
    } catch (error) {
      setFlash({ kind: 'error', message: errorMessage(error) })
    }
  }

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Revisión' }]} />
      <h1 className="text-2xl font-bold tracking-tight">Revisión</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        Síntesis, otros artefactos y preguntas de prueba en borrador. Al aprobar todos los artefactos de una transcripción, esta pasa a
        «Aprobado». Solo las preguntas aprobadas entran en las pruebas.
      </p>
      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}
      {items === null ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : items.length === 0 && groups.length === 0 ? (
        <EmptyState>No hay nada por revisar. Lo que procese Claude Code (fase 3) aparecerá aquí.</EmptyState>
      ) : (
        <div className="space-y-6">
          {items.map((item) => (
            <ReviewCard key={item.id} item={item} act={act} />
          ))}
          {groups.map((group) => (
            <QuestionGroupCard key={group.jobId ?? group.node?.id ?? group.createdAt} group={group} act={act} />
          ))}
        </div>
      )}
    </div>
  )
}

function ReviewCard({ item, act }: { item: ReviewItem; act: (action: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
        <div>
          <h2 className="font-semibold">
            {KIND_LABELS[item.kind] ?? item.kind}: {item.node ? `${item.node.number ?? ''}. ${item.node.title}` : item.title}
          </h2>
          <p className="text-xs text-slate-500">
            {item.material ? `${item.material.notebookTitle} › ${item.material.title}` : 'Cuaderno'} · versión {item.version} · generado por {item.generatedBy}
          </p>
          {(item.replaces?.generatedBy === 'user' || item.replaces?.generatedBy === 'original') && (
            <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
              ⚠ Al aprobarlo reemplaza la v{item.replaces.version}, {item.replaces.generatedBy === 'original' ? 'que pusiste desde el texto original' : 'que editaste a mano'}. Esa versión queda en el historial del capítulo.
            </p>
          )}
        </div>
        <span className="flex gap-2">
          {draft === null ? (
            <>
              <button type="button" className={primaryButton} onClick={() => void act(() => studioApi.approveArtifact(item.id), 'Aprobado.')}>
                Aprobar
              </button>
              <button type="button" className={secondaryButton} onClick={() => setDraft(item.contentMd)}>
                Editar
              </button>
              <button type="button" className={dangerButton} onClick={() => void act(() => studioApi.discardArtifact(item.id), 'Descartado.')}>
                Descartar
              </button>
            </>
          ) : (
            <>
              <button type="button" className={primaryButton} onClick={() => void act(() => studioApi.approveArtifact(item.id, draft), 'Editado y aprobado (versión nueva).')}>
                Guardar y aprobar
              </button>
              <button type="button" className={secondaryButton} onClick={() => setDraft(null)}>
                Cancelar
              </button>
            </>
          )}
        </span>
      </div>
      <div className="p-5">
        {draft === null ? (
          <Markdown markdown={item.contentMd} courseId={item.material?.code ?? ''} />
        ) : (
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={20} className={`${inputClass} font-mono text-xs`} />
        )}
      </div>
    </Card>
  )
}
