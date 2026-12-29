import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Card, EmptyState } from '../../components/ui'
import { type ChapterTextsView, errorMessage, studioApi, type TextBase, type TextJob, type TextKind } from '../../studio/api'
import { dangerButton, Notice, primaryButton, secondaryButton } from '../../studio/ui'
import { ArtifactCard } from './ChapterArtifactCard'
import { CompareTexts } from './CompareTexts'

const POLL_MS = 15_000

type View = 'texto' | 'formateado' | 'traduccion' | 'sintesis' | 'resumen' | 'comparar'

const TEXTS: Record<TextKind, { view: View; label: string; icon: string; verb: string; again: string; about: string }> = {
  formatted_text: {
    view: 'formateado',
    label: 'Texto formateado',
    icon: '✨',
    verb: 'Pedir el formateo',
    again: 'Volver a formatear',
    about: 'El mismo texto en su idioma, con la puntuación corregida, en párrafos y sin muletillas ni repeticiones. No resume ni cambia lo que se dijo.',
  },
  translation: {
    view: 'traduccion',
    label: 'Traducción',
    icon: '🌐',
    verb: 'Pedir la traducción',
    again: 'Volver a traducir',
    about: 'El texto completo en el otro idioma, párrafo por párrafo, para leerlo al lado del original: del español al inglés, o al español si está en otro idioma.',
  },
  synthesis: {
    view: 'sintesis',
    label: 'Síntesis',
    icon: '🧠',
    verb: 'Pedir la síntesis',
    again: 'Volver a sintetizar',
    about: 'Conceptos clave, desarrollo y puntos a recordar, para repasar sin releer el capítulo.',
  },
  digest: {
    view: 'resumen',
    label: 'Resumen',
    icon: '⚡',
    verb: 'Pedir el resumen',
    again: 'Volver a resumir',
    about: 'Lo esencial en dos minutos: unos pocos párrafos y las ideas para recordar.',
  },
}
const BASES: Record<TextBase, string> = { text: 'el texto del capítulo', formatted: 'el texto formateado', original: 'el texto original' }
const KINDS = Object.keys(TEXTS) as TextKind[]
const MARK_TITLES: Record<string, string> = { '⏳': 'En la cola', '●': 'Borrador por revisar', '✓': 'Listo' }
const isActive = (job: TextJob | null) => job?.status === 'queued' || job?.status === 'claimed'
const thousands = (n: number) => n.toLocaleString('es')

/**
 * Los textos del capítulo (D15): el que adaptas tú (`children`) y los que Claude Code hace desde él,
 * a pedido: texto formateado, traducción, síntesis y resumen, cada uno con su historial, más la comparación del
 * original con su traducción. El elegido queda en la dirección (`?texto=`).
 */
export function ChapterTexts({
  nodeId,
  courseId,
  summaryId,
  onChanged,
  children,
}: {
  nodeId: string
  courseId: string
  /** Versión vigente del texto del capítulo: si cambia, cambia lo que se puede pedir. */
  summaryId: string | null
  /** El texto del capítulo cambió desde la comparación. */
  onChanged: () => Promise<void>
  children: ReactNode
}) {
  const [data, setData] = useState<ChapterTextsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [params, setParams] = useSearchParams()
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let active = true
    studioApi
      .chapterTexts(nodeId)
      .then((d) => {
        if (!active) return
        setData(d)
        setError(null)
      })
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [nodeId, version, summaryId])

  // Mientras Claude Code tiene algo de este capítulo, se vuelve a preguntar.
  const waiting = data !== null && KINDS.some((k) => isActive(data.texts[k].job))
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => document.visibilityState === 'visible' && reload(), POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, reload])

  const options: { view: View; label: string; mark?: string }[] = [
    { view: 'texto', label: '📄 Texto del capítulo' },
    ...KINDS.map((k) => {
      const item = data?.texts[k]
      const mark = isActive(item?.job ?? null) ? '⏳' : item?.text?.reviewStatus === 'draft' ? '●' : item?.text ? '✓' : undefined
      return { view: TEXTS[k].view, label: `${TEXTS[k].icon} ${TEXTS[k].label}`, mark }
    }),
    ...(data?.comparable ? [{ view: 'comparar' as const, label: '⇄ Original y traducción' }] : []),
  ]
  const view = options.find((o) => o.view === params.get('texto'))?.view ?? 'texto'
  const setView = (next: View) =>
    setParams(
      (prev) => {
        const query = new URLSearchParams(prev)
        if (next === 'texto') query.delete('texto')
        else query.set('texto', next)
        return query
      },
      { replace: true },
    )

  return (
    <div>
      <div role="group" aria-label="Textos del capítulo" className="mb-4 flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.view}
            type="button"
            aria-pressed={o.view === view}
            onClick={() => setView(o.view)}
            className={`rounded-full border px-3 py-1 text-sm ${
              o.view === view
                ? 'border-indigo-600 bg-indigo-50 font-medium text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-300'
                : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {o.label}
            {o.mark && (
              <span className="ml-1 text-xs" title={MARK_TITLES[o.mark]}>
                {o.mark}
              </span>
            )}
          </button>
        ))}
      </div>
      {error && (
        <div className="mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {/* Sigue montado al mirar otro texto: no se pierde una edición a medias. */}
      <div hidden={view !== 'texto'}>{children}</div>
      {data &&
        KINDS.map((kind) => (
          <div key={kind} hidden={view !== TEXTS[kind].view}>
            <RequestedText nodeId={nodeId} courseId={courseId} kind={kind} data={data} onChanged={reload} onCompare={() => setView('comparar')} />
          </div>
        ))}
      {view === 'comparar' && (
        <CompareTexts
          nodeId={nodeId}
          courseId={courseId}
          onSaved={async () => {
            reload()
            await onChanged()
          }}
        />
      )}
    </div>
  )
}

/** El texto formateado, la traducción, la síntesis o el resumen: pedirlo, esperarlo, revisarlo y leerlo. */
function RequestedText({
  nodeId,
  courseId,
  kind,
  data,
  onChanged,
  onCompare,
}: {
  nodeId: string
  courseId: string
  kind: TextKind
  data: ChapterTextsView
  onChanged: () => void
  onCompare: () => void
}) {
  const info = TEXTS[kind]
  const { text, job } = data.texts[kind]
  const [asking, setAsking] = useState(false)
  const [from, setFrom] = useState<TextBase | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      setAsking(false)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  // El formateado se hace desde los otros dos, no desde sí mismo.
  const available = (Object.keys(BASES) as TextBase[]).filter((b) => data.bases[b] && !(kind === 'formatted_text' && b === 'formatted'))
  const base = (from && available.includes(from) ? from : null) ?? data.suggested[kind]
  const chosen = base && data.bases[base]
  const form = chosen ? (
    <div className="space-y-3 text-left">
      {available.length > 1 && (
        <fieldset className="text-sm">
          <legend className="mb-1 font-medium">Desde</legend>
          {available.map((b) => (
            <label key={b} className="mr-4 inline-flex items-center gap-1.5">
              <input type="radio" name={`desde-${kind}`} checked={base === b} onChange={() => setFrom(b)} />
              {BASES[b]} ({thousands(data.bases[b]!.characters)} caracteres,{' '}
              {data.bases[b]!.spanish ? 'en español' : 'en otro idioma'})
            </label>
          ))}
        </fieldset>
      )}
      {kind !== 'formatted_text' && data.texts.formatted_text.text?.reviewStatus === 'draft' && (
        <p className="text-sm text-slate-500">Para hacerlo desde el texto formateado, primero aprueba su borrador.</p>
      )}
      {kind === 'translation' && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Se traducirá {chosen.spanish ? 'del español al ' : 'al '}
          <strong>{chosen.spanish ? 'inglés' : 'español'}</strong>.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primaryButton} disabled={busy} onClick={() => void act(() => studioApi.requestChapterText(nodeId, kind, base))}>
          {info.icon} {text ? info.again : info.verb}
        </button>
        {text && (
          <button type="button" className={secondaryButton} onClick={() => setAsking(false)}>
            Cancelar
          </button>
        )}
        <span className="text-xs text-slate-500">Queda en la cola: gasta tokens solo cuando lo procesas en Claude Code.</span>
      </div>
    </div>
  ) : null

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {job && isActive(job) && (
        <QueuedText job={job} code={data.materialCode} busy={busy} onCancel={() => void act(() => studioApi.cancelJob(job.id))} />
      )}
      {job?.status === 'failed' && (
        <Notice kind="error">Claude Code no pudo hacerlo{job.error ? `: ${job.error}` : ''}. Puedes volver a pedirlo.</Notice>
      )}
      {text ? (
        <>
          {asking && <Card className="p-4">{form}</Card>}
          {text.reviewStatus === 'draft' && (
            <Notice kind="info">
              Es un borrador de Claude Code. Revísalo y apruébalo aquí mismo, o edítalo: al guardar queda aprobado.
              {text.version > 1 && ' Si lo descartas, vuelve la versión anterior.'}
            </Notice>
          )}
          <ArtifactCard
            key={text.id}
            nodeId={nodeId}
            courseId={courseId}
            kind={kind}
            label={info.label}
            artifact={text}
            onSaved={onChanged}
            actions={
              <>
                {text.reviewStatus === 'draft' && (
                  <>
                    <button type="button" className={primaryButton} disabled={busy} onClick={() => void act(() => studioApi.approveArtifact(text.id))}>
                      Aprobar
                    </button>
                    <button type="button" className={dangerButton} disabled={busy} onClick={() => void act(() => studioApi.discardArtifact(text.id))}>
                      Descartar
                    </button>
                  </>
                )}
                {kind === 'translation' && (
                  <button type="button" className={secondaryButton} onClick={onCompare}>
                    ⇄ Comparar
                  </button>
                )}
                {!isActive(job) && !asking && chosen && (
                  <button type="button" className={secondaryButton} onClick={() => setAsking(true)}>
                    ↻ {info.again}
                  </button>
                )}
              </>
            }
          />
        </>
      ) : (
        !isActive(job) &&
        (form ? (
          <Card className="p-6">
            <h2 className="font-semibold">
              {info.icon} {info.label}
            </h2>
            <p className="mt-1 mb-4 text-sm text-slate-500">{info.about}</p>
            {form}
          </Card>
        ) : (
          <EmptyState>Primero agrega el texto del capítulo o aprueba su borrador: de ahí sale este texto.</EmptyState>
        ))
      )}
    </div>
  )
}

function QueuedText({ job, code, busy, onCancel }: { job: TextJob; code: string | null; busy: boolean; onCancel: () => void }) {
  const [copied, setCopied] = useState(false)
  const command = code ? `/aula-procesar ${code}` : '/aula-procesar'
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Sin permiso para el portapapeles: el comando está a la vista para copiarlo a mano.
    }
  }
  return (
    <div role="status" className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900">
      {job.status === 'claimed' ? (
        <>⏳ Claude Code lo está haciendo{job.progress ? `: ${job.progress.done} de ${job.progress.total} párrafos` : '…'}</>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          ⏳ En la cola. En Claude Code, escribe <code className="rounded bg-slate-200 px-1.5 py-0.5 dark:bg-slate-800">{command}</code>
          <button type="button" className={secondaryButton} onClick={() => void copy()}>
            {copied ? '✓ Copiado' : 'Copiar'}
          </button>
          <button type="button" className={secondaryButton} disabled={busy} onClick={onCancel}>
            Sacar de la cola
          </button>
        </span>
      )}
    </div>
  )
}
