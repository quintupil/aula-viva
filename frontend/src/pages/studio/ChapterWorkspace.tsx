import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Markdown } from '../../components/Markdown'
import { Card, EmptyState } from '../../components/ui'
import { findCourse, findTemplate, reloadCatalog } from '../../content'
import {
  type ChapterArtifact,
  type ChapterArtifactVersion,
  type ChapterDetail,
  type ChapterEditableKind,
  type ChapterNote,
  bookPdfUrl,
  errorMessage,
  studioApi,
} from '../../studio/api'
import { dangerButton, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'
import { ChapterAttachments } from './ChapterAttachments'
import { ChapterReadingBar } from './ChapterReading'

const AUTHOR: Record<string, string> = {
  user: 'editada por ti',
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

type ChapterTab = 'texto' | 'preguntas' | 'pdf' | 'transcripcion' | 'notas' | 'archivos'

/**
 * La página de un capítulo como espacio de trabajo (D10, iteración 1): la síntesis y la
 * transcripción formateada se editan en el lugar (cada guardado es una versión nueva) y el
 * capítulo tiene sus propias notas, varias y con título, y sus archivos y enlaces (iteración 2).
 *
 * La barra de lectura queda siempre a la vista y el resto va en pestañas (`?vista=`). Solo
 * aparecen las que tienen contenido, más Notas y Archivos, donde se puede agregar. Los paneles
 * ocultos siguen montados: no se pierde una edición a medias al cambiar de pestaña.
 */
export function ChapterWorkspace({ nodeId, courseId }: { nodeId: string; courseId: string }) {
  const [detail, setDetail] = useState<ChapterDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [params, setParams] = useSearchParams()

  useEffect(() => {
    let active = true
    studioApi
      .chapter(nodeId)
      .then((d) => {
        if (!active) return
        setDetail(d)
        setError(null)
      })
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [nodeId, version])

  const reload = () => setVersion((v) => v + 1)

  if (error && !detail) return <Notice kind="error">{error}</Notice>
  if (!detail) return <p className="text-sm text-slate-500">Cargando el capítulo…</p>

  // En un libro el capítulo se traduce completo; en otros materiales es una síntesis.
  const course = findCourse(courseId)
  const isBook = findTemplate(course?.platformSlug)?.levels.some((l) => l.sources?.includes('pdf')) ?? false
  const textLabel = isBook ? 'Texto' : 'Síntesis'

  const tabs: { key: ChapterTab; label: string; count?: number }[] = [
    { key: 'texto', label: `📖 ${textLabel}` },
    ...(detail.guidingQuestions ? [{ key: 'preguntas' as const, label: '🧭 Preguntas guía' }] : []),
    ...(detail.pdf ? [{ key: 'pdf' as const, label: '📕 PDF' }] : []),
    ...(detail.formattedTranscript ? [{ key: 'transcripcion' as const, label: '📜 Transcripción' }] : []),
    { key: 'notas', label: '📝 Notas', count: detail.notes.length },
    { key: 'archivos', label: '📎 Archivos y enlaces', count: detail.attachments.length },
  ]
  const tab = tabs.find((t) => t.key === params.get('vista'))?.key ?? 'texto'
  const setTab = (next: ChapterTab) =>
    setParams(
      (prev) => {
        const query = new URLSearchParams(prev)
        if (next === 'texto') query.delete('vista')
        else query.set('vista', next)
        return query
      },
      { replace: true },
    )

  return (
    <div className="space-y-6">
      <ChapterReadingBar nodeId={nodeId} reading={detail.reading} onChanged={reload} />
      <div>
        <ChapterTabs tabs={tabs} current={tab} onSelect={setTab} />
        <TabPanel tab="texto" current={tab}>
          {detail.summary ? (
            <ArtifactCard
              key={`summary-${detail.summary.id}`}
              nodeId={nodeId}
              courseId={courseId}
              kind="summary"
              label={textLabel}
              artifact={detail.summary}
              onSaved={async () => {
                reload()
                // El catálogo guarda la síntesis de cada capítulo: se vuelve a pedir.
                await reloadCatalog()
              }}
            />
          ) : (
            <EmptyState>Este capítulo todavía no tiene texto procesado.</EmptyState>
          )}
        </TabPanel>
        {detail.guidingQuestions && (
          <TabPanel tab="preguntas" current={tab}>
            <p className="mb-3 text-sm text-slate-500">Léelas antes de empezar el capítulo y trata de responderlas al terminar.</p>
            <ArtifactCard
              key={`questions-${detail.guidingQuestions.id}`}
              nodeId={nodeId}
              courseId={courseId}
              kind="guiding_questions"
              label="Preguntas guía"
              artifact={detail.guidingQuestions}
              onSaved={reload}
            />
          </TabPanel>
        )}
        {detail.pdf && (
          <ChapterPdf materialId={detail.material.id} page={detail.pdf.page} pageEnd={detail.pdf.pageEnd} current={tab} />
        )}
        {detail.formattedTranscript && (
          <TabPanel tab="transcripcion" current={tab}>
            <ArtifactCard
              key={`transcript-${detail.formattedTranscript.id}`}
              nodeId={nodeId}
              courseId={courseId}
              kind="formatted_transcript"
              label="Transcripción formateada"
              artifact={detail.formattedTranscript}
              onSaved={reload}
            />
          </TabPanel>
        )}
        <TabPanel tab="notas" current={tab}>
          <ChapterNotes key={nodeId} nodeId={nodeId} courseId={courseId} notes={detail.notes} onChanged={reload} />
        </TabPanel>
        <TabPanel tab="archivos" current={tab}>
          <ChapterAttachments scope={{ node: nodeId }} attachments={detail.attachments} onChanged={reload} />
        </TabPanel>
      </div>
    </div>
  )
}

const tabId = (tab: ChapterTab) => `capitulo-tab-${tab}`
const panelId = (tab: ChapterTab) => `capitulo-panel-${tab}`

/** Las pestañas, con las teclas habituales: flechas, Inicio y Fin. */
function ChapterTabs({
  tabs,
  current,
  onSelect,
}: {
  tabs: { key: ChapterTab; label: string; count?: number }[]
  current: ChapterTab
  onSelect: (tab: ChapterTab) => void
}) {
  const onKeyDown = (e: KeyboardEvent) => {
    const index = tabs.findIndex((t) => t.key === current)
    const target = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key]
    if (target === undefined) return
    e.preventDefault()
    onSelect(tabs[target].key)
    document.getElementById(tabId(tabs[target].key))?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label="Contenido del capítulo"
      onKeyDown={onKeyDown}
      className="mb-4 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
    >
      {tabs.map((t) => (
        <button
          key={t.key}
          id={tabId(t.key)}
          type="button"
          role="tab"
          aria-selected={t.key === current}
          aria-controls={panelId(t.key)}
          tabIndex={t.key === current ? 0 : -1}
          onClick={() => onSelect(t.key)}
          className={`-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium ${
            t.key === current
              ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {t.label}
          {!!t.count && <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> ({t.count})</span>}
        </button>
      ))}
    </div>
  )
}

function TabPanel({ tab, current, children }: { tab: ChapterTab; current: ChapterTab; children: ReactNode }) {
  return (
    <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} hidden={tab !== current}>
      {children}
    </div>
  )
}

/**
 * Libro en PDF (fase 4, D12-e): el capítulo en el visor del navegador, abierto en su primera
 * página (`#page=N`). Se carga la primera vez que se abre la pestaña, porque puede pesar mucho.
 * Al ocultarlo conserva su tamaño (no usa `hidden`), para que el visor no pierda la página.
 */
function ChapterPdf({
  materialId,
  page,
  pageEnd,
  current,
}: {
  materialId: string
  page: number
  pageEnd: number | null
  current: ChapterTab
}) {
  const visible = current === 'pdf'
  const [loaded, setLoaded] = useState(visible)
  if (visible && !loaded) setLoaded(true)
  const url = bookPdfUrl(materialId, page)
  return (
    <div className={visible ? '' : 'relative'}>
      <div
        role="tabpanel"
        id={panelId('pdf')}
        aria-labelledby={tabId('pdf')}
        className={visible ? '' : 'invisible absolute inset-x-0 top-0 h-0 overflow-hidden'}
      >
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-slate-500">
              {pageEnd && pageEnd !== page ? `Págs. ${page}–${pageEnd} del archivo` : `Pág. ${page} del archivo`}
            </span>
            <a href={url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline dark:text-indigo-400">
              Abrir en otra pestaña ↗
            </a>
          </div>
          {loaded && (
            <iframe title="PDF del capítulo" src={url} className="mt-3 h-[80vh] w-full rounded border border-slate-200 dark:border-slate-700" />
          )}
        </Card>
      </div>
    </div>
  )
}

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

function ArtifactCard({
  nodeId,
  courseId,
  kind,
  label,
  artifact,
  onSaved,
}: {
  nodeId: string
  courseId: string
  kind: ChapterEditableKind
  label: string
  artifact: ChapterArtifact
  onSaved: () => void | Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [history, setHistory] = useState(false)

  const save = async (contentMd: string) => {
    await studioApi.saveChapterArtifact(nodeId, kind, contentMd)
    setEditing(false)
    await onSaved()
  }

  return (
    <Card className="p-6 sm:p-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <ArtifactMeta label={label} artifact={artifact} />
        {!editing && (
          <span className="flex gap-2">
            {artifact.version > 1 && (
              <button type="button" className={secondaryButton} aria-expanded={history} onClick={() => setHistory(!history)}>
                🕘 Historial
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
          currentIsDraft={artifact.reviewStatus === 'draft'}
          onRestored={async () => {
            setHistory(false)
            await onSaved()
          }}
        />
      )}
      {editing ? (
        <MarkdownEditor
          initial={artifact.contentMd}
          courseId={courseId}
          ariaLabel={`${label} en Markdown`}
          hint={
            artifact.reviewStatus === 'draft'
              ? 'Es un borrador generado: al guardar queda aprobado con tu edición (igual que en Revisión).'
              : 'Al guardar se crea una versión nueva; la anterior queda en el historial.'
          }
          onSave={save}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <Markdown markdown={artifact.contentMd} courseId={courseId} />
      )}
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

function ChapterNotes({
  nodeId,
  courseId,
  notes,
  onChanged,
}: {
  nodeId: string
  courseId: string
  notes: ChapterNote[]
  onChanged: () => void
}) {
  // La más reciente empieza abierta.
  const [openSlugs, setOpenSlugs] = useState<Set<string>>(() => new Set(notes.length ? [notes[notes.length - 1].slug] : []))
  // Slug de la nota que se edita, o 'new' para una nota nueva.
  const [editing, setEditing] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const toggle = (slug: string) =>
    setOpenSlugs((prev) => {
      const next = new Set(prev)
      if (!next.delete(slug)) next.add(slug)
      return next
    })

  const create = async (contentMd: string) => {
    const { slug } = await studioApi.createChapterNote(nodeId, contentMd)
    setEditing(null)
    setOpenSlugs((prev) => new Set(prev).add(slug))
    onChanged()
  }

  const update = async (slug: string, contentMd: string) => {
    await studioApi.updateChapterNote(nodeId, slug, contentMd)
    setEditing(null)
    onChanged()
  }

  const remove = async (slug: string) => {
    try {
      await studioApi.deleteChapterNote(nodeId, slug)
      setConfirmDelete(null)
      setError(null)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Card className="p-6 sm:p-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Notas{notes.length > 0 && <span className="ml-1 text-sm font-normal text-slate-400">({notes.length})</span>}
        </h2>
        {editing !== 'new' && (
          <button type="button" className={secondaryButton} onClick={() => setEditing('new')}>
            + Nueva nota
          </button>
        )}
      </div>
      {error && (
        <div className="mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {editing === 'new' && (
        <div className="mb-6">
          <MarkdownEditor
            initial={'# '}
            courseId={courseId}
            ariaLabel="Nota nueva en Markdown"
            hint="La primera línea que empieza con «# » es el título de la nota."
            onSave={create}
            onCancel={() => setEditing(null)}
          />
        </div>
      )}
      {notes.length === 0 && editing !== 'new' ? (
        <p className="text-sm text-slate-500">Todavía no hay notas de este capítulo. Agrega una con «+ Nueva nota».</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {notes.map((note) => {
            const open = openSlugs.has(note.slug) || editing === note.slug
            return (
              <li key={note.slug} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggle(note.slug)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className={`inline-block text-xs text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
                      {'\u25B6\uFE0E'}
                    </span>
                    <span className="truncate font-medium">{note.title}</span>
                  </button>
                  <span className="text-xs text-slate-400" title={`Creada el ${formatDate(note.createdAt)}`}>
                    {note.version > 1 ? `v${note.version} · ` : ''}
                    {formatDate(note.updatedAt)}
                  </span>
                  {editing !== note.slug && (
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => {
                          setConfirmDelete(null)
                          setEditing(note.slug)
                        }}
                      >
                        ✎ Editar
                      </button>
                      {confirmDelete === note.slug ? (
                        <span className="flex items-center gap-1 text-xs">
                          ¿Borrar?
                          <button type="button" className={dangerButton} onClick={() => void remove(note.slug)}>
                            Sí
                          </button>
                          <button type="button" className={smallButton} onClick={() => setConfirmDelete(null)}>
                            No
                          </button>
                        </span>
                      ) : (
                        <button type="button" className={smallButton} title="Borrar la nota" onClick={() => setConfirmDelete(note.slug)}>
                          🗑️
                        </button>
                      )}
                    </span>
                  )}
                </div>
                {open && (
                  <div className="mt-3 pl-5">
                    {editing === note.slug ? (
                      <MarkdownEditor
                        initial={note.contentMd}
                        courseId={courseId}
                        ariaLabel={`Nota «${note.title}» en Markdown`}
                        hint="La primera línea «# » es el título; la dirección de la nota no cambia."
                        onSave={(md) => update(note.slug, md)}
                        onCancel={() => setEditing(null)}
                      />
                    ) : (
                      <Markdown markdown={note.contentMd} courseId={courseId} />
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/** Editor de Markdown con vista previa; muestra el error de guardar sin perder lo escrito. */
function MarkdownEditor({
  initial,
  courseId,
  ariaLabel,
  hint,
  onSave,
  onCancel,
}: {
  initial: string
  courseId: string
  ariaLabel: string
  hint: string
  onSave: (contentMd: string) => Promise<void>
  onCancel: () => void
}) {
  const [markdown, setMarkdown] = useState(initial)
  const [preview, setPreview] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)

  // Al abrir (o al volver de la vista previa), el cursor queda al final: en una nota nueva,
  // justo después de «# », donde va el título.
  useEffect(() => {
    if (preview) return
    const el = textarea.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [preview])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave(markdown)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  const tab = (active: boolean) => (active ? `${secondaryButton} bg-slate-100 dark:bg-slate-800` : secondaryButton)

  return (
    <div className="space-y-3">
      <div className="flex gap-2 text-sm">
        <button type="button" className={tab(!preview)} onClick={() => setPreview(false)}>
          Escribir
        </button>
        <button type="button" className={tab(preview)} onClick={() => setPreview(true)}>
          Vista previa
        </button>
      </div>
      {preview ? (
        <div className="min-h-[16rem] rounded-lg border border-slate-200 p-4 dark:border-slate-800">
          <Markdown markdown={markdown} courseId={courseId} />
        </div>
      ) : (
        <textarea
          ref={textarea}
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
          rows={Math.min(30, Math.max(10, markdown.split('\n').length + 2))}
          spellCheck
          aria-label={ariaLabel}
          className={`${inputClass} font-mono`}
        />
      )}
      <p className="text-xs text-slate-500">Markdown. {hint}</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} className={primaryButton} onClick={() => void submit()}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" disabled={busy} className={secondaryButton} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
