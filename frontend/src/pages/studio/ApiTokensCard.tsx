import { type FormEvent, useEffect, useState } from 'react'
import { Card } from '../../components/ui'
import { API_TOKEN_SCOPE_LABELS, type ApiToken, type ApiTokenScope, errorMessage, studioApi } from '../../studio/api'
import { Field, inputClass, Notice, primaryButton, smallButton } from '../../studio/ui'

const SCOPES = Object.keys(API_TOKEN_SCOPE_LABELS) as ApiTokenScope[]
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es') : '—')

/**
 * Tokens de API (fase 3) en Mi cuenta: para conectar Claude Code al MCP (`/mcp`) o usar la CLI.
 * El token en claro se muestra una sola vez, al crearlo.
 */
export function ApiTokensCard() {
  const [tokens, setTokens] = useState<ApiToken[] | null>(null)
  const [form, setForm] = useState<{ name: string; scopes: ApiTokenScope[]; days: string }>({
    name: 'claude-code',
    scopes: ['jobs:process'],
    days: '',
  })
  const [created, setCreated] = useState<string | null>(null)
  const [status, setStatus] = useState<{ kind: 'idle' | 'saving' | 'error'; message?: string }>({ kind: 'idle' })

  const [version, setVersion] = useState(0)
  const load = () => setVersion((v) => v + 1)
  useEffect(() => {
    let active = true
    studioApi
      .listTokens()
      .then((list) => active && setTokens(list))
      .catch((error: unknown) => active && setStatus({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [version])

  const toggle = (scope: ApiTokenScope) =>
    setForm((f) => ({ ...f, scopes: f.scopes.includes(scope) ? f.scopes.filter((s) => s !== scope) : [...f.scopes, scope] }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setStatus({ kind: 'saving' })
    try {
      const days = Number(form.days)
      const token = await studioApi.createToken({
        name: form.name,
        scopes: form.scopes,
        ...(form.days && days > 0 ? { expiresInDays: days } : {}),
      })
      setCreated(token.token)
      setStatus({ kind: 'idle' })
      load()
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  const remove = async (token: ApiToken) => {
    try {
      await studioApi.deleteToken(token.id)
      load()
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  const mcpUrl = `${window.location.protocol}//${window.location.hostname}:3000/mcp`

  return (
    <Card className="mt-6 p-5">
      <h2 className="mb-1 text-lg font-semibold">Tokens de API</h2>
      <p className="mb-4 text-sm text-slate-500">
        Para que Claude Code procese la cola por MCP (skill <code>/aula-procesar</code>) o para usar la CLI sin tu contraseña.
      </p>

      {created && (
        <div className="mb-4 space-y-2">
          <Notice kind="ok">Copia el token ahora: no se vuelve a mostrar.</Notice>
          <pre className="overflow-x-auto rounded bg-slate-100 p-3 text-xs dark:bg-slate-800">{created}</pre>
          <p className="text-sm text-slate-500">Para registrarlo en Claude Code:</p>
          <pre className="overflow-x-auto rounded bg-slate-100 p-3 text-xs dark:bg-slate-800">
            {`claude mcp add --transport http aula-viva ${mcpUrl} \\\n  --header "Authorization: Bearer ${created}"`}
          </pre>
          <button type="button" className={smallButton} onClick={() => setCreated(null)}>
            Ya lo copié
          </button>
        </div>
      )}

      {tokens && tokens.length > 0 && (
        <table className="mb-5 w-full text-left text-sm">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1 pr-3 font-medium">Nombre</th>
              <th className="py-1 pr-3 font-medium">Permisos</th>
              <th className="py-1 pr-3 font-medium">Último uso</th>
              <th className="py-1 pr-3 font-medium">Vence</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tokens.map((t) => (
              <tr key={t.id} className="border-t border-slate-200 dark:border-slate-700">
                <td className="py-2 pr-3">
                  {t.name}
                  <div className="font-mono text-xs text-slate-400">aula_{t.keyId}_…</div>
                </td>
                <td className="py-2 pr-3 font-mono text-xs">{t.scopes.join(', ')}</td>
                <td className="py-2 pr-3">{date(t.lastUsedAt)}</td>
                <td className="py-2 pr-3">{date(t.expiresAt)}</td>
                <td className="py-2 text-right">
                  <button type="button" className={smallButton} onClick={() => void remove(t)}>
                    Revocar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tokens?.length === 0 && <p className="mb-4 text-sm text-slate-500">Todavía no tienes tokens.</p>}

      <form onSubmit={(e) => void submit(e)} className="max-w-md space-y-4">
        <h3 className="font-semibold">Nuevo token</h3>
        <Field label="Nombre" hint="Para reconocerlo: claude-code, cli, portátil…">
          <input required minLength={2} maxLength={60} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={inputClass} />
        </Field>
        <fieldset className="space-y-1 text-sm">
          <legend className="mb-1 font-medium">Permisos</legend>
          {SCOPES.map((scope) => (
            <label key={scope} className="flex items-center gap-2">
              <input type="checkbox" checked={form.scopes.includes(scope)} onChange={() => toggle(scope)} />
              <span>
                {API_TOKEN_SCOPE_LABELS[scope]} <code className="text-xs text-slate-400">{scope}</code>
              </span>
            </label>
          ))}
        </fieldset>
        <Field label="Días de validez" hint="Vacío: no vence.">
          <input type="number" min={1} max={3650} value={form.days} onChange={(e) => setForm((f) => ({ ...f, days: e.target.value }))} className={inputClass} />
        </Field>
        <button type="submit" disabled={status.kind === 'saving' || form.scopes.length === 0} className={primaryButton}>
          Crear token
        </button>
        {status.kind === 'error' && <Notice kind="error">{status.message}</Notice>}
      </form>
    </Card>
  )
}
