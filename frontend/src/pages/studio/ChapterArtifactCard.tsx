import { type ReactNode, useEffect, useState } from 'react'
import { Markdown } from '../../components/Markdown'
import { Card } from '../../components/ui'
import { type ChapterArtifact, type ChapterArtifactVersion, type ChapterEditableKind, errorMessage, studioApi } from '../../studio/api'
import { readDraft } from '../../studio/drafts'
import { withHeading } from '../../studio/original'
import { Notice, primaryButton, secondaryButton } from '../../studio/ui'
import { MarkdownEditor } from './MarkdownEditor'

const AUTHOR: Record<string, string> = {
  user: 'escrita por ti',
  original: 'texto original',
  claude_code: 'generada por Claude Code',
  migration: 'importada de las notas',
}
const REVIEW: Record<ChapterArtifact['reviewStatus'], string> = {
  draft: 'Borrador',
  approved: 'Aprobada',
  discarded: 'Descartada',
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function ArtifactMeta({ label, artifact }: { label: string; artifact: ChapterArtifact }) {
  return (
    <p className="text-xs text-slate-500">
      {label} · v{artifact.version} · {AUTHOR[artifact.generatedBy] ?? artifact.generatedBy} · {formatDate(artifact.updatedAt)} ·{' '}
      <span className={artifact.reviewStatus === 'draft' ? 'font-medium text-amber-600 dark:text-amber-400' : ''}>
        {REVIEW[artifact.reviewStatus]}
      </span>
    </p>
  )
}

/** Un texto del capítulo: se lee, se edita en el lugar y tiene su historial. */
export function ArtifactCard({
  nodeId,
  courseId,
  kind,
  label,
  artifact,
  onSaved,
  actions,
  originalHeading,
}: {
  nodeId: string
  courseId: string
  kind: ChapterEditableKind
  label: string
  artifact: ChapterArtifact
  onSaved: () => void | Promise<void>
  /** Botones propios de quien la usa, junto a «Editar». */
  actions?: ReactNode
  /** Título del capítulo, si hay un texto original por el que se puede reemplazar este. */
  originalHeading?: string
}) {
  const draftKey = `capitulo:${nodeId}:${kind}`
  // Si quedó un borrador sin guardar, el editor se vuelve a abrir con él.
  const [editing, setEditing] = useState(() => readDraft(draftKey) !== null)
  const originalKey = `${draftKey}:original`
  const [replacing, setReplacing] = useState(() => originalHeading !== undefined && readDraft(originalKey) !== null)
  const [history, setHistory] = useState(false)
  const isDraft = artifact.reviewStatus === 'draft'

  if (replacing && !editing) {
    return (
      <ReplaceWithOriginal
        nodeId={nodeId}
        courseId={courseId}
        heading={originalHeading ?? artifact.title}
        current={artifact}
        draftKey={originalKey}
        onSaved={async () => {
          setReplacing(false)
          await onSaved()
        }}
        onCancel={() => setReplacing(false)}
      />
    )
  }

  return (
    <Card className="p-6 sm:p-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <ArtifactMeta label={label} artifact={artifact} />
        {!editing && (
          <span className="flex flex-wrap gap-2">
            {actions}
            {artifact.version > 1 && (
              <button type="button" className={secondaryButton} aria-expanded={history} onClick={() => setHistory(!history)}>
                🕘 Historial
              </button>
            )}
            {originalHeading !== undefined && (
              <button
                type="button"
                className={secondaryButton}
                disabled={isDraft}
                title={isDraft ? 'Primero aprueba o descarta el borrador pendiente' : 'Lo revisas antes de guardar; el texto actual queda en el historial'}
                onClick={() => {
                  setHistory(false)
                  setReplacing(true)
                }}
              >
                📄 Reemplazar por el original
              </button>
            )}
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setHistory(false)
                setEditing(true)
              }}
            >
              ✎ Editar
            </button>
          </span>
        )}
      </div>
      {history && !editing && (
        <VersionHistory
          nodeId={nodeId}
          courseId={courseId}
          kind={kind}
          currentIsDraft={isDraft}
          onRestored={async () => {
            setHistory(false)
            await onSaved()
          }}
        />
      )}
      {editing ? (
        <MarkdownEditor
          initial={artifact.contentMd}
          scope={{ node: nodeId }}
          draftKey={draftKey}
          courseId={courseId}
          ariaLabel={`${label} en Markdown`}
          hint={
            isDraft
              ? 'Es un borrador generado: al guardar queda aprobado con tu edición (igual que en Revisión).'
              : 'Al guardar se crea una versión nueva; la anterior queda en el historial.'
          }
          onSave={(contentMd) => studioApi.saveChapterArtifact(nodeId, kind, contentMd)}
          onSaved={async () => {
            setEditing(false)
            await onSaved()
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <Markdown markdown={artifact.contentMd} courseId={courseId} />
      )}
    </Card>
  )
}

/** Aviso sobre el texto que sale de un PDF, que se ordena sin el modelo. */
export function PdfOriginalNotice() {
  return (
    <Notice kind="info">
      Es el texto del PDF, ordenado automáticamente: revisa los títulos, las tablas y el código, que son lo que más se desarma. Las marcas
      «[p. 47]» son las páginas del libro. Todavía no está guardado.
    </Notice>
  )
}

/**
 * Reemplazar el texto del capítulo por el original (D14): se abre en el editor y nada cambia hasta
 * guardar. Su borrador es aparte del de «Editar», para no mezclar los dos textos.
 */
function ReplaceWithOriginal({
  nodeId,
  courseId,
  heading,
  current,
  draftKey,
  onSaved,
  onCancel,
}: {
  nodeId: string
  courseId: string
  heading: string
  current: ChapterArtifact
  draftKey: string
  onSaved: () => Promise<void>
  onCancel: () => void
}) {
  const [original, setOriginal] = useState<{ contentMd: string; fromPdf: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    studioApi
      .chapterOriginal(nodeId)
      .then((o) => active && setOriginal(o))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [nodeId])

  if (!original) {
    return (
      <Card className="p-6">
        {error ? <Notice kind="error">{error}</Notice> : <p className="text-sm text-slate-500">Preparando el texto original…</p>}
        <button type="button" className={`${secondaryButton} mt-4`} onClick={onCancel}>
          Volver
        </button>
      </Card>
    )
  }
  const start = withHeading(original.contentMd, heading)
  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-4 space-y-2">
        <h2 className="font-semibold">Reemplazar por el texto original</h2>
        {start.trim() === current.contentMd.trim() && <Notice kind="info">El capítulo ya tiene el texto original: no hay nada que reemplazar.</Notice>}
        {original.fromPdf && <PdfOriginalNotice />}
      </div>
      <MarkdownEditor
        initial={current.contentMd}
        start={start}
        scope={{ node: nodeId }}
        draftKey={draftKey}
        courseId={courseId}
        ariaLabel="Texto original en Markdown"
        hint={`Al guardar reemplaza el texto del capítulo; la v${current.version} queda en el historial y se puede restaurar.`}
        onSave={(contentMd) => studioApi.saveChapterArtifact(nodeId, 'summary', contentMd, true)}
        onSaved={onSaved}
        onCancel={onCancel}
      />
    </Card>
  )
}

/**
 * Historial de versiones (D10, iteración 3): la lista, la vista previa de la elegida y
 * «Restaurar», que crea una versión nueva con ese contenido (la vigente queda en el historial).
 */
function VersionHistory({
  nodeId,
  courseId,
  kind,
  currentIsDraft,
  onRestored,
}: {
  nodeId: string
  courseId: string
  kind: ChapterEditableKind
  currentIsDraft: boolean
  onRestored: () => Promise<void>
}) {
  const [versions, setVersions] = useState<ChapterArtifactVersion[] | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    let active = true
    studioApi
      .chapterVersions(nodeId, kind)
      .then((list) => {
        if (!active) return
        setVersions(list)
        setSelected(list.find((v) => !v.isCurrent)?.version ?? null)
      })
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [nodeId, kind])

  const restore = async (version: number) => {
    setRestoring(true)
    try {
      await studioApi.restoreChapterVersion(nodeId, kind, version)
      await onRestored()
    } catch (e) {
      setError(errorMessage(e))
      setRestoring(false)
    }
  }

  if (error && !versions) return <Notice kind="error">{error}</Notice>
  if (!versions) return <p className="mb-4 text-sm text-slate-500">Cargando el historial…</p>
  const shown = versions.find((v) => v.version === selected)

  return (
    <div className="mb-6 grid gap-4 rounded-lg border border-slate-200 p-4 sm:grid-cols-[14rem_1fr] dark:border-slate-700">
      <ul className="space-y-1 text-sm" aria-label="Versiones">
        {versions.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              aria-pressed={v.version === selected}
              onClick={() => setSelected(v.version)}
              className={`w-full rounded px-2 py-1 text-left ${
                v.version === selected ? 'bg-indigo-50 dark:bg-indigo-950' : 'hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span className="font-medium">v{v.version}</span>
              {v.isCurrent && <span className="ml-1 text-xs text-emerald-600">(vigente)</span>}
              {v.reviewStatus !== 'approved' && <span className="ml-1 text-xs text-slate-400">{REVIEW[v.reviewStatus].toLowerCase()}</span>}
              <span className="block text-xs text-slate-500">
                {AUTHOR[v.generatedBy] ?? v.generatedBy} · {formatDate(v.updatedAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0">
        {error && (
          <div className="mb-3">
            <Notice kind="error">{error}</Notice>
          </div>
        )}
        {shown ? (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-slate-500">Vista previa de la v{shown.version}</span>
              {!shown.isCurrent &&
                (currentIsDraft ? (
                  <span className="text-xs text-amber-600">Revisa primero el borrador pendiente para poder restaurar.</span>
                ) : (
                  <button type="button" className={primaryButton} disabled={restoring} onClick={() => void restore(shown.version)}>
                    {restoring ? 'Restaurando…' : `Restaurar la v${shown.version}`}
                  </button>
                ))}
            </div>
            <div className="max-h-96 overflow-y-auto rounded border border-slate-100 p-3 dark:border-slate-800">
              <Markdown markdown={shown.contentMd} courseId={courseId} />
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">Elige una versión para verla.</p>
        )}
      </div>
    </div>
  )
}
