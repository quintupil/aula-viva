import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { errorMessage, type QuestionBankView, studioApi } from '../../studio/api'
import { inputClass, secondaryButton } from '../../studio/ui'

const POLL_MS = 15_000
const DEFAULT_COUNT = 10

/** «9, 10, 12-14» → [9, 10, 12, 13, 14]; null si algo no es un número o un rango. */
function parseChapterList(text: string): number[] | null {
  const out = new Set<number>()
  for (const raw of text.split(/[,\s]+/).filter(Boolean)) {
    const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(raw)
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])]
      if (to < from || to - from > 500) return null
      for (let n = from; n <= to; n++) out.add(n)
    } else if (/^\d+$/.test(raw)) out.add(Number(raw))
    else return null
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * Banco de preguntas del material (fase 6, iteración 1): cuántas hay por capítulo y el botón
 * que pone en la cola `generate_quiz` para Claude Code. Lo generado se aprueba en Revisión.
 */
export function QuestionBankBox({
  materialId,
  quizzesLink,
  onQueued,
  onError,
}: {
  materialId: string
  /** La página de pruebas del material; sin ella (en esa misma página), no se enlaza. */
  quizzesLink?: string
  onQueued: (message: string) => void
  onError: (message: string) => void
}) {
  const [bank, setBank] = useState<QuestionBankView | null>(null)
  const [version, setVersion] = useState(0)
  const [chapters, setChapters] = useState('')
  const [count, setCount] = useState(DEFAULT_COUNT)
  const [busy, setBusy] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])

  // onError cambia en cada render del padre: se lee de una ref para no volver a pedir el banco.
  const reportError = useRef(onError)
  useEffect(() => {
    reportError.current = onError
  })
  useEffect(() => {
    let active = true
    studioApi
      .questionBank(materialId)
      .then((view) => active && setBank(view))
      .catch((error: unknown) => active && reportError.current(errorMessage(error)))
    return () => {
      active = false
    }
  }, [materialId, version])

  // Mientras Claude Code tiene preguntas en la cola, se vuelve a preguntar.
  const queued = bank?.totals.queued ?? 0
  useEffect(() => {
    if (!queued) return
    const timer = setTimeout(() => setVersion((v) => v + 1), POLL_MS)
    return () => clearTimeout(timer)
  }, [queued, version])

  if (!bank) return null
  const label = bank.chapterLabel.toLowerCase()
  const withText = bank.chapters.filter((c) => c.hasText)
  const missing = withText.filter((c) => c.approved + c.draft === 0 && !c.queued).length
  const listed = parseChapterList(chapters)

  const generate = async () => {
    if (listed === null) return
    setBusy(true)
    try {
      const result = await studioApi.generateQuestions(materialId, listed, count)
      setSkipped(result.skipped)
      onQueued(`${result.queued} ${label}(s) a la cola para sus preguntas de prueba (${count} cada uno).`)
      setVersion((v) => v + 1)
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const { totals } = bank
  return (
    <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium">🎯 Preguntas de prueba</h3>
          <p className="text-sm text-slate-500">
            {totals.approved} aprobada(s) · {totals.draft} por revisar · {totals.concepts} concepto(s)
            {totals.queued ? ` · ${totals.queued} ${label}(s) en la cola` : ''}. Preguntas con alternativas y feedback, para las pruebas. Las genera Claude Code (gasta tokens) desde el texto del {label}, también si lo escribiste tú.
          </p>
        </div>
        <span className="flex gap-2">
          {totals.draft > 0 && (
            <Link to="/revision" className={secondaryButton}>
              Revisar
            </Link>
          )}
          {quizzesLink && totals.approved > 0 && (
            <Link to={quizzesLink} className={secondaryButton}>
              Hacer una prueba
            </Link>
          )}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="mb-1 block text-slate-600 dark:text-slate-400">{bank.chapterLabel}s (Nº)</span>
          <input
            value={chapters}
            onChange={(e) => setChapters(e.target.value)}
            placeholder={missing ? `vacío: los ${missing} sin preguntas` : `Nº, p. ej. ${withText[0]?.number ?? 1}`}
            className={`${inputClass} w-56`}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600 dark:text-slate-400">Preguntas por {label}</span>
          <input
            type="number"
            min={1}
            max={30}
            value={count}
            onChange={(e) => setCount(Math.min(Math.max(Number(e.target.value) || 1, 1), 30))}
            className={`${inputClass} w-24`}
          />
        </label>
        <button
          type="button"
          className={secondaryButton}
          disabled={busy || listed === null || (listed.length === 0 && missing === 0)}
          title={`Con números, agrega preguntas nuevas a esos ${label}s aunque ya tengan; vacío, a los que no tienen`}
          onClick={() => void generate()}
        >
          Generar
        </button>
      </div>
      {listed === null && <p className="mt-1 text-sm text-red-600">Escribe números o rangos separados por comas.</p>}

      {withText.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-slate-600 dark:text-slate-400">Por {label}</summary>
          <ul className="mt-2 space-y-0.5">
            {withText.map((c) => (
              <li key={c.nodeId}>
                <span className="font-mono text-xs text-slate-500">Nº {c.number ?? '–'}</span> · {c.title}:{' '}
                <span className="text-slate-500">
                  {c.approved} aprobada(s){c.draft ? ` · ${c.draft} por revisar` : ''} · {c.concepts} concepto(s)
                  {c.queued ? ' · ⏳ en la cola' : ''}
                  {!c.queued && c.busyWith === 'generate_guiding_questions' ? ' · ⏳ preguntas guía en la cola' : ''}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {skipped.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
          {skipped.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
