import { type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { inSafeArea, type Placement } from './safeArea'

interface Position {
  top: number
  left: number
  placement: Placement
  /** Posición horizontal de la flecha dentro del tooltip (px). */
  arrow: number
}

const GAP = 10 // distancia entre el elemento y el tooltip
const MARGIN = 8 // margen mínimo con los bordes de la ventana
const DELAY = 120 // ms antes de mostrarse, para no parpadear al pasar el mouse
const GRACE = 600 // ms que el mouse puede quedarse quieto a medio camino antes de cerrar

// ---------- Componente ----------

/**
 * Tooltip moderno: se abre con hover o foco (teclado), se cierra con Escape, al salir o al hacer
 * scroll. Se dibuja en un portal con posición fija para que no lo recorten contenedores con
 * overflow (p. ej. la tabla con scroll horizontal). Se ubica arriba y, si no cabe, abajo.
 *
 * Con `hoverable`, el contenido es interactivo (p. ej. un botón «Copiar»): al salir del
 * elemento, el tooltip sigue abierto mientras el mouse avance hacia él por el triángulo seguro,
 * y se cierra si se desvía, si se queda quieto más de GRACE ms a medio camino o al salir del tooltip.
 */
export function Tooltip({
  content,
  label,
  children,
  interactive = false,
  hoverable = false,
}: {
  content: ReactNode
  label?: string
  children: ReactNode
  /** true si children ya es enfocable (un enlace): el envoltorio no agrega su propio foco ni subrayado. */
  interactive?: boolean
  /** true si el contenido tiene controles: el mouse puede entrar al tooltip para usarlos. */
  hoverable?: boolean
}) {
  const id = useId()
  const triggerRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const stopTracking = useRef<(() => void) | null>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<Position | null>(null)

  const cancelTracking = () => {
    stopTracking.current?.()
    stopTracking.current = null
  }
  const show = () => {
    cancelTracking()
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(true), DELAY)
  }
  const hide = () => {
    cancelTracking()
    window.clearTimeout(timer.current)
    setOpen(false)
    setPosition(null)
  }

  /** Al salir del elemento: con hoverable, vigila si el mouse va hacia el tooltip. */
  const onTriggerLeave = (e: ReactMouseEvent) => {
    const tip = tipRef.current
    if (!hoverable || !tip || !position) return hide()
    window.clearTimeout(timer.current)
    const exit = { x: e.clientX, y: e.clientY }
    const box = tip.getBoundingClientRect()
    // Se cierra si el mouse se detiene GRACE ms sin llegar; cada avance hacia el tooltip reinicia el plazo.
    let grace = window.setTimeout(hide, GRACE)
    const onMove = (ev: MouseEvent) => {
      if (!inSafeArea({ x: ev.clientX, y: ev.clientY }, exit, box, position.placement)) return hide()
      window.clearTimeout(grace)
      grace = window.setTimeout(hide, GRACE)
    }
    document.addEventListener('mousemove', onMove)
    stopTracking.current = () => {
      document.removeEventListener('mousemove', onMove)
      window.clearTimeout(grace)
    }
  }

  /** Al salir del tooltip: se cierra, salvo que vuelva al elemento (que lo mantiene abierto). */
  const onTipLeave = (e: ReactMouseEvent) => {
    const to = e.relatedTarget
    if (to instanceof Node && triggerRef.current?.contains(to)) return
    hide()
  }

  // Mide el tooltip (ya montado, invisible) y lo ubica antes de pintarlo.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !tipRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = tipRef.current
    const placement: Placement = rect.top - height - GAP < MARGIN ? 'bottom' : 'top'
    const center = rect.left + rect.width / 2
    const left = Math.min(Math.max(center - width / 2, MARGIN), window.innerWidth - width - MARGIN)
    setPosition({
      top: placement === 'top' ? rect.top - height - GAP : rect.bottom + GAP,
      left,
      placement,
      arrow: Math.min(Math.max(center - left, 12), width - 12),
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [open])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      stopTracking.current?.()
    },
    [],
  )

  return (
    <>
      <span
        ref={triggerRef}
        tabIndex={interactive ? undefined : 0}
        aria-describedby={open ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={onTriggerLeave}
        onFocus={show}
        onBlur={(e) => {
          // Un clic dentro del tooltip (p. ej. en «Copiar») no debe cerrarlo.
          if (e.relatedTarget instanceof Node && tipRef.current?.contains(e.relatedTarget)) return
          hide()
        }}
        className={
          interactive
            ? 'inline-block'
            : 'cursor-help rounded-sm underline decoration-slate-300 decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:decoration-slate-600'
        }
      >
        {children}
      </span>
      {open &&
        createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            onMouseEnter={hoverable ? cancelTracking : undefined}
            onMouseLeave={hoverable ? onTipLeave : undefined}
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              visibility: position ? 'visible' : 'hidden',
              // Entra desde el lado del elemento: sube si está abajo, baja si está arriba.
              ['--tooltip-shift' as string]: position?.placement === 'bottom' ? '-4px' : '4px',
            }}
            className={`fixed z-50 max-w-xs rounded-xl bg-slate-900/95 px-3.5 py-2.5 text-sm text-white shadow-xl ring-1 shadow-slate-900/20 ring-white/10 backdrop-blur-sm dark:bg-slate-700/95 ${
              hoverable ? '' : 'pointer-events-none'
            } ${position ? 'animate-[tooltip-in_160ms_ease-out] motion-reduce:animate-none' : ''}`}
          >
            {label && (
              <span className="mb-0.5 block text-[10px] font-semibold tracking-wider text-indigo-300 uppercase">{label}</span>
            )}
            <span className="block leading-snug">{content}</span>
            {/* Flecha */}
            <span
              aria-hidden
              style={{ left: position?.arrow ?? 0 }}
              className={`absolute size-2.5 -translate-x-1/2 rotate-45 bg-slate-900/95 dark:bg-slate-700/95 ${
                position?.placement === 'bottom' ? '-top-1' : '-bottom-1'
              }`}
            />
          </div>,
          document.body,
        )}
    </>
  )
}
