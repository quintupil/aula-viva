import { type FormEvent, useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { Breadcrumbs, Card } from '../../components/ui'
import { errorMessage, studioApi } from '../../studio/api'
import { Field, inputClass, Notice, primaryButton } from '../../studio/ui'
import { ApiTokensCard } from './ApiTokensCard'

/** Mi cuenta (`/cuenta`): datos de la sesión, cambio de contraseña y tokens de API. */
export function AccountPage() {
  const { user } = useAuth()
  const [form, setForm] = useState({ current: '', next: '', repeat: '' })
  const [status, setStatus] = useState<{ kind: 'idle' | 'saving' | 'ok' | 'error'; message?: string }>({ kind: 'idle' })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (form.next !== form.repeat) {
      setStatus({ kind: 'error', message: 'Las contraseñas nuevas no coinciden.' })
      return
    }
    setStatus({ kind: 'saving' })
    try {
      await studioApi.changePassword(form.current, form.next)
      setForm({ current: '', next: '', repeat: '' })
      setStatus({ kind: 'ok', message: 'Contraseña cambiada. Úsala la próxima vez que inicies sesión.' })
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }))

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Mi cuenta' }]} />
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Mi cuenta</h1>
      <Card className="mb-6 p-5 text-sm">
        <p>
          <span className="text-slate-500">Nombre:</span> {user?.name}
        </p>
        <p>
          <span className="text-slate-500">Correo:</span> {user?.email}
        </p>
      </Card>
      <Card className="max-w-md p-5">
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <h2 className="text-lg font-semibold">Cambiar contraseña</h2>
          <Field label="Contraseña actual">
            <input type="password" required autoComplete="current-password" value={form.current} onChange={set('current')} className={inputClass} />
          </Field>
          <Field label="Contraseña nueva" hint="Al menos 8 caracteres.">
            <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={form.next} onChange={set('next')} className={inputClass} />
          </Field>
          <Field label="Repite la contraseña nueva">
            <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={form.repeat} onChange={set('repeat')} className={inputClass} />
          </Field>
          <button type="submit" disabled={status.kind === 'saving'} className={primaryButton}>
            Cambiar contraseña
          </button>
          {(status.kind === 'ok' || status.kind === 'error') && <Notice kind={status.kind}>{status.message}</Notice>}
        </form>
      </Card>
      <ApiTokensCard />
    </div>
  )
}
