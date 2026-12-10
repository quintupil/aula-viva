export interface User {
  id: string
  email: string
  name: string
  createdAt: string
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const messageFrom = (body: unknown, status: number): string => {
  const message = (body as { message?: unknown } | null)?.message
  if (Array.isArray(message)) return message.join('. ')
  if (typeof message === 'string' && message) return message
  return status >= 500 ? 'El servidor no está disponible. Intenta de nuevo más tarde.' : 'Error inesperado'
}

/** Llamadas al api-gateway. La sesión viaja en una cookie httpOnly (mismo origen vía proxy). */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...init,
    })
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor')
  }
  if (response.status === 204) return undefined as T
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(response.status, messageFrom(body, response.status))
  return body as T
}

export const authApi = {
  me: () => request<{ user: User }>('/auth/me').then((r) => r.user),
  login: (email: string, password: string) =>
    request<{ user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }).then((r) => r.user),
  register: (name: string, email: string, password: string) =>
    request<{ user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }).then((r) => r.user),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
}
