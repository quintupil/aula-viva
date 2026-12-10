/**
 * Cliente mínimo del api-gateway para los scripts `aula` (migrar, importar). Solo módulos de Node.
 *
 *   AULA_API_URL    api-gateway (por defecto http://localhost:3000)
 *   AULA_EMAIL      cuenta dueña del contenido
 *   AULA_PASSWORD   se lee del entorno para que no quede en el historial de la terminal
 */
export const API_URL = (process.env.AULA_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '')

export interface AulaSession {
  /** Llama a `/api<path>` con la cookie de sesión. Lanza un Error con el mensaje del servidor. */
  request<T>(method: string, path: string, body?: unknown): Promise<T>
}

const messageOf = async (response: Response) => {
  const text = await response.text()
  try {
    const message = (JSON.parse(text) as { message?: unknown }).message
    return Array.isArray(message) ? message.join('. ') : String(message ?? text)
  } catch {
    return text
  }
}

export async function login(): Promise<AulaSession> {
  const email = process.env.AULA_EMAIL
  const password = process.env.AULA_PASSWORD
  if (!email || !password) throw new Error('Define AULA_EMAIL y AULA_PASSWORD (o usa --dry-run).')
  const response = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!response.ok) throw new Error(`No se pudo iniciar sesión (${response.status}): ${await messageOf(response)}`)
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith('access_token='))
  if (!cookie) throw new Error('El login no devolvió la cookie de sesión.')
  const session = cookie.split(';')[0]

  return {
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      const res = await fetch(`${API_URL}/api${path}`, {
        method,
        headers: { cookie: session, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!res.ok) throw new Error(`${method} ${path} falló (${res.status}): ${await messageOf(res)}`)
      return (res.status === 204 ? undefined : await res.json()) as T
    },
  }
}
