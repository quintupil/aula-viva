import { type FormEvent, type ReactNode, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { type FilterOption, MultiFilter } from '../components/MultiFilter'
import { Tooltip } from '../components/Tooltip'
import { Breadcrumbs, Card, EmptyState } from '../components/ui'
import { request } from '../auth/api'
import {
  categories,
  type Course,
  coursePath,
  findCourse,
  findTemplate,
  notebookPath,
  notebooks,
  type RoadmapEntry,
  type RoadmapItem,
  reloadCatalog,
  roadmap,
  templates,
  useCatalogVersion,
} from '../content'
import { StartMaterial } from './studio/StartMaterial'
import { ProgressBoard } from './ProgressBoard'
import { categoryName, ROADMAP_PRIORITIES, ROADMAP_STATUSES } from '../content/parse'

// ---------- Presentación ----------

const PRIORITY_BADGE: Record<string, string> = {
  alta: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  media: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  baja: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
}
const STATUS_BADGE: Record<string, string> = {
  'en curso': 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  pendiente: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  pausado: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  terminado: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
}

// Orden de la tabla: primero lo que estoy haciendo, luego por prioridad.
const rank = (list: readonly string[], value: string) => {
  const i = list.indexOf(value)
  return i === -1 ? list.length : i
}
const STATUS_ORDER = ['en curso', 'pendiente', 'pausado', 'terminado']
const byStatusThenPriority = (a: RoadmapItem, b: RoadmapItem) =>
  rank(STATUS_ORDER, a.status) - rank(STATUS_ORDER, b.status) ||
  rank(ROADMAP_PRIORITIES, a.priority) - rank(ROADMAP_PRIORITIES, b.priority) ||
  a.title.localeCompare(b.title, 'es')

const Badge = ({ value, colors }: { value: string; colors: Record<string, string> }) =>
  value ? (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs whitespace-nowrap ${colors[value] ?? STATUS_BADGE.pendiente}`}>
      {value}
    </span>
  ) : (
    <span className="text-slate-300 dark:text-slate-600">—</span>
  )

/** `03-IA` → `IA`; texto libre queda igual. */
const categoryLabel = (category: string) => (/^\d+-/.test(category) ? categoryName(category) : category)

/** Capítulos con síntesis sobre todos los del material, estén o no en una sección. */
const progressOf = (course: Course) => {
  const chapters = [...course.modules, ...course.blanks].map((c) => c.slug)
  const done = course.modules.length
  const total = new Set([...course.sections.flatMap((s) => s.chapters.map((c) => c.moduleSlug)), ...chapters]).size
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

// ---------- Orden por columna ----------

type SortKey = 'author' | 'category' | 'priority' | 'status' | 'progress'
type SortDir = 'asc' | 'desc'

/** Avance en % del curso vinculado; null si no hay curso (va siempre al final). */
const progressValue = (item: RoadmapItem): number | null => {
  const course = item.courseId ? findCourse(item.courseId) : undefined
  return course ? progressOf(course).percent : null
}

/**
 * Valor ordenable de cada columna; null = vacío, que queda al final en ambos sentidos.
 * Autor alfabético (sin distinguir tildes ni mayúsculas).
 * Categoría por su prefijo numérico (01-frontend, 02-backend...); prioridad y estado por su orden lógico.
 */
const sortValue: Record<SortKey, (item: RoadmapItem) => number | string | null> = {
  author: (i) => i.author || null,
  category: (i) => i.category || null,
  priority: (i) => (i.priority ? rank(ROADMAP_PRIORITIES, i.priority) : null),
  status: (i) => (i.status ? rank(STATUS_ORDER, i.status) : null),
  progress: progressValue,
}

const compareBy = (key: SortKey, dir: SortDir) => (a: RoadmapItem, b: RoadmapItem) => {
  const va = sortValue[key](a)
  const vb = sortValue[key](b)
  if (va === null || vb === null) {
    if (va === vb) return byStatusThenPriority(a, b)
    return va === null ? 1 : -1
  }
  const diff = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es', { sensitivity: 'base' })
  return (dir === 'asc' ? diff : -diff) || byStatusThenPriority(a, b)
}

/** Encabezado clicable: asc → desc → orden por defecto. */
function SortHeader({
  label,
  column,
  sort,
  onSort,
}: {
  label: string
  column: SortKey
  sort: { key: SortKey; dir: SortDir } | null
  onSort: (key: SortKey) => void
}) {
  const active = sort?.key === column
  return (
    <th className="px-4 py-3 font-medium" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`group inline-flex items-center gap-1 uppercase hover:text-slate-900 dark:hover:text-slate-100 ${
          active ? 'text-indigo-600 dark:text-indigo-400' : ''
        }`}
        title={`Ordenar por ${label.toLowerCase()}`}
      >
        {label}
        <span aria-hidden className={active ? '' : 'opacity-30 group-hover:opacity-70'}>
          {active ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </th>
  )
}

function Progress({ courseId }: { courseId: string }) {
  if (!courseId) return <span className="text-slate-300 dark:text-slate-600">—</span>
  const course = findCourse(courseId)
  if (!course) return <span className="text-xs text-rose-600">{courseId} (no existe)</span>
  const { done, total, percent } = progressOf(course)
  return (
    <Link to={coursePath(course)} className="group block min-w-32" title={`Ver avance de ${course.title}`}>
      <span className="text-xs font-medium text-indigo-600 group-hover:underline dark:text-indigo-400">Ver avance →</span>
      <span className="mt-1 flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${percent}%` }} />
        </span>
        <span className="text-xs whitespace-nowrap text-slate-500">
          {done}/{total} cap.
        </span>
      </span>
    </Link>
  )
}

/**
 * Regla del nombre del curso en la tabla:
 * - con Avance (curso de esta app) → enlaza a su avance (`/cursos/udemy/UD-...`);
 * - sin Avance pero con URL → enlaza a Udemy (pestaña nueva);
 * - sin ninguno → texto.
 * Muestra el nombre corto (o el completo si no hay corto) y el tooltip con el completo y el destino.
 */
/** Botón del tooltip que copia el nombre completo del curso al portapapeles. */
function CopyNameButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      // Evita que el clic quite el foco al enlace (eso cerraría el tooltip antes del clic).
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
      className={`mt-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition ${
        copied ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white hover:bg-white/20'
      }`}
    >
      {copied ? '✓ Copiado' : '📋 Copiar nombre'}
    </button>
  )
}

function CourseName({ item }: { item: RoadmapEntry }) {
  const course = item.courseId ? findCourse(item.courseId) : undefined
  const name = `${findTemplate(item.templateKey)?.icon ?? ''} ${item.shortTitle || item.title}`.trim()
  // Ancho máximo de la columna: si el nombre no cabe, se corta con «…» (el completo va en el tooltip).
  const nameClass = 'min-w-0 truncate font-medium'
  const linkClass =
    'flex max-w-72 items-center rounded-sm text-indigo-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-300'

  const destination = course ? 'Abre su avance en esta app' : item.url ? 'Abre su página ↗' : null
  const tooltip = (
    <>
      {item.title}
      {item.author && <span className="mt-0.5 block text-xs text-slate-400">por {item.author}</span>}
      {destination && <span className="mt-1 block text-xs text-slate-300">{destination}</span>}
      <CopyNameButton text={item.title} />
    </>
  )

  const link = course ? (
    <Link to={coursePath(course)} className={linkClass}>
      <span className={nameClass}>{name}</span>
      <span aria-hidden className="ml-1 shrink-0 text-xs">→</span>
    </Link>
  ) : item.url ? (
    <a href={item.url} target="_blank" rel="noreferrer" className={linkClass}>
      <span className={nameClass}>{name}</span>
      <span aria-hidden className="ml-1 shrink-0 text-xs">↗</span>
    </a>
  ) : null

  if (link) {
    return (
      <Tooltip label="Nombre completo" content={tooltip} interactive hoverable>
        {link}
      </Tooltip>
    )
  }
  return (
    <Tooltip label="Nombre completo" content={tooltip} hoverable>
      <span className="inline-block max-w-72 truncate align-bottom font-medium">{name}</span>
    </Tooltip>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title="Copiar URL"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
      className="rounded-md border border-slate-300 px-2 py-1 text-xs whitespace-nowrap hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
    >
      {copied ? '✓' : 'Copiar'}
    </button>
  )
}

// ---------- Mantenedor (POST/PUT/DELETE /api/roadmap; lo guarda content-service) ----------

type FormValues = Record<Exclude<keyof RoadmapItem, 'url'>, string> & {
  url: string
  templateKey: string
  /** Vacío: se crea un cuaderno con `notebookTitle` (o el nombre del material). */
  notebookId: string
  notebookTitle: string
}
const EMPTY_FORM: FormValues = {
  templateKey: 'udemy',
  notebookId: '',
  notebookTitle: '',
  title: '',
  shortTitle: '',
  author: '',
  url: '',
  category: '',
  priority: '',
  status: 'pendiente',
  courseId: '',
  note: '',
}

/** Valores del formulario de una fila guardada (sin el id). */
const formOf = ({ id: _id, url, notebookSlug: _slug, notebookTitle: _title, ...rest }: RoadmapEntry): FormValues => ({
  ...rest,
  url: url ?? '',
  notebookTitle: '',
})

/** Cuerpo para la API: sin cuaderno elegido no se envía `notebookId` (se crea uno). */
const bodyOf = ({ notebookId, notebookTitle, ...rest }: FormValues) =>
  JSON.stringify({ ...rest, notebookId: notebookId || undefined, notebookTitle: notebookTitle || undefined })

/** Guarda el cambio y vuelve a cargar el catálogo, para que la tabla y el menú lo muestren. */
async function saveRoadmap(change: { action: 'add'; item: FormValues } | { action: 'update'; id: string; item: FormValues } | { action: 'delete'; id: string }) {
  if (change.action === 'add') await request('/roadmap', { method: 'POST', body: bodyOf(change.item) })
  else if (change.action === 'update') {
    await request(`/roadmap/${change.id}`, { method: 'PUT', body: bodyOf(change.item) })
  } else await request(`/roadmap/${change.id}`, { method: 'DELETE' })
  await reloadCatalog()
}

const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900'

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`space-y-1 text-sm ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="font-medium">{label}</span>
      {children}
    </label>
  )
}

/** Formulario de agregar/editar. Al guardar, se recarga el catálogo y la tabla muestra el cambio. */
function RoadmapForm({
  editing,
  initialNotebook,
  onClose,
}: {
  editing: RoadmapEntry | null
  /** Cuaderno elegido al abrir (desde la ficha del cuaderno). */
  initialNotebook: string
  onClose: () => void
}) {
  const empty = { ...EMPTY_FORM, notebookId: initialNotebook }
  const [form, setForm] = useState<FormValues>(editing ? { ...formOf(editing) } : empty)
  const [status, setStatus] = useState<{ kind: 'idle' | 'saving' | 'ok' | 'error'; message?: string }>({ kind: 'idle' })
  const courses = notebooks.flatMap((n) => n.materials)
  // Con Avance, el material ya existe: su plantilla y su cuaderno se cambian desde «Editar material».
  const linked = form.courseId !== ''
  const linkedCourse = linked ? findCourse(form.courseId) : undefined

  const set = (key: keyof FormValues) => (e: { target: { value: string } }) =>
    setForm((f) => {
      const next = { ...f, [key]: e.target.value }
      // Vincular un curso de la app implica que ya se está haciendo.
      if (key === 'courseId' && e.target.value && (!f.status || f.status === 'pendiente')) next.status = 'en curso'
      return next
    })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setStatus({ kind: 'saving' })
    try {
      if (editing) await saveRoadmap({ action: 'update', id: editing.id, item: form })
      else await saveRoadmap({ action: 'add', item: form })
      setStatus({ kind: 'ok', message: `«${form.title}» quedó guardado en el roadmap.` })
      if (!editing) setForm(empty)
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'No se pudo guardar' })
    }
  }

  return (
    <Card className="mb-8 p-5">
      <form onSubmit={(e) => void submit(e)} className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-lg font-semibold sm:col-span-2">{editing ? `Editar «${editing.title}»` : 'Agregar al roadmap'}</h2>
        {linked ? (
          <p className="text-sm text-slate-500 sm:col-span-2">
            {findTemplate(linkedCourse?.platformSlug)?.icon} {findTemplate(linkedCourse?.platformSlug)?.name ?? 'Material'} en el cuaderno «
            {notebooks.find((n) => n.id === linkedCourse?.notebookId)?.title ?? '—'}». La plantilla y el cuaderno se cambian desde «Editar material».
          </p>
        ) : (
          <>
            <Field label="Tipo de material">
              <select value={form.templateKey} onChange={set('templateKey')} className={inputClass}>
                {templates.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.icon} {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cuaderno">
              <select value={form.notebookId} onChange={set('notebookId')} className={inputClass}>
                {!editing && <option value="">➕ Nuevo cuaderno</option>}
                {notebooks.map((n) => (
                  <option key={n.id} value={n.id}>
                    📓 {n.title}
                  </option>
                ))}
              </select>
            </Field>
            {!form.notebookId && (
              <Field label="Nombre del cuaderno nuevo (vacío: el del material)" wide>
                <input maxLength={200} value={form.notebookTitle} onChange={set('notebookTitle')} className={inputClass} placeholder="AWS" />
              </Field>
            )}
          </>
        )}
        <Field label="Nombre completo *" wide>
          <input required maxLength={200} value={form.title} onChange={set('title')} className={inputClass} placeholder="Docker y Kubernetes" />
        </Field>
        <Field label="Nombre corto (columna Curso; el completo va en el tooltip)">
          <input maxLength={60} value={form.shortTitle} onChange={set('shortTitle')} className={inputClass} placeholder="Docker y K8s" />
        </Field>
        <Field label="Autor">
          <input maxLength={120} value={form.author} onChange={set('author')} className={inputClass} placeholder="Instructor del curso" />
        </Field>
        <Field label="URL">
          <input type="url" maxLength={500} value={form.url} onChange={set('url')} className={inputClass} placeholder="https://www.udemy.com/course/..." />
        </Field>
        <Field label="Categoría">
          <select value={form.category} onChange={set('category')} className={inputClass}>
            <option value="">—</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prioridad">
          <select value={form.priority} onChange={set('priority')} className={inputClass}>
            <option value="">—</option>
            {ROADMAP_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Estado">
          <select value={form.status} onChange={set('status')} className={inputClass}>
            <option value="">—</option>
            {ROADMAP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Avance (material que ya empezaste)">
          <select value={form.courseId} onChange={set('courseId')} className={inputClass}>
            <option value="">— Aún no lo empiezo (planificado) —</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} · {c.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nota" wide>
          <input maxLength={300} value={form.note} onChange={set('note')} className={inputClass} placeholder="Por qué lo quiero hacer, cuándo…" />
        </Field>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={status.kind === 'saving'}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {status.kind === 'saving' ? 'Guardando…' : 'Guardar'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Cerrar
          </button>
          {status.message && (
            <p role="status" className={`text-sm ${status.kind === 'error' ? 'text-rose-600' : 'text-emerald-600'}`}>
              {status.kind === 'ok' ? '✓ ' : ''}
              {status.message}
            </p>
          )}
        </div>
      </form>
    </Card>
  )
}

/** Botón eliminar con confirmación en la misma fila (sin diálogos del navegador). */
function DeleteButton({ id }: { id: string }) {
  const [state, setState] = useState<'idle' | 'confirm' | 'deleting'>('idle')
  const [error, setError] = useState('')
  if (state === 'idle') {
    return (
      <button type="button" title="Eliminar" onClick={() => setState('confirm')} className="rounded-md px-2 py-1 text-xs hover:bg-rose-50 dark:hover:bg-rose-950">
        🗑️
      </button>
    )
  }
  return (
    <span className="flex items-center gap-1 text-xs whitespace-nowrap">
      {error ? <span className="text-rose-600">{error}</span> : <span>¿Eliminar?</span>}
      <button
        type="button"
        disabled={state === 'deleting'}
        onClick={() => {
          setState('deleting')
          saveRoadmap({ action: 'delete', id }).catch((e: unknown) => {
            setError(e instanceof Error ? e.message : 'Error')
            setState('confirm')
          })
        }}
        className="rounded-md bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-700 disabled:opacity-60"
      >
        Sí
      </button>
      <button type="button" onClick={() => setState('idle')} className="rounded-md border border-slate-300 px-2 py-0.5 dark:border-slate-700">
        No
      </button>
    </span>
  )
}

// ---------- Filtros ----------

type FilterKey = 'notebookTitle' | 'author' | 'category' | 'priority' | 'status'
type Filters = Record<FilterKey, string[]>
const NO_FILTERS: Filters = { notebookTitle: [], author: [], category: [], priority: [], status: [] }

const FILTERS: { key: FilterKey; label: string; empty: string }[] = [
  { key: 'notebookTitle', label: 'Cuaderno', empty: 'Sin cuaderno' },
  { key: 'author', label: 'Autor', empty: 'Sin autor' },
  { key: 'category', label: 'Categoría', empty: 'Sin categoría' },
  { key: 'priority', label: 'Prioridad', empty: 'Sin prioridad' },
  { key: 'status', label: 'Estado', empty: 'Sin estado' },
]

/** Opciones de un filtro: los valores que existen en el roadmap, en su orden lógico, con su cantidad. */
const filterOptions = (items: RoadmapEntry[], key: FilterKey, empty: string): FilterOption[] => {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item[key], (counts.get(item[key]) ?? 0) + 1)
  const order: Record<FilterKey, (a: string, b: string) => number> = {
    notebookTitle: (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }),
    author: (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }),
    category: (a, b) => a.localeCompare(b),
    priority: (a, b) => rank(ROADMAP_PRIORITIES, a) - rank(ROADMAP_PRIORITIES, b),
    status: (a, b) => rank(STATUS_ORDER, a) - rank(STATUS_ORDER, b),
  }
  const values = [...counts.keys()].filter(Boolean).sort(order[key])
  if (counts.has('')) values.push('') // los vacíos, al final
  return values.map((value) => ({
    value,
    label: value === '' ? empty : key === 'category' ? categoryLabel(value) : value,
    count: counts.get(value) ?? 0,
  }))
}

/** Sin nada marcado en un filtro, ese filtro no restringe. */
const matchesFilters = (item: RoadmapEntry, filters: Filters) =>
  FILTERS.every(({ key }) => filters[key].length === 0 || filters[key].includes(item[key]))

// ---------- Paginación ----------

const PAGE_SIZE = 4

/** Números de página a mostrar: todos si son pocos; si no, 1 … vecinos de la actual … última. */
const pageNumbers = (current: number, total: number): (number | '…')[] => {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const around = [current - 1, current, current + 1].filter((n) => n > 1 && n < total)
  return [1, ...(around[0] > 2 ? ['…' as const] : []), ...around, ...(around.at(-1)! < total - 1 ? ['…' as const] : []), total]
}

function Pagination({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number
  pageCount: number
  total: number
  onPage: (page: number) => void
}) {
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const to = Math.min(page * PAGE_SIZE, total)
  const button =
    'min-w-9 rounded-lg border px-2.5 py-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-40'
  const idle =
    'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700'

  return (
    <nav aria-label="Paginación del roadmap" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Mostrando <span className="font-medium text-slate-700 dark:text-slate-200">{from}–{to}</span> de{' '}
        <span className="font-medium text-slate-700 dark:text-slate-200">{total}</span> curso(s)
      </p>
      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className={`${button} ${idle}`}>
            ‹ Anterior
          </button>
          {pageNumbers(page, pageCount).map((n, i) =>
            n === '…' ? (
              <span key={`gap-${i}`} className="px-1 text-slate-400">
                …
              </span>
            ) : (
              <button
                key={n}
                type="button"
                onClick={() => onPage(n)}
                aria-current={n === page ? 'page' : undefined}
                className={`${button} ${
                  n === page ? 'border-indigo-600 bg-indigo-600 font-medium text-white' : idle
                }`}
              >
                {n}
              </button>
            ),
          )}
          <button type="button" disabled={page === pageCount} onClick={() => onPage(page + 1)} className={`${button} ${idle}`}>
            Siguiente ›
          </button>
        </div>
      )}
    </nav>
  )
}

// ---------- Página ----------

export function RoadmapPage() {
  const [params, setParams] = useSearchParams()
  // `?cuaderno=<id>` (desde la ficha del cuaderno): abre el formulario con ese cuaderno elegido.
  const initialNotebook = params.get('cuaderno') ?? ''
  // D11-b: «Avance» (por omisión) o «Lista» (la tabla de siempre), en la URL.
  const view = params.get('vista') === 'lista' ? 'lista' : 'avance'
  const setView = (v: 'avance' | 'lista') =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (v === 'lista') next.set('vista', 'lista')
        else next.delete('vista')
        return next
      },
      { replace: true },
    )
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  // null: orden por defecto (estado y luego prioridad).
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir } | null>(null)
  const [page, setPage] = useState(1)
  // Cambiar el orden o los filtros vuelve a la primera página.
  const toggleSort = (key: SortKey) => {
    setPage(1)
    setSort((current) => {
      if (current?.key !== key) return { key, dir: 'asc' }
      return current.dir === 'asc' ? { key, dir: 'desc' } : null
    })
  }
  // null: formulario cerrado; 'new': agregar; item: editar ese curso.
  const [editing, setEditing] = useState<RoadmapEntry | 'new' | null>(initialNotebook ? 'new' : null)
  // Se repinta cuando el catálogo se recarga (después de guardar un cambio): `roadmap` es
  // entonces otro arreglo y useMemo recalcula la tabla.
  useCatalogVersion()
  const entries = roadmap

  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries
      .filter((item) => matchesFilters(item, filters))
      .filter(
        (item) =>
          !q ||
          [item.title, item.shortTitle, item.author, item.note, item.category, item.courseId, item.notebookTitle, item.url ?? ''].some((v) =>
            v.toLowerCase().includes(q),
          ),
      )
      .sort(sort ? compareBy(sort.key, sort.dir) : byStatusThenPriority)
  }, [entries, query, filters, sort])

  // Si se eliminan cursos y la página actual queda vacía, se muestra la última que existe.
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageItems = items.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const counts = Object.fromEntries(ROADMAP_STATUSES.map((s) => [s, roadmap.filter((i) => i.status === s).length]))

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Roadmap' }]} />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">🗺️ Roadmap</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {roadmap.length} material(es) · {ROADMAP_STATUSES.map((s) => `${counts[s]} ${s}`).join(' · ')}
          </p>
        </div>
        {editing === null && (
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            + Agregar material
          </button>
        )}
      </header>

      {editing !== null && (
        <RoadmapForm
          // key: al cambiar de fila editada, el formulario se reinicia con sus valores.
          key={editing === 'new' ? 'new' : editing.id}
          editing={editing === 'new' ? null : editing}
          initialNotebook={editing === 'new' ? initialNotebook : ''}
          onClose={() => {
            setEditing(null)
            if (initialNotebook)
              setParams(
                (prev) => {
                  const next = new URLSearchParams(prev)
                  next.delete('cuaderno')
                  return next
                },
                { replace: true },
              )
          }}
        />
      )}

      {roadmap.length === 0 ? (
        <EmptyState>Aún no hay nada en el roadmap. Usa «+ Agregar material» o importa tu _roadmap.md con scripts/migrar-contenido.ts.</EmptyState>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-3">
            <div className="flex rounded-lg border border-slate-300 p-0.5 text-sm dark:border-slate-700" role="group" aria-label="Vista">
              {(['avance', 'lista'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={`rounded-md px-3 py-1.5 ${
                    view === v ? 'bg-indigo-600 font-medium text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {v === 'avance' ? '📈 Avance' : '☰ Lista'}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(1)
              }}
              placeholder="Buscar por nombre, cuaderno, autor, nota o URL…"
              aria-label="Buscar en el roadmap"
              className={`${inputClass} min-w-60 flex-1`}
            />
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {FILTERS.map(({ key, label, empty }) => (
              <MultiFilter
                key={key}
                label={label}
                options={filterOptions(roadmap, key, empty)}
                selected={filters[key]}
                onChange={(values) => {
                  setFilters((f) => ({ ...f, [key]: values }))
                  setPage(1)
                }}
              />
            ))}
            {(Object.values(filters).some((v) => v.length > 0) || query) && (
              <button
                type="button"
                onClick={() => {
                  setFilters(NO_FILTERS)
                  setQuery('')
                  setPage(1)
                }}
                className="rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                ✕ Limpiar filtros
              </button>
            )}
          </div>

          {view === 'avance' ? (
            <ProgressBoard entries={items} />
          ) : (
          <>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-3 font-medium">Material</th>
                  <th className="px-4 py-3 font-medium">Cuaderno</th>
                  <SortHeader label="Autor" column="author" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Categoría" column="category" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Prioridad" column="priority" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Estado" column="status" sort={sort} onSort={toggleSort} />
                  <SortHeader label="Avance" column="progress" sort={sort} onSort={toggleSort} />
                  <th className="px-4 py-3 font-medium">URL</th>
                  <th className="px-4 py-3 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-6 text-center text-slate-400">
                      Ningún curso coincide con el filtro.
                    </td>
                  </tr>
                )}
                {pageItems.map((item) => (
                  <tr key={item.title} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="max-w-xs px-4 py-3">
                      <CourseName item={item} />
                      {item.note && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.note}</p>}
                    </td>
                    <td className="max-w-48 px-4 py-3">
                      {item.notebookSlug ? (
                        <Link
                          to={notebookPath({ slug: item.notebookSlug })}
                          title={item.notebookTitle}
                          className="block truncate text-indigo-700 hover:underline dark:text-indigo-300"
                        >
                          {item.notebookTitle}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{item.author || '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{item.category ? categoryLabel(item.category) : '—'}</td>
                    <td className="px-4 py-3">
                      <Badge value={item.priority} colors={PRIORITY_BADGE} />
                    </td>
                    <td className="px-4 py-3">
                      <Badge value={item.status} colors={STATUS_BADGE} />
                    </td>
                    <td className="px-4 py-3">
                      {item.courseId ? (
                        <Progress courseId={item.courseId} />
                      ) : (
                        <StartMaterial materialId={item.id} templateKey={item.templateKey} defaultShortName={item.shortTitle || item.title} />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {item.url ? (
                        <span className="flex items-center gap-1">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-md bg-indigo-600 px-2 py-1 text-xs font-medium whitespace-nowrap text-white hover:bg-indigo-700"
                            title={item.url}
                          >
                            Abrir ↗
                          </a>
                          <CopyButton text={item.url} />
                        </span>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Editar"
                          onClick={() => {
                            setEditing(item)
                            window.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                          className="rounded-md px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          ✏️
                        </button>
                        <DeleteButton id={item.id} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination page={currentPage} pageCount={pageCount} total={items.length} onPage={setPage} />
          </>
          )}
        </>
      )}
    </div>
  )
}
