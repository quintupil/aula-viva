import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Breadcrumbs, Card, EmptyState } from '../../components/ui'
import { coursePath, notebooks, useCatalogVersion } from '../../content'
import { errorMessage, JOB_STATUS_LABELS, JOB_TASK_LABELS, type JobStatus, type JobView, studioApi } from '../../studio/api'
import { inputClass, JobBadge, Notice, smallButton } from '../../studio/ui'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : '—')

/**
 * Cola de trabajos de todos los cursos (`/cola`). En la fase 2 nadie los toma todavía:
 * quedan «En cola» hasta que la fase 3 conecte a Claude Code por MCP.
 */
export function QueuePage() {
  useCatalogVersion()
  const [params, setParams] = useSearchParams()
  const status = (params.get('estado') as JobStatus | null) ?? undefined
  const materialId = params.get('material') ?? undefined
  const [jobs, setJobs] = useState<JobView[] | null>(null)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  // Cambia después de cada acción para volver a pedir la lista.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    studioApi
      .jobs({ status, materialId })
      .then((list) => active && setJobs(list))
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [status, materialId, version])

  const act = async (action: () => Promise<unknown>, ok: string) => {
    try {
      await action()
      setFlash({ kind: 'ok', message: ok })
      setVersion((v) => v + 1)
    } catch (error) {
      setFlash({ kind: 'error', message: errorMessage(error) })
    }
  }

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const courses = notebooks.flatMap((n) => n.materials)
  const courseOf = (id: string) => courses.find((c) => c.materialId === id)

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Cola de trabajos' }]} />
      <h1 className="text-2xl font-bold tracking-tight">Cola de trabajos</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        Cada texto cargado deja en cola la tarea de su plantilla (p. ej. «Formatear y sintetizar»). Desde la fase 3 los tomará Claude Code
        (/aula-procesar); mientras, puedes cancelarlos o reintentarlos.
      </p>

      <div className="mb-4 flex flex-wrap gap-3">
        <select aria-label="Estado" value={status ?? ''} onChange={(e) => setFilter('estado', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Todos los estados</option>
          {(Object.keys(JOB_STATUS_LABELS) as JobStatus[]).map((s) => (
            <option key={s} value={s}>
              {JOB_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select aria-label="Material" value={materialId ?? ''} onChange={(e) => setFilter('material', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Todos los materiales</option>
          {notebooks.map((n) => (
            <optgroup key={n.id} label={n.title}>
              {n.materials.map((c) => (
                <option key={c.materialId} value={c.materialId}>
                  {c.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      {jobs === null ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : jobs.length === 0 ? (
        <EmptyState>No hay trabajos con este filtro.</EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3 font-medium">Elemento</th>
                <th className="px-4 py-3 font-medium">Tarea</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium">Creado</th>
                <th className="px-4 py-3 font-medium">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {jobs.map((job) => {
                const course = courseOf(job.material.id)
                return (
                  <tr key={job.id}>
                    <td className="px-4 py-3">
                      <span className="block font-medium">
                        {job.node ? `${job.node.number ?? ''}. ${job.node.title}` : '—'}
                      </span>
                      {course ? (
                        <Link to={`${coursePath(course)}/estructura`} className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                          {job.material.notebookTitle} › {job.material.title}
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-500">{job.material.notebookTitle} › {job.material.title}</span>
                      )}
                      {job.error && <span className="mt-1 block text-xs text-slate-500">{job.error}</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{JOB_TASK_LABELS[job.task] ?? job.task}</td>
                    <td className="px-4 py-3">
                      <JobBadge status={job.status} />
                      {job.attempts > 0 && <span className="ml-1 text-xs text-slate-400">{job.attempts}/{job.maxAttempts}</span>}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{when(job.createdAt)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {job.status === 'queued' && (
                        <button type="button" className={smallButton} onClick={() => void act(() => studioApi.cancelJob(job.id), 'Trabajo cancelado; la transcripción quedó descartada.')}>
                          Cancelar
                        </button>
                      )}
                      {(job.status === 'failed' || job.status === 'cancelled') && (
                        <button type="button" className={smallButton} onClick={() => void act(() => studioApi.retryJob(job.id), 'Trabajo de vuelta en la cola.')}>
                          Reintentar
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
