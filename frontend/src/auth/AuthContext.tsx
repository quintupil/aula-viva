import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { ApiError, authApi, type User } from './api'

interface AuthState {
  /** undefined mientras se consulta la sesión; null sin sesión. */
  user: User | null | undefined
  /** Error al consultar la sesión (p. ej. backend apagado), distinto de "no hay sesión". */
  sessionError: string | null
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [sessionError, setSessionError] = useState<string | null>(null)

  useEffect(() => {
    authApi
      .me()
      .then(setUser)
      .catch((error: unknown) => {
        setUser(null)
        if (!(error instanceof ApiError && error.status === 401)) {
          setSessionError(error instanceof Error ? error.message : 'Error inesperado')
        }
      })
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    setUser(await authApi.login(email, password))
    setSessionError(null)
  }, [])

  const register = useCallback(async (name: string, email: string, password: string) => {
    setUser(await authApi.register(name, email, password))
    setSessionError(null)
  }, [])

  const logout = useCallback(async () => {
    await authApi.logout().catch(() => undefined)
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, sessionError, login, register, logout }),
    [user, sessionError, login, register, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// oxlint-disable-next-line react/only-export-components
export function useAuth(): AuthState {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return context
}
