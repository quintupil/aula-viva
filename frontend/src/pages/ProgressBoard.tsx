import { type ReactNode, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Card, EmptyState } from '../components/ui'
import { request } from '../auth/api'
import { type Course, coursePath, findCourse, findTemplate, reloadCatalog, roadmap, type RoadmapEntry } from '../content'
import {
  type ChapterStage,
  errorMessage,
  formatDuration,
  type MaterialProgress,
  type ProgressChapter,
} from '../studio/api'
import { Notice } from '../studio/ui'
import { useProgress } from '../studio/useProgress'
import { StartMaterial } from './studio/StartMaterial'

/**
 * Visor de avance del roadmap (D11, doc/as-to-be/12-visor-de-avance.md). El avance es lo leído
 * (D11-a); lo sintetizado y lo que está en proceso se ven como capas más claras de la misma barra.
 * Colores: un solo tono (índigo) de claro a oscuro según la etapa, validados en claro y oscuro;
 * el error usa el color de estado y un «!», nunca solo color.
 */

// ---------- Datos ----------

// ---------- Escala de etapas ----------

/** Pasos del mapa y de la barra, de menos a más avanzado. `none` es el fondo (sin dato). */
const STEP: Record<Exclude<ChapterStage, 'failed'>, { label: string; className: string }> = {
  none: { label: 'Sin procesar', className: 'bg-slate-200 dark:bg-slate-700' },
  queued: { label: 'En proceso', className: 'bg-indigo-400 dark:bg-indigo-700' },
  review: { label: 'En proceso', className: 'bg-indigo-400 dark:bg-indigo-700' },
  summarized: { label: 'Sintetizado', className: 'bg-indigo-600 dark:bg-indigo-400' },
  read: { label: 'Leído', className: 'bg-indigo-900 dark:bg-indigo-200' },
}
const FAILED_CLASS = 'bg-rose-600 text-white dark:bg-rose-500'
const STAGE_TEXT: Record<ChapterStage, string> = {
  none: 'sin procesar',
  queued: 'en cola',
  review: 'por revisar',
  summarized: 'sintetizado, sin leer',
  read: 'leído',
  failed: 'con error al procesar',
}

/** Leyenda única de la página: identifica las etapas sin depender solo del color. */
export function StageLegend() {
  const items: { label: string; className: string; mark?: string }[] = [
    { label: 'Leído', className: STEP.read.className },
    { label: 'Sintetizado', className: STEP.summarized.className },
    { label: 'En proceso', className: STEP.queued.className },
    { label: 'Sin procesar', className: STEP.none.className },
    { label: 'Con error', className: FAILED_CLASS, mark: '!' },
  ]
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300" aria-label="Leyenda de etapas">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className={`inline-flex size-3 items-center justify-center rounded-[3px] text-[8px] font-bold ${i.className}`} aria-hidden>
            {i.mark}
          </span>
          {i.label}
        </li>
      ))}
    </ul>
  )
}

/** Barra delgada segmentada: leídos, sintetizados, en proceso y con error sobre el total de capítulos. */
function StageBar({ progress }: { progress: MaterialProgress }) {
  const { stages, chapters } = progress
  if (chapters === 0) return null
  const parts = [
    { n: stages.read, className: STEP.read.className, label: 'leídos' },
    { n: stages.summarized, className: STEP.summarized.className, label: 'sintetizados sin leer' },
    { n: stages.review + stages.queued, className: STEP.queued.className, label: 'en proceso' },
    { n: stages.failed, className: FAILED_CLASS, label: 'con error' },
  ].filter((p) => p.n > 0)
  return (
    <div
      className={`flex h-2 gap-0.5 overflow-hidden rounded-full ${STEP.none.className}`}
      role="img"
      aria-label={parts.map((p) => `${p.n} ${p.label}`).join(', ') + ` de ${chapters} capítulos`}
    >
      {parts.map((p) => (
        <span key={p.label} className={`h-full first:rounded-l-full last:rounded-r-full ${p.className}`} style={{ width: `${(p.n / chapters) * 100}%` }} />
      ))}
    </div>
  )
}

// ---------- Mapa de capítulos ----------

const chapterHref = (course: Course, chapter: ProgressChapter) =>
  chapter.hasPage && chapter.slug ? `${coursePath(course)}/modulos/${chapter.slug}` : `${coursePath(course)}/estructura`

/** Un cuadro por capítulo, una fila por sección: deja ver dónde está el avance. */
function ChapterMap({ progress, course }: { progress: MaterialProgress; course: Course }) {
  return (
    <div className="mt-4 space-y-1.5">
      {progress.sections.map((section) => (
        <div key={section.nodeId ?? 'sin-seccion'} className="grid items-center gap-x-3 sm:grid-cols-[14rem_1fr]">
          <span className="truncate text-xs text-slate-500" title={section.title}>
            {section.number !== null && `${section.number}. `}
            {section.title}
          </span>
          <span className="flex flex-wrap gap-0.5">
            {section.chapters.map((c) => {
              const label = `${c.number !== null ? `${c.number}. ` : ''}${c.title}: ${STAGE_TEXT[c.stage]}`
              const failed = c.stage === 'failed'
              const stepClass = c.stage === 'failed' ? FAILED_CLASS : STEP[c.stage].className
              return (
                <Link
                  key={c.nodeId}
                  to={chapterHref(course, c)}
                  title={label}
                  aria-label={label}
                  className={`inline-flex size-3.5 items-center justify-center rounded-[3px] text-[8px] font-bold outline-offset-1 hover:outline-2 hover:outline-indigo-500 ${stepClass}`}
                >
                  {failed && '!'}
                </Link>
              )
            })}
          </span>
        </div>
      ))}
    </div>
  )
}

// ---------- Un renglón ----------

const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' })
function timeAgo(iso: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000)
  if (days === 0) return 'hoy'
  if (Math.abs(days) < 30) return relative.format(days, 'day')
  return relative.format(Math.round(days / 30), 'month')
}

const PRIORITY_TEXT: Record<string, string> = { alta: 'prioridad alta', media: 'prioridad media', baja: 'prioridad baja' }

/** Un material del roadmap con su avance (si ya empezó) o con «▶ Empezar» (si está planificado). */
export function ProgressRow({ entry, progress, showNotebook = true }: { entry: RoadmapEntry; progress: MaterialProgress | undefined; showNotebook?: boolean }) {
  const [open, setOpen] = useState(false)
  const course = entry.courseId ? findCourse(entry.courseId) : undefined
  const icon = findTemplate(entry.templateKey)?.icon ?? '•'
  const meta = [showNotebook ? entry.notebookTitle : '', PRIORITY_TEXT[entry.priority] ?? ''].filter(Boolean).join(' · ')

  const title = course ? (
    <Link to={coursePath(course)} className="font-medium hover:text-indigo-600 hover:underline dark:hover:text-indigo-400">
      {icon} {entry.shortTitle || entry.title}
    </Link>
  ) : (
    <span className="font-medium">
      {icon} {entry.shortTitle || entry.title}
    </span>
  )

  // Planificado: todavía sin código ni estructura.
  if (!entry.courseId) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
        <span className="min-w-0">
          {title}
          <span className="ml-2 text-xs text-slate-500">{meta || 'Planificado'}</span>
          {entry.url && (
            <a href={entry.url} target="_blank" rel="noreferrer" className="ml-2 text-xs text-indigo-600 hover:underline dark:text-indigo-400">
              Abrir ↗
            </a>
          )}
        </span>
        <StartMaterial materialId={entry.id} templateKey={entry.templateKey} defaultShortName={entry.shortTitle || entry.title} />
      </li>
    )
  }

  if (!course || !progress) {
    return (
      <li className="px-5 py-3 text-sm">
        {title}
        <span className="ml-2 text-xs text-slate-500">{meta}</span>
      </li>
    )
  }

  const { stages, chapters } = progress
  const percent = chapters ? Math.round((stages.read / chapters) * 100) : 0
  const inProcess = stages.review + stages.queued
  return (
    <li className="px-5 py-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="min-w-0">
          {title}
          {meta && <span className="ml-2 text-xs text-slate-500">{meta}</span>}
        </span>
        {chapters > 0 && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 text-xs text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            <span className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
              {'▶︎'}
            </span>
            Mapa de capítulos
          </button>
        )}
      </div>

      {chapters === 0 ? (
        <p className="mt-1 text-xs text-slate-500">
          Sin temario todavía.{' '}
          <Link to={`${coursePath(course)}/estructura`} className="text-indigo-600 hover:underline dark:text-indigo-400">
            Agregar la estructura →
          </Link>
        </p>
      ) : (
        <>
          <div className="mt-2 grid items-center gap-x-4 gap-y-1 sm:grid-cols-[1fr_auto]">
            <StageBar progress={progress} />
            <span className="text-xs whitespace-nowrap text-slate-600 dark:text-slate-300">
              <strong>{stages.read}</strong> de {chapters} leídos · {percent} %
            </span>
          </div>
          <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            {(stages.summarized > 0 || inProcess > 0 || stages.failed > 0) && (
              <span>
                {[
                  stages.summarized && `${stages.summarized} sintetizados sin leer`,
                  inProcess && `${inProcess} en proceso`,
                  stages.failed && `⚠ ${stages.failed} con error`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {progress.readingSeconds > 0 && <span>⏱ {formatDuration(progress.readingSeconds)} de lectura</span>}
            {progress.lastActivityAt && <span>Última actividad: {timeAgo(progress.lastActivityAt)}</span>}
            {progress.weeksLeft !== null && progress.pacePerWeek !== null && (
              <span title="Capítulos leídos por semana en las últimas 4 semanas">
                ≈ {progress.weeksLeft} {progress.weeksLeft === 1 ? 'semana' : 'semanas'} a tu ritmo ({progress.pacePerWeek.toLocaleString('es')} cap./semana)
              </span>
            )}
          </p>
          {progress.next ? (
            <p className="mt-1.5 text-xs">
              Siguiente:{' '}
              <Link to={chapterHref(course, progress.next)} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                {progress.next.number !== null && `${progress.next.number}. `}
                {progress.next.title} →
              </Link>
              {!progress.next.hasPage && <span className="text-slate-400"> (sin procesar: abre la estructura)</span>}
            </p>
          ) : (
            <p className="mt-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">✓ Leíste todos los capítulos</p>
          )}
          {open && <ChapterMap progress={progress} course={course} />}
        </>
      )}
    </li>
  )
}

// ---------- Indicadores ----------

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Lunes de la semana de `d`, a medianoche local. */
const weekStart = (d: Date) => {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7))
  return s
}

/** Segundos de lectura y capítulos leídos por semana, de las últimas 12 (la última es la actual). */
function weeklyTotals(progress: MaterialProgress[]) {
  const thisWeek = weekStart(new Date())
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const start = new Date(thisWeek)
    start.setDate(start.getDate() - (11 - i) * 7)
    return { start, key: isoDay(start), seconds: 0, read: 0 }
  })
  const byKey = new Map(weeks.map((w) => [w.key, w]))
  for (const p of progress) {
    for (const d of p.days) {
      const [y, m, day] = d.day.split('-').map(Number)
      const week = byKey.get(isoDay(weekStart(new Date(y, m - 1, day))))
      if (week) {
        week.seconds += d.seconds
        week.read += d.read
      }
    }
  }
  return weeks
}

function Tile({ label, value, detail, children }: { label: string; value: string; detail?: string; children?: ReactNode }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-slate-500">{detail}</p>}
      {children}
    </Card>
  )
}

/** Barritas de las últimas 12 semanas (horas de lectura). Al pasar el mouse, el valor de cada una. */
function Sparkline({ weeks }: { weeks: { start: Date; seconds: number }[] }) {
  const max = Math.max(...weeks.map((w) => w.seconds), 1)
  return (
    <div className="mt-2 flex h-8 items-end gap-0.5" role="img" aria-label="Horas de lectura por semana, últimas 12 semanas">
      {weeks.map((w, i) => {
        const label = `Semana del ${w.start.toLocaleDateString('es', { day: 'numeric', month: 'short' })}: ${formatDuration(w.seconds)}`
        return (
          <span key={w.start.toISOString()} className="group relative flex h-full flex-1 items-end" title={label}>
            <span
              className={`w-full rounded-t-[2px] ${i === weeks.length - 1 ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-indigo-300 dark:bg-indigo-700'}`}
              style={{ height: w.seconds ? `${Math.max(8, (w.seconds / max) * 100)}%` : '2px' }}
            />
          </span>
        )
      })}
    </div>
  )
}

function KpiRow({ entries, progress }: { entries: RoadmapEntry[]; progress: MaterialProgress[] }) {
  const weeks = weeklyTotals(progress)
  const last4 = weeks.slice(-4)
  const seconds4 = last4.reduce((sum, w) => sum + w.seconds, 0)
  const read4 = last4.reduce((sum, w) => sum + w.read, 0)
  const inProgress = entries.filter((e) => e.status === 'en curso').length
  const done = entries.filter((e) => e.status === 'terminado').length
  return (
    <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Tile label="En curso" value={String(inProgress)} detail={`de ${entries.length} en el roadmap`} />
      <Tile label="Lectura, últimas 4 semanas" value={formatDuration(seconds4)} detail="Horas por semana (12 semanas)">
        <Sparkline weeks={weeks} />
      </Tile>
      <Tile
        label="Ritmo"
        value={read4 ? `${(Math.round((read4 / 4) * 10) / 10).toLocaleString('es')} cap./semana` : '—'}
        detail={read4 ? `${read4} capítulos leídos en 4 semanas` : 'Marca capítulos como leídos para medirlo'}
      />
      <Tile label="Terminados" value={String(done)} detail={`de ${entries.length}`} />
    </div>
  )
}

// ---------- Empezados fuera del roadmap ----------

/** Valor de un campo de la plantilla por su tipo (`url`) o por su etiqueta. */
const fieldValue = (course: Course, test: (f: Course['fields'][number]) => boolean) => course.fields.find(test)?.value ?? ''

/**
 * Materiales empezados (con código) que no están en el roadmap: el visor no los muestra en los
 * grupos, así que se avisa aquí con su avance y se ofrece agregarlos (fila con Avance = su código).
 */
function OutsideRoadmap({ byCode }: { byCode: Map<string, MaterialProgress> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inRoadmap = new Set(roadmap.map((e) => e.courseId).filter(Boolean))
  const outside = [...byCode.values()]
    .filter((p) => !inRoadmap.has(p.code))
    .map((p) => ({ progress: p, course: findCourse(p.code) }))
    .filter((x): x is { progress: MaterialProgress; course: Course } => x.course !== undefined)
  if (outside.length === 0) return null

  const add = async (course: Course) => {
    setBusy(course.id)
    setError(null)
    try {
      await request('/roadmap', {
        method: 'POST',
        body: JSON.stringify({
          title: course.title,
          courseId: course.id,
          status: 'en curso',
          url: fieldValue(course, (f) => f.type === 'url') || undefined,
          author: fieldValue(course, (f) => /instructor|autor/i.test(f.label)) || undefined,
        }),
      })
      await reloadCatalog()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="mb-6 border-amber-300 px-5 py-4 dark:border-amber-800">
      <p className="text-sm font-medium">
        ⚠ {outside.length === 1 ? '1 material empezado no está' : `${outside.length} materiales empezados no están`} en el roadmap
      </p>
      <p className="mt-0.5 text-xs text-slate-500">Su avance y sus horas no cuentan en los indicadores ni en los grupos hasta que lo agregues.</p>
      {error && (
        <div className="mt-2">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {outside.map(({ progress, course }) => (
          <li key={course.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <Link to={coursePath(course)} className="font-medium hover:text-indigo-600 hover:underline dark:hover:text-indigo-400">
                {findTemplate(course.platformSlug)?.icon} {course.title}
              </Link>
              <span className="ml-2 text-xs text-slate-500">
                {progress.stages.read} de {progress.chapters} leídos
                {progress.readingSeconds > 0 && ` · ⏱ ${formatDuration(progress.readingSeconds)}`}
              </span>
            </span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void add(course)}
              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {busy === course.id ? 'Agregando…' : '+ Agregar al roadmap'}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ---------- El tablero ----------

const GROUPS: { status: string; label: string; open: boolean }[] = [
  { status: 'en curso', label: 'En curso', open: true },
  { status: 'pausado', label: 'Pausados', open: false },
  { status: 'pendiente', label: 'Pendientes', open: false },
  { status: 'terminado', label: 'Terminados', open: false },
]
const PRIORITY_RANK: Record<string, number> = { alta: 0, media: 1, baja: 2 }

/** Dentro de un grupo: prioridad y luego la actividad más reciente. */
const byPriorityThenActivity = (byCode: Map<string, MaterialProgress>) => (a: RoadmapEntry, b: RoadmapEntry) =>
  (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3) ||
  (byCode.get(b.courseId)?.lastActivityAt ?? '').localeCompare(byCode.get(a.courseId)?.lastActivityAt ?? '')

/** Vista «Avance» del Roadmap: indicadores arriba y los materiales agrupados por estado. */
export function ProgressBoard({ entries }: { entries: RoadmapEntry[] }) {
  const { byCode, error } = useProgress(true)
  const groups = useMemo(() => {
    const known = new Set(GROUPS.map((g) => g.status))
    const all = [...GROUPS, { status: '', label: 'Sin estado', open: false }]
    return all
      .map((g) => ({
        ...g,
        entries: entries
          .filter((e) => (g.status ? e.status === g.status : !known.has(e.status)))
          .sort(byPriorityThenActivity(byCode ?? new Map())),
      }))
      .filter((g) => g.entries.length > 0)
  }, [entries, byCode])

  if (error) return <Notice kind="error">{error}</Notice>
  if (!byCode) return <p className="text-sm text-slate-500">Cargando el avance…</p>
  if (entries.length === 0)
    return (
      <>
        <OutsideRoadmap byCode={byCode} />
        <EmptyState>Ningún material coincide con el filtro.</EmptyState>
      </>
    )

  const progress = entries.map((e) => byCode.get(e.courseId)).filter((p): p is MaterialProgress => p !== undefined)
  return (
    <div>
      <OutsideRoadmap byCode={byCode} />
      <KpiRow entries={entries} progress={progress} />
      <div className="mb-3">
        <StageLegend />
      </div>
      <div className="space-y-4">
        {groups.map((g) => (
          <details key={g.label} open={g.open} className="group/grupo">
            <summary className="mb-2 flex cursor-pointer list-none items-center gap-2 text-lg font-semibold">
              <span className="inline-block text-xs text-slate-500 transition-transform group-open/grupo:rotate-90" aria-hidden>
                {'▶︎'}
              </span>
              {g.label} <span className="text-sm font-normal text-slate-400">({g.entries.length})</span>
            </summary>
            <Card>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {g.entries.map((e) => (
                  <ProgressRow key={e.id} entry={e} progress={byCode.get(e.courseId)} />
                ))}
              </ul>
            </Card>
          </details>
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-400">
        El avance es lo que marcas como leído en cada capítulo. El tiempo de lectura se mide desde que existe el cronómetro (10 de diciembre de 2026); las
        síntesis importadas de los .md no cuentan para el ritmo.
      </p>
    </div>
  )
}
