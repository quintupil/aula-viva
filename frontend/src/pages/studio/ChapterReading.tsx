import { useCallback, useEffect, useRef, useState } from 'react'
import { Card } from '../../components/ui'
import { type ChapterReading as Reading, errorMessage, formatDuration, type MaterialReading, studioApi } from '../../studio/api'
import { Notice, primaryButton, smallButton } from '../../studio/ui'

/** Cada cuánto se guarda el tiempo en el servidor. */
const BEAT_MS = 60_000
/** Sin mover el mouse, teclear ni desplazarse durante este tiempo, el cronómetro se pausa. */
const IDLE_MS = 10 * 60_000
/**
 * Lo que pasa dentro del visor del PDF (un iframe) no llega a esta página: mientras se usa, se
 * espera más antes de pausar, sin contar para siempre si te vas con el PDF abierto.
 */
const PDF_IDLE_MS = 30 * 60_000
/** El visor del PDF tiene el foco o el mouse encima. */
const usingPdf = () =>
  (document.hasFocus() && document.activeElement instanceof HTMLIFrameElement) || document.querySelector('iframe:hover') !== null
const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'] as const

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** `mm:ss` o `h:mm:ss` para el cronómetro. */
const clock = (seconds: number) => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return h ? `${h}:${mmss}` : mmss
}

/**
 * Cronómetro de lectura de una visita a la página del capítulo (D11-a). La visita empieza al
 * cargar la página. Cuenta solo con la pestaña visible y en uso (se pausa tras 10 minutos sin
 * actividad, o 30 leyendo el PDF), guarda el tiempo cada minuto y al salir, y se detiene al marcar «Leído».
 * Sin nada que leer (`hasContent`) no se abre la visita ni se cuenta; empieza cuando el capítulo tiene texto.
 */
function useReadingTimer(nodeId: string, hasContent: boolean, stopped: boolean) {
  const running = hasContent && !stopped
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [paused, setPaused] = useState(false)
  const secondsRef = useRef(0)
  const sessionRef = useRef<string | null>(null)
  // 0 = sin medir todavía: el efecto la inicia al arrancar el cronómetro.
  const lastActivity = useRef(0)

  // Abre la visita. El setTimeout evita una visita fantasma cuando React monta dos veces en desarrollo.
  useEffect(() => {
    if (!hasContent) return
    let active = true
    const timer = setTimeout(() => {
      studioApi
        .startReading(nodeId)
        .then((session) => {
          if (!active) return
          sessionRef.current = session.id
          setSessionId(session.id)
        })
        .catch(() => undefined)
    }, 0)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [nodeId, hasContent])

  const save = useCallback(() => {
    if (sessionRef.current && secondsRef.current > 0) {
      void studioApi.readingBeat(sessionRef.current, secondsRef.current).catch(() => undefined)
    }
  }, [])

  // Cuenta un segundo por segundo con la pestaña visible y actividad reciente.
  useEffect(() => {
    if (!running) return
    lastActivity.current = Date.now()
    const onActivity = () => {
      lastActivity.current = Date.now()
    }
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { passive: true })
    const tick = setInterval(() => {
      const idle = Date.now() - lastActivity.current > (usingPdf() ? PDF_IDLE_MS : IDLE_MS)
      const visible = document.visibilityState === 'visible'
      setPaused(idle || !visible)
      if (!idle && visible) {
        secondsRef.current += 1
        setSeconds(secondsRef.current)
      }
    }, 1000)
    const beat = setInterval(save, BEAT_MS)
    const onHide = () => {
      if (document.visibilityState === 'hidden') save()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', save)
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity)
      clearInterval(tick)
      clearInterval(beat)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', save)
      // Al ir a otra página de la app (o al detenerlo) se guarda lo contado.
      save()
    }
  }, [running, save])

  return { sessionId, seconds, paused, secondsRef }
}

/**
 * Barra de lectura del capítulo (D11-a): cronómetro de esta visita, tiempo total dedicado y el
 * botón «Leído», que registra la hora en que terminaste. Un capítulo sin contenido no lleva
 * cronómetro, pero se puede marcar como leído (p. ej. una clase que viste en video).
 */
export function ChapterReadingBar({
  nodeId,
  reading,
  hasContent,
  onChanged,
}: {
  nodeId: string
  reading: Reading
  /** Hay algo que leer: sin eso, no se mide el tiempo. */
  hasContent: boolean
  onChanged: () => void
}) {
  // Con el capítulo leído en esta visita, el cronómetro se detiene; al desmarcarlo, sigue.
  const [stopped, setStopped] = useState(false)
  const { sessionId, seconds, paused, secondsRef } = useReadingTimer(nodeId, hasContent, stopped)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const markRead = async () => {
    setSaving(true)
    try {
      await studioApi.markRead(nodeId, { sessionId: sessionId ?? undefined, activeSeconds: secondsRef.current })
      setStopped(true)
      setError(null)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const unmark = async () => {
    setSaving(true)
    try {
      await studioApi.unmarkRead(nodeId)
      setStopped(false)
      setError(null)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  // Total = lo de las visitas anteriores (al abrir la página) + lo de esta visita, al segundo.
  const [previousSeconds] = useState(reading.totalSeconds)
  const total = previousSeconds + seconds

  return (
    <Card className="px-6 py-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {hasContent && (
          <span className="flex items-center gap-2" title="Tiempo de esta visita: cuenta con la pestaña visible y se pausa tras 10 minutos sin actividad (30 si estás leyendo el PDF).">
            <span aria-hidden>⏱</span>
            <span className="font-mono text-lg tabular-nums" aria-label={`Esta visita: ${formatDuration(seconds)}`}>
              {clock(seconds)}
            </span>
            <span className="text-xs text-slate-500">{stopped ? 'detenido' : paused ? 'en pausa' : 'esta visita'}</span>
          </span>
        )}
        {!hasContent && total === 0 && <span className="text-sm text-slate-500">El tiempo se mide cuando el capítulo tenga contenido.</span>}
        {(hasContent || total > 0) && (
          <span className="text-sm text-slate-600 dark:text-slate-300">
            Dedicado a este capítulo: <strong>{formatDuration(total)}</strong>
            {reading.sessions > 1 && <span className="text-xs text-slate-400"> · {reading.sessions} visitas</span>}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {reading.readAt ? (
            <>
              <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">✓ Leído el {formatDateTime(reading.readAt)}</span>
              <button type="button" className={smallButton} disabled={saving} onClick={() => void unmark()}>
                Desmarcar
              </button>
            </>
          ) : (
            <button type="button" className={primaryButton} disabled={saving} onClick={() => void markRead()}>
              {saving ? 'Guardando…' : '✓ Marcar como leído'}
            </button>
          )}
        </span>
      </div>
      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
    </Card>
  )
}

/**
 * Resumen de lectura del material (D11-a): capítulos leídos sobre el total, como un medidor, y
 * las horas dedicadas. No se muestra si el material no tiene capítulos.
 */
export function MaterialReadingSummary({ materialId }: { materialId: string }) {
  const [reading, setReading] = useState<MaterialReading | null>(null)

  useEffect(() => {
    let active = true
    studioApi
      .materialReading(materialId)
      .then((r) => active && setReading(r))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [materialId])

  if (!reading || reading.chapters === 0) return null
  const percent = Math.round((reading.read / reading.chapters) * 100)

  return (
    <Card className="mb-6 px-6 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
        <span>
          📖 <strong>{reading.read}</strong> de {reading.chapters} capítulos leídos · {percent} %
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          ⏱ <strong>{formatDuration(reading.totalSeconds)}</strong> de lectura
          {reading.lastReadAt && (
            <span className="text-xs text-slate-400"> · último leído el {new Date(reading.lastReadAt).toLocaleDateString('es')}</span>
          )}
        </span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-indigo-100 dark:bg-indigo-950"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={reading.chapters}
        aria-valuenow={reading.read}
        aria-label="Capítulos leídos"
      >
        <div className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400" style={{ width: `${percent}%` }} />
      </div>
    </Card>
  )
}
