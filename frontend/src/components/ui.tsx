import { type ReactNode, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { reloadCatalog } from '../content'

export function StatusBadge({ status }: { status: string }) {
  if (!status) return null
  const done = /termin|complet|finaliz/i.test(status)
  const tone = done
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{status}</span>
}

export interface Crumb {
  label: string
  to?: string
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Ruta" className="mb-6 text-sm text-slate-500 dark:text-slate-400">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => (
          <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
            {index > 0 && <span aria-hidden>/</span>}
            {item.to ? (
              <Link to={item.to} className="hover:text-indigo-600 dark:hover:text-indigo-400">
                {item.label}
              </Link>
            ) : (
              <span className="text-slate-700 dark:text-slate-200" aria-current="page">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      {children}
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
      {children}
    </p>
  )
}

/** Momento de la última recarga del catálogo pedida por `NotFound` (evita repetirla en bucle). */
let lastNotFoundReload = 0

/**
 * Pantalla de «no encontrado». Antes de rendirse vuelve a pedir el catálogo una vez (lo que se
 * creó después de abrir la app, como una síntesis nueva, todavía no está en memoria); la página
 * que la muestra debe usar `useCatalogVersion()` para repintarse. Ofrece volver a la página
 * anterior y, si se indica, ir al nivel superior (`up`).
 */
export function NotFound({ what, up }: { what: string; up?: { to: string; label: string } }) {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(() => Date.now() - lastNotFoundReload > 10_000)
  useEffect(() => {
    if (!checking) return
    lastNotFoundReload = Date.now()
    let active = true
    reloadCatalog()
      .catch(() => undefined)
      .finally(() => active && setChecking(false))
    return () => {
      active = false
    }
  }, [checking])

  if (checking) return <p className="py-16 text-center text-sm text-slate-500">Buscando…</p>

  // react-router guarda en history.state el índice de la entrada: > 0 = hay una página anterior de la app.
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  const link = 'text-indigo-600 hover:underline dark:text-indigo-400'
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-semibold">{what} no encontrado</h1>
      <p className="mt-2 text-sm text-slate-500">Puede que se haya borrado o movido, o que el enlace esté mal.</p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
        {canGoBack && (
          <button type="button" onClick={() => navigate(-1)} className={link}>
            ← Volver
          </button>
        )}
        {up && (
          <Link to={up.to} className={link}>
            {up.label}
          </Link>
        )}
        {(!up || !canGoBack) && (
          <Link to="/" className={link}>
            Ir al inicio
          </Link>
        )}
      </div>
    </div>
  )
}

/** Enlace «← Volver a …» para regresar a la página anterior en la jerarquía. */
export function BackLink({ to, label, className = '' }: { to: string; label: string; className?: string }) {
  return (
    <Link
      to={to}
      className={`group inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:text-indigo-400 ${className}`}
    >
      <span aria-hidden className="transition-transform group-hover:-translate-x-0.5">
        ←
      </span>
      {label}
    </Link>
  )
}
