import type { ReactNode } from 'react'
import { type JobStatus, JOB_STATUS_LABELS, type SourceStatus, SOURCE_STATUS_LABELS } from './api'

export const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900'
export const primaryButton =
  'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60'
export const secondaryButton =
  'rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800'
export const dangerButton =
  'rounded-lg border border-rose-300 px-3 py-1.5 text-sm text-rose-700 hover:bg-rose-50 disabled:opacity-60 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950'
export const smallButton =
  'rounded-md px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-60 dark:hover:bg-slate-800'

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`block space-y-1 text-sm ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

/** Mensaje de resultado de una acción (éxito o error). */
export function Notice({ kind, children }: { kind: 'ok' | 'error' | 'info'; children: ReactNode }) {
  const tone = {
    ok: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
    error: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300',
    info: 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
  }[kind]
  return (
    <p role={kind === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${tone}`}>
      {children}
    </p>
  )
}

const SOURCE_TONE: Record<SourceStatus, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  processing: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  processed: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  failed: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
  discarded: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
}
const JOB_TONE: Record<JobStatus, string> = {
  queued: SOURCE_TONE.pending,
  claimed: SOURCE_TONE.processing,
  completed: SOURCE_TONE.approved,
  failed: SOURCE_TONE.failed,
  cancelled: SOURCE_TONE.discarded,
}

const pill = 'inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap'

export const SourceBadge = ({ status }: { status: SourceStatus }) => (
  <span className={`${pill} ${SOURCE_TONE[status]}`}>{SOURCE_STATUS_LABELS[status]}</span>
)
export const JobBadge = ({ status }: { status: JobStatus }) => (
  <span className={`${pill} ${JOB_TONE[status]}`}>{JOB_STATUS_LABELS[status]}</span>
)

