/** Llamadas de la fase 2 al api-gateway: cuadernos, estructura, transcripciones, cola y revisión. */
import { request } from '../auth/api'

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Error inesperado')

export type NotebookStatus = 'planned' | 'in_progress' | 'paused' | 'completed' | 'archived'
export type SourceStatus = 'pending' | 'processing' | 'processed' | 'approved' | 'failed' | 'discarded'
export type JobStatus = 'queued' | 'claimed' | 'completed' | 'failed' | 'cancelled'

export const NOTEBOOK_STATUS_LABELS: Record<NotebookStatus, string> = {
  planned: 'Pendiente',
  in_progress: 'En curso',
  paused: 'Pausado',
  completed: 'Terminado',
  archived: 'Archivado',
}
export const SOURCE_STATUS_LABELS: Record<SourceStatus, string> = {
  pending: 'Pendiente',
  processing: 'Procesando',
  processed: 'Por revisar',
  approved: 'Aprobado',
  failed: 'Error',
  discarded: 'Descartado',
}
export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: 'En cola',
  claimed: 'Tomado',
  completed: 'Completado',
  failed: 'Fallido',
  cancelled: 'Cancelado',
}
export const JOB_TASK_LABELS: Record<string, string> = { format_and_summarize: 'Formatear y sintetizar' }

export interface ChapterRow {
  id: string
  number: number | null
  title: string
  slug: string | null
  hasSummary: boolean
  source: { id: string; status: SourceStatus; statusReason: string | null; chars: number; updatedAt: string } | null
  job: { id: string; status: JobStatus; error: string | null } | null
}
export interface SectionRow {
  id: string
  number: number | null
  title: string
  slug: string | null
  chapters: ChapterRow[]
}
export interface NotebookDetail {
  id: string
  code: string | null
  title: string
  shortTitle: string | null
  status: NotebookStatus
  categorySlug: string | null
  startDate: string | null
  repoUrl: string | null
  courseUrl: string | null
}
export interface OutlineView {
  notebook: NotebookDetail
  sections: SectionRow[]
  looseChapters: ChapterRow[]
}
export interface OutlineImportResult {
  dryRun: boolean
  sections: { created: number; existing: number }
  chapters: { created: number; existing: number }
  parsed: { number: number; title: string; chapters: { number: number; title: string }[] }[]
  warnings: string[]
}
export interface JobView {
  id: string
  task: string
  processor: string
  status: JobStatus
  attempts: number
  maxAttempts: number
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  notebook: { id: string; code: string | null; title: string }
  node: { id: string; number: number | null; title: string } | null
  sourceId: string | null
}
export interface ReviewItem {
  id: string
  kind: string
  title: string
  version: number
  generatedBy: string
  contentMd: string
  createdAt: string
  notebook: { id: string; code: string | null; title: string }
  node: { id: string; number: number | null; title: string } | null
}
export interface SourceDetail {
  id: string
  title: string
  status: SourceStatus
  statusReason: string | null
  rawText: string
  updatedAt: string
}

export interface NotebookForm {
  title: string
  shortName?: string
  categorySlug: string
  status: NotebookStatus
  startDate: string
  repoUrl: string
  courseUrl: string
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})
const query = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString()
  return q ? `?${q}` : ''
}

export const studioApi = {
  createCategory: (name: string) => request<{ id: string; slug: string; name: string }>('/categories', json('POST', { name })),
  createNotebook: (form: NotebookForm) => request<{ id: string; code: string }>('/notebooks', json('POST', form)),
  updateNotebook: (id: string, form: Partial<NotebookForm> & { shortTitle?: string }) =>
    request<{ id: string; code: string }>(`/notebooks/${id}`, json('PATCH', form)),
  deleteNotebook: (id: string) => request<void>(`/notebooks/${id}`, json('DELETE')),

  outline: (id: string) => request<OutlineView>(`/notebooks/${id}/outline`),
  importOutline: (id: string, text: string, dryRun: boolean) =>
    request<OutlineImportResult>(`/notebooks/${id}/outline/import`, json('POST', { text, dryRun })),
  createNode: (id: string, body: { kind: 'section' | 'chapter'; title: string; number?: number; parentId?: string }) =>
    request<{ id: string }>(`/notebooks/${id}/nodes`, json('POST', body)),
  updateNode: (id: string, body: { title?: string; number?: number; parentId?: string | null }) =>
    request<{ id: string }>(`/nodes/${id}`, json('PATCH', body)),
  deleteNode: (id: string) => request<void>(`/nodes/${id}`, json('DELETE')),

  ingestTranscript: (nodeId: string, text: string, filename?: string) =>
    request<{ sourceId: string; status: SourceStatus; changed: boolean }>(
      `/nodes/${nodeId}/transcript`,
      json('POST', { text, filename }),
    ),
  source: (id: string) => request<SourceDetail>(`/sources/${id}`),
  reprocessSource: (id: string) => request<unknown>(`/sources/${id}/reprocess`, json('POST')),
  discardSource: (id: string) => request<unknown>(`/sources/${id}/discard`, json('POST')),

  jobs: (params: { status?: JobStatus; notebookId?: string } = {}) => request<JobView[]>(`/jobs${query(params)}`),
  retryJob: (id: string) => request<unknown>(`/jobs/${id}/retry`, json('POST')),
  cancelJob: (id: string) => request<unknown>(`/jobs/${id}/cancel`, json('POST')),

  review: (notebookId?: string) => request<ReviewItem[]>(`/review${query({ notebookId })}`),
  approveArtifact: (id: string, contentMd?: string) =>
    request<unknown>(`/artifacts/${id}/approve`, json('POST', contentMd === undefined ? {} : { contentMd })),
  discardArtifact: (id: string) => request<unknown>(`/artifacts/${id}/discard`, json('POST')),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('/auth/password', json('PATCH', { currentPassword, newPassword })),
}
