import { type ChangeEvent, Fragment, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import { coursePath, findCourseIn, notebookOf, notebookPath, reloadCatalog, useCatalogVersion } from '../../content'
import {
  type BookChapterDraft,
  type BookConfirmResult,
  type BookOutline,
  type BookQueueResult,
  type BookTaskState,
  type BookView,
  bookPdfUrl,
  errorMessage,
  formatBytes,
  JOB_STATUS_LABELS,
  type SourceStatus,
  studioApi,
  uploadBookPdf,
} from '../../studio/api'
import { Field, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'
import { QuestionBankBox } from './QuestionBankBox'

type Flash = { kind: 'ok' | 'error' | 'info'; message: string } | null

const POLL_MS = 3000
/** Mientras Claude Code tiene trabajos del libro (índice, guía): tarda minutos, se pregunta más espaciado. */
const AGENT_POLL_MS = 10000
/** Estado del PDF en palabras del libro (el recurso usa los estados de la cola). */
const PDF_STATUS: Record<SourceStatus, string> = {
  pending: '⏳ En cola',
  processing: '⏳ Leyendo…',
  processed: '✓ Leído',
  approved: '✓ Leído',
  failed: '✕ No se pudo leer',
  discarded: 'Descartado',
}

const chapterCount = (o: BookOutline) => o.parts.reduce((n, p) => n + p.chapters.length, 0) + o.chapters.length
const clone = (o: BookOutline): BookOutline => structuredClone(o)

/** Un trabajo de Claude Code del libro que todavía no termina. */
const active = (task: BookTaskState | null | undefined) => task?.status === 'queued' || task?.status === 'claimed'
const TASK_STATE: Record<BookTaskState['status'], string> = {
  queued: '⏳ En la cola: procésala con /aula-procesar en Claude Code',
  claimed: '⏳ Claude Code la está procesando…',
  completed: '✓ Lista',
  failed: '✕ Falló',
  cancelled: 'Cancelada',
}

/** El worker todavía está leyendo el PDF. */
const reading = (view: BookView | null) =>
  !!view?.pdf && (view.pdf.status === 'pending' || view.pdf.status === 'processing' || view.job?.status === 'queued' || view.job?.status === 'claimed')

/**
 * Libro en PDF (fase 4, doc/as-to-be/13-libros-pdf.md): subir el PDF, esperar a que el worker lo
 * lea, revisar la estructura que propone su índice (o pegar el índice del libro) y confirmarla.
 * Al confirmar, cada capítulo recibe su texto con las páginas marcadas y queda en la cola.
 */
export function BookPage() {
  const { plataformaId, cursoId } = useParams()
  useCatalogVersion()
  const course = findCourseIn(plataformaId, cursoId)
  const materialId = course?.materialId
  const [view, setView] = useState<BookView | null>(null)
  const [version, setVersion] = useState(0)
  const [flash, setFlash] = useState<Flash>(null)
  const [draft, setDraft] = useState<BookOutline | null>(null)
  const [upload, setUpload] = useState<{ name: string; fraction: number; abort: () => void } | null>(null)
  const [result, setResult] = useState<BookConfirmResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [replace, setReplace] = useState(false)

  useEffect(() => {
    if (!materialId) return
    let active = true
    studioApi
      .book(materialId)
      .then((next) => {
        if (!active) return
        setView(next)
        // El borrador parte de lo que ya existe; si no hay nada, de la propuesta del índice.
        setDraft((prev) => prev ?? (chapterCount(next.current) ? clone(next.current) : next.proposal ? clone(next.proposal) : null))
      })
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [materialId, version])

  // Mientras el worker lee el PDF, o Claude Code tiene un trabajo del libro, se vuelve a preguntar.
  const polling = reading(view)
  const agentBusy = active(view?.outlineRequest) || active(view?.studyGuide.task) || (view?.guidingQuestions.queued ?? 0) > 0
  useEffect(() => {
    if (!polling && !agentBusy) return
    const timer = setTimeout(() => setVersion((v) => v + 1), polling ? POLL_MS : AGENT_POLL_MS)
    return () => clearTimeout(timer)
  }, [polling, agentBusy, version])

  if (!course || !materialId) return <NotFound what="Material" />
  const notebook = notebookOf(course)
  const pdf = view?.pdf ?? null
  const ready = pdf?.status === 'processed' || pdf?.status === 'approved'
  const label = (page: number) => view?.labels[page - 1] ?? null

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const { promise, abort } = uploadBookPdf(materialId, file, (fraction) => setUpload((u) => (u ? { ...u, fraction } : u)))
    setUpload({ name: file.name, fraction: 0, abort })
    setFlash(null)
    promise
      .then(() => {
        setDraft(null)
        setResult(null)
        setFlash({ kind: 'info', message: 'PDF subido: el worker lo está leyendo.' })
        setVersion((v) => v + 1)
      })
      .catch((error: unknown) => setFlash({ kind: 'error', message: errorMessage(error) }))
      .finally(() => setUpload(null))
  }

  const confirm = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const res = await studioApi.confirmBook(materialId, draft, replace)
      setResult(res)
      setReplace(false)
      setFlash({
        kind: 'ok',
        message: `Estructura guardada: ${res.jobs} capítulo(s) a la cola${res.studyGuide ? ' y la guía de estudio' : ''}.`,
      })
      setVersion((v) => v + 1)
      await reloadCatalog()
    } catch (error) {
      setFlash({ kind: 'error', message: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          ...(notebook ? [{ label: notebook.title, to: notebookPath(notebook) }] : []),
          { label: course.title, to: coursePath(course) },
          { label: 'Libro en PDF' },
        ]}
      />
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Libro en PDF</h1>
          <p className="mt-1 text-sm text-slate-500">
            Sube el PDF, revisa la estructura y confírmala: cada {view?.levels.child.toLowerCase() || 'capítulo'} recibe su texto, con las
            páginas marcadas, y queda en la cola.
          </p>
        </div>
        <span className="flex gap-2">
          <Link to={`${coursePath(course)}/estructura`} className={secondaryButton}>
            Estructura
          </Link>
          <Link to={`/cola?material=${materialId}`} className={secondaryButton}>
            Ver cola
          </Link>
        </span>
      </header>

      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      <Card className="mb-6 p-4">
        <h2 className="mb-3 font-semibold">1. El PDF</h2>
        {pdf ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="font-medium">📕 {pdf.filename}</span>
            <span className="text-slate-500">{formatBytes(pdf.sizeBytes)}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-slate-800">{PDF_STATUS[pdf.status]}</span>
            {pdf.pageCount !== null && (
              <span className="text-slate-500">
                {pdf.pageCount} páginas · {pdf.textPages} con texto · {pdf.images} imágenes
              </span>
            )}
            {view?.job && reading(view) && <span className="text-slate-500">⏳ {JOB_STATUS_LABELS[view.job.status]}…</span>}
            <a href={bookPdfUrl(materialId)} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline dark:text-indigo-400">
              Abrir ↗
            </a>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Todavía no tiene PDF.</p>
        )}
        {pdf?.status === 'failed' && (
          <div className="mt-3">
            <Notice kind="error">{pdf.statusReason ?? view?.job?.error ?? 'No se pudo leer el PDF.'}</Notice>
          </div>
        )}
        {pdf && pdf.warnings.length > 0 && ready && (
          <ul className="mt-3 list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
            {pdf.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {upload ? (
            <>
              <progress value={upload.fraction} max={1} className="h-2 w-48" />
              <span className="text-sm text-slate-500">
                {upload.name} · {Math.round(upload.fraction * 100)} %
              </span>
              <button type="button" className={smallButton} onClick={upload.abort}>
                Cancelar
              </button>
            </>
          ) : (
            <>
            {pdf && (
              <button
                type="button"
                className={secondaryButton}
                disabled={polling}
                title="Vuelve a sacar el texto y las imágenes; la estructura no cambia"
                onClick={() =>
                  void studioApi
                    .reextractBook(materialId)
                    .then(() => {
                      setFlash({ kind: 'info', message: 'El worker está volviendo a leer el PDF.' })
                      setVersion((v) => v + 1)
                    })
                    .catch((error: unknown) => setFlash({ kind: 'error', message: errorMessage(error) }))
                }
              >
                Volver a leer el PDF
              </button>
            )}
            <label className={`${pdf ? secondaryButton : primaryButton} cursor-pointer`}>
              {pdf ? 'Reemplazar el PDF' : 'Subir el PDF'}
              <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={onFile} disabled={polling} />
            </label>
            </>
          )}
        </div>
      </Card>

      {ready && view && (
        <>
          <Card className="mb-6 p-4">
            <h2 className="mb-3 font-semibold">2. La estructura</h2>
            <div className="mb-4 flex flex-wrap gap-2">
              {view.proposal && (
                <button type="button" className={smallButton} onClick={() => setDraft(clone(view.proposal!))}>
                  {view.proposalBy === 'claude_code' ? 'Usar el índice que propuso Claude Code' : 'Usar el índice del PDF'} (
                  {chapterCount(view.proposal)})
                </button>
              )}
              {chapterCount(view.current) > 0 && (
                <button type="button" className={smallButton} onClick={() => setDraft(clone(view.current))}>
                  Volver a la estructura guardada
                </button>
              )}
            </div>
            <PasteToc materialId={materialId} hasLabels={view.labels.length > 0} onParsed={(o) => setDraft(o)} />
            <OutlineRequest
              materialId={materialId}
              task={view.outlineRequest}
              onRequested={() => {
                setFlash({ kind: 'info', message: 'Pedido en la cola: procésalo con /aula-procesar en Claude Code. La propuesta aparecerá aquí.' })
                setVersion((v) => v + 1)
              }}
              onError={(message) => setFlash({ kind: 'error', message })}
            />
            {draft && chapterCount(draft) > 0 ? (
              <OutlineEditor
                outline={draft}
                levels={view.levels}
                pageCount={pdf?.pageCount ?? 0}
                label={label}
                onChange={setDraft}
              />
            ) : (
              <p className="mt-4 text-sm text-slate-500">
                {view.proposal
                  ? 'Elige una estructura.'
                  : 'El PDF no trae índice: pega el índice del libro (con sus páginas) o pídeselo a Claude Code.'}
              </p>
            )}
          </Card>

          {draft && chapterCount(draft) > 0 && (
            <Card className="mb-6 p-4">
              <h2 className="mb-2 font-semibold">3. Confirmar</h2>
              <p className="mb-3 text-sm text-slate-500">
                Se crean o actualizan los nodos por número. Un {view.levels.child.toLowerCase()} ya procesado conserva su texto. Los nodos
                que no están en la lista no se borran, salvo que reemplaces la estructura.
              </p>
              {chapterCount(view.current) > 0 && (
                <label className="mb-3 flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={replace} disabled={busy} onChange={(e) => setReplace(e.target.checked)} />
                  <span>
                    Reemplazar la estructura actual ({chapterCount(view.current)})
                    <span className="block text-xs text-slate-500">
                      Borra los nodos actuales, sus textos y sus trabajos en cola, y crea los de la lista desde el PDF que ya está
                      cargado. Si algún nodo tiene traducción, notas, adjuntos, preguntas o avance de lectura, no se cambia nada.
                    </span>
                  </span>
                </label>
              )}
              <button type="button" className={primaryButton} disabled={busy} onClick={() => void confirm()}>
                {busy ? 'Guardando…' : `${replace ? 'Reemplazar por' : 'Confirmar'} ${chapterCount(draft)} ${view.levels.child.toLowerCase()}(s)`}
              </button>
              {result && <ConfirmSummary result={result} />}
            </Card>
          )}

          {chapterCount(view.current) > 0 && (
            <Rebuild
              materialId={materialId}
              childLabel={view.levels.child}
              onDone={(res) => {
                setResult(res)
                setFlash({ kind: 'ok', message: `Textos rearmados: ${res.jobs} ${view.levels.child.toLowerCase()}(s) a la cola.` })
                setVersion((v) => v + 1)
              }}
              onError={(message) => setFlash({ kind: 'error', message })}
            />
          )}

          {chapterCount(view.current) > 0 && (
            <BookStudy
              view={view}
              courseLink={coursePath(course)}
              onQueued={(message) => {
                setFlash({ kind: 'ok', message })
                setVersion((v) => v + 1)
              }}
              onError={(message) => setFlash({ kind: 'error', message })}
            />
          )}
        </>
      )}
    </div>
  )
}

/** Índice pegado del libro: «3. Título ..... 45», con las páginas impresas (D12-d). */
function PasteToc({ materialId, hasLabels, onParsed }: { materialId: string; hasLabels: boolean; onParsed: (o: BookOutline) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [offset, setOffset] = useState('')
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; lines: string[] } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  const parse = async () => {
    try {
      const res = await studioApi.parseBookToc(materialId, text, offset ? Number(offset) : undefined)
      onParsed(res.outline)
      setFeedback({
        kind: 'ok',
        lines: [`${chapterCount(res.outline)} capítulo(s) reconocidos${res.ignored ? `, ${res.ignored} línea(s) ignoradas` : ''}.`, ...res.warnings],
      })
    } catch (error) {
      setFeedback({ kind: 'error', lines: [errorMessage(error)] })
    }
  }

  if (!open)
    return (
      <button
        type="button"
        className={smallButton}
        onClick={() => {
          setOpen(true)
          setTimeout(() => area.current?.focus(), 0)
        }}
      >
        📋 Pegar el índice del libro
      </button>
    )
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <Field label="Índice" hint="Una línea por parte («Parte I: …») o capítulo («3. Título ..... 45»), con la página impresa al final." wide>
        <textarea ref={area} className={`${inputClass} h-40 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {!hasLabels && (
        <Field label="Desfase" hint="El PDF no trae números de página: página del archivo − página impresa (p. ej. 12 si la p. 1 es la 13).">
          <input type="number" className={`${inputClass} w-28`} value={offset} onChange={(e) => setOffset(e.target.value)} />
        </Field>
      )}
      <div className="mt-2 flex gap-2">
        <button type="button" className={primaryButton} disabled={!text.trim()} onClick={() => void parse()}>
          Leer el índice
        </button>
        <button type="button" className={secondaryButton} onClick={() => setOpen(false)}>
          Cerrar
        </button>
      </div>
      {feedback && (
        <div className="mt-3">
          <Notice kind={feedback.kind}>
            {feedback.lines.map((l) => (
              <div key={l}>{l}</div>
            ))}
          </Notice>
        </div>
      )}
    </div>
  )
}

/** Partes y capítulos editables: título y páginas del archivo (con la impresa al lado). */
function OutlineEditor({
  outline,
  levels,
  pageCount,
  label,
  onChange,
}: {
  outline: BookOutline
  levels: { top: string; child: string }
  pageCount: number
  label: (page: number) => string | null
  onChange: (o: BookOutline) => void
}) {
  const edit = (fn: (o: BookOutline) => void) => {
    const next = clone(outline)
    fn(next)
    onChange(next)
  }
  const chapterRow = (c: BookChapterDraft, list: (o: BookOutline) => BookChapterDraft[], index: number) => (
    <tr key={`c-${c.number}-${index}`} className="border-t border-slate-100 dark:border-slate-800">
      <td className="py-1 pr-2 text-right font-mono text-xs text-slate-500">{c.number}</td>
      <td className="py-1 pr-2">
        <input
          className={`${inputClass} py-1`}
          value={c.title}
          onChange={(e) => edit((o) => (list(o)[index].title = e.target.value))}
          aria-label={`Título del ${levels.child.toLowerCase()} ${c.number}`}
        />
      </td>
      {(['pageStart', 'pageEnd'] as const).map((key) => (
        <td key={key} className="py-1 pr-2 whitespace-nowrap">
          <input
            type="number"
            min={1}
            max={pageCount}
            className={`${inputClass} w-20 py-1`}
            value={c[key]}
            onChange={(e) => edit((o) => (list(o)[index][key] = Number(e.target.value)))}
            aria-label={key === 'pageStart' ? 'Página inicial' : 'Página final'}
          />
          {label(c[key]) && <span className="ml-1 text-xs text-slate-500">p. {label(c[key])}</span>}
        </td>
      ))}
      <td className="py-1 text-right">
        <button type="button" className={smallButton} onClick={() => edit((o) => list(o).splice(index, 1))} aria-label="Quitar">
          ✕
        </button>
      </td>
    </tr>
  )

  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="w-10 pr-2 text-right font-medium">N.º</th>
            <th className="pr-2 font-medium">Título</th>
            <th className="pr-2 font-medium">Desde (archivo)</th>
            <th className="pr-2 font-medium">Hasta</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {outline.chapters.map((c, i) => chapterRow(c, (o) => o.chapters, i))}
          {outline.parts.map((p, pi) => (
            <Fragment key={`p-${p.number}-${pi}`}>
              <tr className="border-t-2 border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
                <td className="py-1 pr-2 text-right text-xs font-semibold text-slate-500">{levels.top} {p.number}</td>
                <td className="py-1 pr-2" colSpan={3}>
                  <input
                    className={`${inputClass} py-1 font-semibold`}
                    value={p.title}
                    onChange={(e) => edit((o) => (o.parts[pi].title = e.target.value))}
                    aria-label={`Título de ${levels.top.toLowerCase()} ${p.number}`}
                  />
                </td>
                <td className="py-1 text-right">
                  <button
                    type="button"
                    className={smallButton}
                    title={`Quitar ${levels.top.toLowerCase()}: sus ${levels.child.toLowerCase()}s quedan sueltos`}
                    onClick={() =>
                      edit((o) => {
                        const [removed] = o.parts.splice(pi, 1)
                        o.chapters.push(...removed.chapters)
                        o.chapters.sort((a, b) => a.number - b.number)
                      })
                    }
                  >
                    ✕
                  </button>
                </td>
              </tr>
              {p.chapters.map((c, ci) => chapterRow(c, (o) => o.parts[pi].chapters, ci))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ConfirmSummary({ result }: { result: BookConfirmResult }) {
  const s = result.sources
  return (
    <div className="mt-4 text-sm">
      <p>
        {result.removed > 0 && `Estructura anterior: ${result.removed} nodos borrados · `}
        Partes: {result.parts.created} nuevas, {result.parts.updated} actualizadas · Capítulos: {result.chapters.created} nuevos,{' '}
        {result.chapters.updated} actualizados · Textos: {s.created} nuevos, {s.updated} cambiados, {s.unchanged} iguales, {s.kept}{' '}
        conservados · {result.jobs} a la cola{result.studyGuide ? ' · guía de estudio a la cola' : ''}.
      </p>
      {result.warnings.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-amber-700 dark:text-amber-400">
          {result.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Rearmar el texto de capítulos ya confirmados (p. ej. después de volver a leer el PDF, para
 * que traigan sus imágenes) y volver a ponerlos en cola, aunque ya se hayan procesado.
 */
function Rebuild({
  materialId,
  childLabel,
  onDone,
  onError,
}: {
  materialId: string
  childLabel: string
  onDone: (result: BookConfirmResult) => void
  onError: (message: string) => void
}) {
  const [numbers, setNumbers] = useState('')
  const [busy, setBusy] = useState(false)
  const parsed = numbers
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number)
  const valid = parsed.every((n) => Number.isInteger(n) && n >= 0)
  const run = async () => {
    setBusy(true)
    try {
      onDone(await studioApi.rebuildBook(materialId, parsed))
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="mb-6 p-4">
      <h2 className="mb-2 font-semibold">Rearmar textos y reprocesar</h2>
      <p className="mb-3 text-sm text-slate-500">
        Vuelve a armar el texto de cada {childLabel.toLowerCase()} desde el PDF (con sus imágenes) y lo pone otra vez en la cola,
        aunque ya se haya procesado. Lo ya generado se conserva hasta que llegue la versión nueva.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={`Números de ${childLabel.toLowerCase()}`} hint="Separados por coma; vacío = todos.">
          <input className={`${inputClass} w-48`} value={numbers} onChange={(e) => setNumbers(e.target.value)} placeholder="10, 11" />
        </Field>
        <button type="button" className={primaryButton} disabled={busy || !valid} onClick={() => void run()}>
          {busy ? 'Rearmando…' : 'Rearmar y reprocesar'}
        </button>
      </div>
    </Card>
  )
}


/**
 * Pedir el índice a Claude Code (fase 4, iteración 2; D12-d, opción 2): para un PDF sin bookmarks
 * o con un índice malo. La propuesta llega por MCP y se revisa aquí como la de los bookmarks.
 */
function OutlineRequest({
  materialId,
  task,
  onRequested,
  onError,
}: {
  materialId: string
  task: BookTaskState | null
  onRequested: () => void
  onError: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const pending = active(task)
  const request = async () => {
    setBusy(true)
    try {
      await studioApi.requestBookOutline(materialId)
      onRequested()
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <button
        type="button"
        className={smallButton}
        disabled={busy || pending}
        title="Claude Code lee las primeras páginas (el índice impreso) y el comienzo de las demás, y propone partes y capítulos"
        onClick={() => void request()}
      >
        🤖 Pedir el índice a Claude Code
      </button>
      {task && <span className="text-xs text-slate-500">{TASK_STATE[task.status]}</span>}
      {task?.status === 'failed' && task.error && <span className="text-xs text-rose-600 dark:text-rose-400">{task.error}</span>}
    </div>
  )
}

/**
 * Estudio del libro (fase 4, iteración 2): la guía de estudio (ficha, tesis, mapa de la obra), que
 * se encola al confirmar la estructura, y las preguntas guía de cada capítulo, que llegan con su
 * traducción; para los capítulos ya procesados se piden aquí.
 */
function BookStudy({
  view,
  courseLink,
  onQueued,
  onError,
}: {
  view: BookView
  courseLink: string
  onQueued: (message: string) => void
  onError: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])
  const { task, artifact } = view.studyGuide
  const questions = view.guidingQuestions
  const child = view.levels.child.toLowerCase()
  const missing = Math.max(questions.chapters - questions.withQuestions - questions.queued, 0)

  const run = async (call: () => Promise<BookQueueResult>, message: (r: BookQueueResult) => string) => {
    setBusy(true)
    try {
      const result = await call()
      setSkipped(result.skipped)
      onQueued(message(result))
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const guideState = active(task)
    ? TASK_STATE[task!.status]
    : artifact
      ? artifact.reviewStatus === 'draft'
        ? '📝 Lista, en borrador: revísala'
        : '✓ Aprobada'
      : task?.status === 'failed'
        ? `✕ Falló${task.error ? `: ${task.error}` : ''}`
        : 'Todavía no se genera'

  return (
    <Card className="mb-6 p-4">
      <h2 className="mb-1 font-semibold">4. Estudio del libro</h2>
      <p className="mb-4 text-sm text-slate-500">
        Antes de leer: la guía de estudio del libro y las preguntas guía de cada {child}. Después de leer: las preguntas de prueba. Las
        genera Claude Code con /aula-procesar y quedan en borrador para revisarlas.
      </p>

      <div className="mb-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-medium">📘 Guía de estudio</h3>
            <p className="text-sm text-slate-500">Ficha, tesis central, para quién es y mapa de la obra. · {guideState}</p>
          </div>
          <span className="flex flex-wrap gap-2">
            {artifact && (
              <Link to={courseLink} className={secondaryButton}>
                Leerla
              </Link>
            )}
            {artifact?.reviewStatus === 'draft' && (
              <Link to="/revision" className={secondaryButton}>
                Revisar
              </Link>
            )}
            <button
              type="button"
              className={secondaryButton}
              disabled={busy || active(task)}
              title="Vuelve a armar el texto desde la estructura y la pone en la cola"
              onClick={() => void run(() => studioApi.bookStudyGuide(view.materialId), () => 'La guía de estudio quedó en la cola.')}
            >
              {artifact ? 'Regenerar' : 'Generar'}
            </button>
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-medium">🧭 Preguntas guía</h3>
            <p className="text-sm text-slate-500">
              {questions.withQuestions} de {questions.chapters} {child}(s) con texto las tienen
              {questions.queued ? ` · ${questions.queued} en la cola` : ''}. Las traducciones nuevas ya las traen.
            </p>
          </div>
          <button
            type="button"
            className={secondaryButton}
            disabled={busy || missing === 0}
            title={`Pone en la cola las preguntas guía de cada ${child} ya procesado que no las tiene`}
            onClick={() =>
              void run(
                () => studioApi.bookGuidingQuestions(view.materialId, []),
                (r) => `${r.queued} ${child}(s) a la cola para sus preguntas guía.`,
              )
            }
          >
            Generar las que faltan{missing ? ` (${missing})` : ''}
          </button>
        </div>
        {skipped.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
            {skipped.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </div>

      <QuestionBankBox materialId={view.materialId} quizzesLink={`${courseLink}/pruebas`} onQueued={onQueued} onError={onError} />
    </Card>
  )
}
