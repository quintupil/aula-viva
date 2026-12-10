import { type ReactNode, useEffect, useState } from 'react'
import { FullPageSpinner } from '../auth/ProtectedRoute'
import { clearCatalog, reloadCatalog } from '.'

/**
 * Carga el catálogo del usuario (GET /api/catalog) antes de mostrar las páginas privadas,
 * que lo leen de forma síncrona (findCourse, platforms...). Si falla, ofrece reintentar.
 * Al cerrar sesión, ProtectedRoute lo desmonta y el catálogo se vacía; el siguiente
 * usuario carga el suyo al montarse de nuevo.
 */
export function CatalogGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' } | { status: 'error'; message: string }>({
    status: 'loading',
  })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    reloadCatalog()
      .then(() => active && setState({ status: 'ready' }))
      .catch((error: unknown) => {
        if (active) setState({ status: 'error', message: error instanceof Error ? error.message : 'Error inesperado' })
      })
    return () => {
      active = false
      clearCatalog()
    }
  }, [attempt])

  if (state.status === 'loading') return <FullPageSpinner />
  if (state.status === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-slate-700 dark:text-slate-300">No se pudo cargar el catálogo: {state.message}</p>
        <button
          type="button"
          onClick={() => {
            setState({ status: 'loading' })
            setAttempt((n) => n + 1)
          }}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Reintentar
        </button>
      </div>
    )
  }
  return children
}
