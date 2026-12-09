import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from './AuthContext'

export function FullPageSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Cargando">
      <div className="size-8 animate-spin rounded-full border-4 border-slate-300 border-t-indigo-600" />
    </div>
  )
}

/** Solo deja pasar con sesión; si no, va a /login y recuerda a dónde volver. */
export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()

  if (user === undefined) return <FullPageSpinner />
  if (user === null) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

/**
 * Para /login y /register: con sesión iniciada no tiene sentido mostrarlas.
 * Al iniciar sesión, este componente es el que redirige a la página que se pidió.
 */
export function GuestRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()
  if (user === undefined) return <FullPageSpinner />
  if (user) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from ?? "/"} replace />
  }
  return children
}
