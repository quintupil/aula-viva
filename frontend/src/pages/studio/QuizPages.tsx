import { useEffect, useMemo, useRef, useState } from 'react'
import { InlineMarkdown } from '../../components/InlineMarkdown'
import { QuestionBankBox } from './QuestionBankBox'
import { QuestionEditor } from './QuestionEditor'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import { type Course, coursePath, findCourseIn, findTemplate, notebookOf, notebookPath, useCatalogVersion } from '../../content'
import {
  errorMessage,
  FEEDBACK_MODE_LABELS,
  SELECTION_STRATEGY_LABELS,
  SELECTION_STRATEGY_OPTIONS,
  type FeedbackMode,
  formatRefs,
  type MasteryLevel,
  type MasteryStat,
  QUESTION_TYPE_LABELS,
  QUIZ_STATUS_LABELS,
  type QuizBlueprint,
  type QuizConfigForm,
  type QuizItem,
  type QuizItemResult,
  type QuizOverview,
  type QuizRecipeStat,
  type QuizWeekStat,
  type QuestionFlag,
  type QuestionBankQuality,
  type EditableQuestion,
  type QuizSession,
  type QuizSessionSummary,
  type QuizStats,
  studioApi,
} from '../../studio/api'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'

type Flash = { kind: 'ok' | 'error' | 'info'; message: string } | null

/** La prueba del criterio de aceptación: 10 preguntas en 15 minutos. */
const DEFAULT_FORM: QuizConfigForm & { name: string } = {
  name: '',
  questionCount: 10,
  timeLimitSeconds: 15 * 60,
  scopeNodeIds: [],
  selectionStrategy: 'random',
  feedbackMode: 'immediate',
  shuffleOptions: true,
  avoidRecent: 2,
}

const quizzesPath = (course: Course) => `${coursePath(course)}/pruebas`
const percent = (score: number | null) => (score === null ? '–' : `${Math.round(score * 100)} %`)
const dateTime = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })
const minutesLabel = (seconds: number | null) => (seconds ? `${Math.round(seconds / 60)} min` : 'sin límite')
/** 75 → «1:15»; 3725 → «1:02:05». */
const clock = (seconds: number) => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const ss = String(Math.floor(seconds % 60)).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
const DEFAULT_MINUTES = 15

/** Tiempo (sin límite, con cronómetro, o con límite) y cuándo se ve el feedback. */
export function TimeAndFeedback({
  timeLimitSeconds,
  feedbackMode,
  onChange,
  name,
}: {
  timeLimitSeconds: number | null
  feedbackMode: FeedbackMode
  onChange: (next: { timeLimitSeconds: number | null; feedbackMode: FeedbackMode }) => void
  /** Prefijo de los `name` de los radios (hay más de un formulario en la página). */
  name: string
}) {
  const limited = timeLimitSeconds !== null
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-2">
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">Tiempo</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name={`${name}-time`} checked={!limited} onChange={() => onChange({ timeLimitSeconds: null, feedbackMode })} />
          Sin límite (se mide cuánto demoras)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name={`${name}-time`}
            checked={limited}
            onChange={() => onChange({ timeLimitSeconds: DEFAULT_MINUTES * 60, feedbackMode })}
          />
          Con límite de
          <input
            type="number"
            min={1}
            max={1440}
            disabled={!limited}
            value={limited ? Math.round(timeLimitSeconds / 60) : DEFAULT_MINUTES}
            onChange={(e) => onChange({ timeLimitSeconds: clamp(Number(e.target.value), 1, 1440) * 60, feedbackMode })}
            className={`${inputClass} w-20`}
            aria-label="Minutos"
          />
          min
        </label>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">Feedback</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name={`${name}-feedback`} checked={feedbackMode === 'immediate'} onChange={() => onChange({ timeLimitSeconds, feedbackMode: 'immediate' })} />
          Al responder cada pregunta
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={`${name}-feedback`} checked={feedbackMode === 'end'} onChange={() => onChange({ timeLimitSeconds, feedbackMode: 'end' })} />
          Al entregar la prueba (puedes cambiar respuestas)
        </label>
      </fieldset>
    </div>
  )
}

function useCourse() {
  const { plataformaId, cursoId } = useParams()
  useCatalogVersion()
  return findCourseIn(plataformaId, cursoId)
}

function QuizCrumbs({ course, last }: { course: Course; last?: string }) {
  const notebook = notebookOf(course)
  return (
    <Breadcrumbs
      items={[
        { label: 'Inicio', to: '/' },
        ...(notebook ? [{ label: notebook.title, to: notebookPath(notebook) }] : []),
        { label: course.title, to: coursePath(course) },
        last ? { label: 'Pruebas', to: quizzesPath(course) } : { label: 'Pruebas' },
        ...(last ? [{ label: last }] : []),
      ]}
    />
  )
}

// ───────────────────────────── Pruebas del material ─────────────────────────────

type Tab = 'nueva' | 'recetas' | 'historial' | 'dominio' | 'calidad'
const TABS: { key: Tab; label: string }[] = [
  { key: 'nueva', label: '➕ Nueva prueba' },
  { key: 'recetas', label: '📋 Recetas' },
  { key: 'historial', label: '🕘 Historial' },
  { key: 'dominio', label: '📊 Qué reforzar' },
  { key: 'calidad', label: '🔎 Calidad del banco' },
]
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.key === v)

const LEVELS: Record<MasteryLevel, { label: string; badge: string; bar: string }> = {
  weak: { label: 'Reforzar', badge: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300', bar: 'bg-rose-500' },
  improving: { label: 'En progreso', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300', bar: 'bg-amber-500' },
  mastered: { label: 'Dominado', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300', bar: 'bg-emerald-500' },
  unpracticed: { label: 'Sin practicar', badge: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400', bar: 'bg-slate-300' },
}
/** Orden de «Qué reforzar»: primero lo débil, después lo sin practicar, al final lo dominado. */
const LEVEL_ORDER: Record<MasteryLevel, number> = { weak: 0, unpracticed: 1, improving: 2, mastered: 3 }
const byWeakness = (a: MasteryStat, b: MasteryStat) =>
  LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (a.recentRate ?? 2) - (b.recentRate ?? 2) || b.answered - a.answered

/**
 * Pruebas de un material (fase 6; doc/as-to-be/14-pruebas-y-dominio.md), en cuatro pestañas:
 * armar una prueba (rápida o como receta), las recetas con sus intentos, el historial y el
 * dominio por capítulo y concepto, para saber qué reforzar.
 */
export function QuizzesPage() {
  const course = useCourse()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const materialId = course?.materialId
  const [overview, setOverview] = useState<QuizOverview | null>(null)
  const [version, setVersion] = useState(0)
  const [flash, setFlash] = useState<Flash>(null)
  const [form, setForm] = useState(DEFAULT_FORM)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (!materialId) return
    let active = true
    studioApi
      .quizOverview(materialId)
      .then((next) => active && setOverview(next))
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [materialId, version])

  if (!course || !materialId) return <NotFound what="Material" />
  const tab: Tab = isTab(params.get('vista')) ? (params.get('vista') as Tab) : 'nueva'
  const setTab = (next: Tab, extra: Record<string, string> = {}) => setParams({ vista: next, ...extra }, { replace: true })
  const allChapters = overview?.chapters ?? []
  const chapters = allChapters.filter((c) => c.approved > 0)
  // En un libro el texto de un capítulo se traduce; en otros materiales, se procesa.
  const isBook = findTemplate(course.platformSlug)?.levels.some((l) => l.sources?.includes('pdf')) ?? false
  const inScope = form.scopeNodeIds.length
    ? chapters.filter((c) => form.scopeNodeIds.includes(c.nodeId)).reduce((sum, c) => sum + c.approved, 0)
    : (overview?.approvedQuestions ?? 0)
  const label = overview?.chapterLabel ?? 'Capítulo'
  const labels = `${label.toLowerCase()}s`
  const { name, ...config } = form
  const chapterById = new Map(allChapters.map((c) => [c.nodeId, c]))
  const recipeStats = new Map((overview?.stats.recipes ?? []).map((r) => [r.blueprintId, r]))
  /** «Nº 1, Nº 3» o «todos los capítulos». */
  const scopeShort = (ids: string[]) => (ids.length ? ids.map((id) => `Nº ${chapterById.get(id)?.number ?? '?'}`).join(', ') : `todos los ${labels}`)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setFlash(null)
    try {
      await action()
    } catch (error) {
      setFlash({ kind: 'error', message: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }
  const start = (body: Parameters<typeof studioApi.startQuiz>[0]) =>
    run(async () => {
      const session = await studioApi.startQuiz(body)
      void navigate(`${quizzesPath(course)}/${session.id}`)
    })
  /** Practicar desde «Qué reforzar»: hasta 10 preguntas, tus puntos débiles primero, sin tiempo, feedback al responder. */
  const practice = (nodeIds: string[], approved: number) =>
    start({
      materialId,
      ...DEFAULT_FORM,
      questionCount: Math.max(1, Math.min(10, approved)),
      timeLimitSeconds: null,
      scopeNodeIds: nodeIds,
      selectionStrategy: 'weak_first',
    })
  const saveBlueprint = () =>
    run(async () => {
      const body = { ...config, name: name.trim() }
      if (editing) await studioApi.updateQuizBlueprint(editing, body)
      else await studioApi.createQuizBlueprint(materialId, body)
      setFlash({ kind: 'ok', message: editing ? 'Receta actualizada.' : `Receta «${body.name}» guardada. La tienes en Recetas.` })
      setEditing(null)
      setForm(DEFAULT_FORM)
      setVersion((v) => v + 1)
      setTab('recetas')
    })
  const edit = (b: QuizBlueprint) => {
    setEditing(b.id)
    setForm({
      name: b.name,
      questionCount: b.questionCount,
      timeLimitSeconds: b.timeLimitSeconds,
      scopeNodeIds: b.scopeNodeIds,
      selectionStrategy: b.selectionStrategy === 'spaced' ? 'random' : b.selectionStrategy,
      feedbackMode: b.settings.feedbackMode,
      shuffleOptions: b.settings.shuffleOptions,
      avoidRecent: b.settings.avoidRecent,
    })
    setTab('nueva')
  }
  const remove = (b: QuizBlueprint) =>
    run(async () => {
      await studioApi.deleteQuizBlueprint(b.id)
      if (editing === b.id) {
        setEditing(null)
        setForm(DEFAULT_FORM)
      }
      setFlash({ kind: 'ok', message: `Receta «${b.name}» borrada. Sus pruebas siguen en el historial.` })
      setVersion((v) => v + 1)
    })
  const toggleChapter = (nodeId: string) =>
    setForm((f) => ({
      ...f,
      scopeNodeIds: f.scopeNodeIds.includes(nodeId) ? f.scopeNodeIds.filter((id) => id !== nodeId) : [...f.scopeNodeIds, nodeId],
    }))
  const listed = showAll ? allChapters : chapters
  const hidden = allChapters.length - chapters.length
  const recipeFilter = params.get('receta')
  const sessions = (overview?.sessions ?? []).filter((s) =>
    !recipeFilter ? true : recipeFilter === 'rapidas' ? s.recipeId === null : s.recipeId === recipeFilter,
  )

  return (
    <div>
      <QuizCrumbs course={course} />
      <header className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight">🎯 Pruebas</h1>
        <ol className="mt-2 grid gap-1 text-sm text-slate-600 sm:grid-cols-3 dark:text-slate-400">
          <li>
            <span className="font-semibold">1.</span> En <em>Nueva prueba</em> eliges los {labels}, cuántas preguntas y el tiempo.
          </li>
          <li>
            <span className="font-semibold">2.</span> La empiezas al tiro, o la guardas como <em>receta</em> para repetirla y ver si mejoras.
          </li>
          <li>
            <span className="font-semibold">3.</span> En <em>Qué reforzar</em> ves tu acierto por {label.toLowerCase()} y concepto, sumando todas tus pruebas.
          </li>
        </ol>
        <p className="mt-2 text-xs text-slate-500">
          Solo entran las preguntas aprobadas en{' '}
          <Link to="/revision" className="text-indigo-600 hover:underline dark:text-indigo-400">
            Revisión
          </Link>
          .
        </p>
      </header>

      <nav aria-label="Secciones de pruebas" className="mb-4 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-current={tab === t.key ? 'page' : undefined}
            onClick={() => setTab(t.key)}
            className={`-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t.key
                ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
            {t.key === 'recetas' && overview && overview.blueprints.length > 0 && <span className="ml-1 text-xs text-slate-400">({overview.blueprints.length})</span>}
            {t.key === 'historial' && overview && overview.sessions.length > 0 && <span className="ml-1 text-xs text-slate-400">({overview.sessions.length})</span>}
          </button>
        ))}
      </nav>

      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      {overview && overview.approvedQuestions === 0 && (
        <div className="mb-4">
          <Notice kind="info">
            Este material todavía no tiene preguntas aprobadas. Pídelas más abajo, en «Preguntas de prueba», y apruébalas en Revisión.
          </Notice>
        </div>
      )}

      {tab === 'nueva' && (
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{editing ? `Editar receta «${form.name}»` : 'Nueva prueba'}</h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <fieldset>
                <legend className="text-sm font-medium">
                  {label}s <span className="font-normal text-slate-500">(ninguno marcado = todos)</span>
                </legend>
                {allChapters.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-500">Este material todavía no tiene {labels}.</p>
                ) : (
                  <>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>
                        {chapters.length} de {allChapters.length} con preguntas aprobadas.
                      </span>
                      <button type="button" className="text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setForm({ ...form, scopeNodeIds: chapters.map((c) => c.nodeId) })}>
                        Marcar todos
                      </button>
                      <button type="button" className="text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setForm({ ...form, scopeNodeIds: [] })}>
                        Desmarcar
                      </button>
                    </div>
                    <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto text-sm">
                      {listed.map((c) => {
                        const usable = c.approved > 0
                        return (
                          <li key={c.nodeId}>
                            <label className={`flex items-start gap-2 ${usable ? '' : 'cursor-not-allowed text-slate-400 dark:text-slate-500'}`}>
                              <input
                                type="checkbox"
                                className="mt-1"
                                disabled={!usable}
                                checked={usable && form.scopeNodeIds.includes(c.nodeId)}
                                onChange={() => toggleChapter(c.nodeId)}
                              />
                              <span>
                                <span className={`font-mono text-xs ${usable ? 'text-slate-500' : ''}`}>Nº {c.number ?? '–'}</span> · {c.title}{' '}
                                {usable ? <span className="text-slate-500">({c.approved})</span> : <span className="text-xs italic">— {unavailableReason(c, isBook)}</span>}
                              </span>
                            </label>
                          </li>
                        )
                      })}
                    </ul>
                    {hidden > 0 && (
                      <button type="button" className="mt-2 text-xs text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setShowAll(!showAll)}>
                        {showAll ? `Ocultar los ${hidden} sin preguntas aprobadas` : `Mostrar los ${hidden} sin preguntas aprobadas (y por qué)`}
                      </button>
                    )}
                  </>
                )}
              </fieldset>
            </div>

            <div>
              <Field label="Preguntas" hint={`${inQuestions(inScope)} en ${form.scopeNodeIds.length ? scopeShort(form.scopeNodeIds) : `todos los ${labels}`}`}>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.questionCount}
                  onChange={(e) => setForm({ ...form, questionCount: clamp(Number(e.target.value), 1, 100) })}
                  className={`${inputClass} w-32`}
                />
              </Field>
              <div className="mt-4">
                <TimeAndFeedback name="new" timeLimitSeconds={form.timeLimitSeconds} feedbackMode={form.feedbackMode} onChange={(next) => setForm({ ...form, ...next })} />
              </div>
              <fieldset className="mt-4 space-y-1 text-sm">
                <legend className="mb-1 font-medium">Qué preguntas</legend>
                {SELECTION_STRATEGY_OPTIONS.map((option) => (
                  <label key={option.value} className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="new-strategy"
                      className="mt-1"
                      checked={form.selectionStrategy === option.value}
                      onChange={() => setForm({ ...form, selectionStrategy: option.value })}
                    />
                    <span>
                      {option.label} <span className="text-slate-500">({option.hint})</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-slate-600 dark:text-slate-400">Más opciones</summary>
                <div className="mt-2 space-y-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={form.shuffleOptions} onChange={(e) => setForm({ ...form, shuffleOptions: e.target.checked })} />
                    Barajar las alternativas
                  </label>
                  <label className="flex items-center gap-2">
                    No repetir preguntas de las últimas
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={form.avoidRecent}
                      onChange={(e) => setForm({ ...form, avoidRecent: clamp(Number(e.target.value), 0, 20) })}
                      className={`${inputClass} w-20`}
                    />
                    pruebas (mientras alcancen)
                  </label>
                </div>
              </details>

              <div className="mt-5 space-y-4 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                {!editing && (
                  <div>
                    <p className="mb-2 text-sm text-slate-600 dark:text-slate-400">Una prueba suelta, que queda en el historial como «Prueba rápida»:</p>
                    <button type="button" className={primaryButton} disabled={busy || inScope === 0} onClick={() => void start({ materialId, ...config })}>
                      Empezar ahora
                    </button>
                  </div>
                )}
                <div>
                  <p className="mb-2 text-sm text-slate-600 dark:text-slate-400">
                    {editing ? 'Cambia lo que necesites y guarda:' : 'O guárdala como receta para repetirla y seguir tus intentos:'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Nombre, p. ej. Repaso parte II"
                      aria-label="Nombre de la receta"
                      maxLength={120}
                      className={`${inputClass} w-60`}
                    />
                    <button type="button" className={secondaryButton} disabled={busy || !name.trim()} onClick={() => void saveBlueprint()}>
                      {editing ? 'Guardar cambios' : 'Guardar como receta'}
                    </button>
                    {editing && (
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => {
                          setEditing(null)
                          setForm(DEFAULT_FORM)
                        }}
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {tab === 'nueva' && (
        <QuestionBankBox
          materialId={materialId}
          onQueued={(message) => {
            setFlash({ kind: 'ok', message })
            setVersion((v) => v + 1)
          }}
          onError={(message) => setFlash({ kind: 'error', message })}
        />
      )}

      {tab === 'recetas' && (
        <div className="space-y-4">
          {!overview || overview.blueprints.length === 0 ? (
            <Card className="p-5">
              <p className="text-sm text-slate-500">
                Todavía no tienes recetas. Una receta guarda qué {labels} entran, cuántas preguntas y cuánto tiempo, para empezarla con un clic cada vez y
                comparar tus notas. Créala en{' '}
                <button type="button" className="text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setTab('nueva')}>
                  Nueva prueba
                </button>
                .
              </p>
            </Card>
          ) : (
            overview.blueprints.map((b) => {
              const running = overview.sessions.find((s) => s.blueprintId === b.id && s.status === 'in_progress')
              const stat = recipeStats.get(b.id)
              const approved = b.scopeNodeIds.length
                ? b.scopeNodeIds.reduce((sum, id) => sum + (chapterById.get(id)?.approved ?? 0), 0)
                : overview.approvedQuestions
              return (
                <Card key={b.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{b.name}</h3>
                      <p className="text-xs text-slate-500">Creada el {dateTime(b.createdAt)}</p>
                    </div>
                    <span className="flex flex-wrap gap-1">
                      <button type="button" className={primaryButton} disabled={busy} onClick={() => void start({ blueprintId: b.id })}>
                        {running ? 'Continuar' : 'Empezar'}
                      </button>
                      <button type="button" className={smallButton} onClick={() => edit(b)}>
                        Editar
                      </button>
                      <button type="button" className={smallButton} disabled={!stat} onClick={() => setTab('historial', { receta: b.id })}>
                        Ver intentos
                      </button>
                      <button type="button" className={dangerButton} disabled={busy} onClick={() => void remove(b)}>
                        Borrar
                      </button>
                    </span>
                  </div>

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                      <dt className="text-slate-500">Preguntas</dt>
                      <dd>
                        {b.questionCount} por prueba <span className="text-slate-500">(hay {approved} aprobadas en el alcance)</span>
                      </dd>
                      <dt className="text-slate-500">Tiempo</dt>
                      <dd>{minutesLabel(b.timeLimitSeconds)}</dd>
                      <dt className="text-slate-500">Feedback</dt>
                      <dd>{FEEDBACK_MODE_LABELS[b.settings.feedbackMode]}</dd>
                      <dt className="text-slate-500">Sorteo</dt>
                      <dd>
                        {SELECTION_STRATEGY_LABELS[b.selectionStrategy]} · {b.settings.shuffleOptions ? 'alternativas barajadas' : 'alternativas en orden'} · evita
                        las de las últimas {b.settings.avoidRecent} pruebas
                      </dd>
                      <dt className="text-slate-500">{label}s</dt>
                      <dd>
                        {b.scopeNodeIds.length === 0 ? (
                          `todos los ${labels}`
                        ) : (
                          <ul>
                            {b.scopeNodeIds.map((id) => {
                              const c = chapterById.get(id)
                              return (
                                <li key={id}>
                                  <span className="font-mono text-xs text-slate-500">Nº {c?.number ?? '?'}</span> · {c?.title ?? 'capítulo borrado'}
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </dd>
                    </dl>
                    <div className="text-sm">
                      {stat ? (
                        <>
                          <p>
                            <span className="font-semibold">{stat.attempts}</span> intento(s) · mejor <span className="font-semibold">{percent(stat.bestScore)}</span> · último{' '}
                            <span className="font-semibold">{percent(stat.lastScore)}</span>
                          </p>
                          <ScoreBars scores={stat.scores} to={(id) => `${quizzesPath(course)}/${id}`} />
                        </>
                      ) : (
                        <p className="text-slate-500">Todavía no la has terminado.</p>
                      )}
                    </div>
                  </div>
                </Card>
              )
            })
          )}
        </div>
      )}

      {tab === 'historial' && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Historial</h2>
            <label className="text-sm">
              <span className="mr-2 text-slate-500">Mostrar</span>
              <select
                value={recipeFilter ?? ''}
                onChange={(e) => setTab('historial', e.target.value ? { receta: e.target.value } : {})}
                className={`${inputClass} w-56`}
              >
                <option value="">Todas las pruebas</option>
                <option value="rapidas">Solo pruebas rápidas</option>
                {overview?.blueprints.map((b) => (
                  <option key={b.id} value={b.id}>
                    Receta: {b.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {sessions.length === 0 ? (
            <p className="text-sm text-slate-500">{overview?.sessions.length ? 'No hay pruebas con ese filtro.' : 'Todavía no haces pruebas de este material.'}</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {sessions.map((s) => (
                <SessionRow
                  key={s.id}
                  session={s}
                  scope={scopeShort(s.scopeNodeIds)}
                  to={`${quizzesPath(course)}/${s.id}`}
                  busy={busy}
                  onRepeat={() =>
                    void run(async () => {
                      const next = await studioApi.repeatQuiz(s.id)
                      void navigate(`${quizzesPath(course)}/${next.id}`)
                    })
                  }
                />
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">Se muestran las últimas 30 pruebas. «↻ Repetir» hace las mismas preguntas en otro orden y cuenta como intento de su receta.</p>
        </Card>
      )}

      {tab === 'dominio' && overview && (
        <Mastery course={course} stats={overview.stats} label={label} busy={busy} chapterById={chapterById} onPractice={(ids, n) => void practice(ids, n)} />
      )}

      {tab === 'calidad' && overview && <BankQuality course={course} materialId={materialId} label={label} chapterById={chapterById} />}
    </div>
  )
}

/** Notas de los intentos de una receta, de la más antigua a la última. */
function ScoreBars({ scores, to }: { scores: QuizRecipeStat['scores']; to: (sessionId: string) => string }) {
  const shown = scores.slice(-20)
  return (
    <div className="mt-3">
      <div className="flex h-20 items-end gap-1 border-b border-slate-200 dark:border-slate-700" aria-label="Notas de los intentos">
        {shown.map((s, n) => (
          <Link
            key={s.sessionId}
            to={to(s.sessionId)}
            title={`Intento ${scores.length - shown.length + n + 1} · ${dateTime(s.startedAt)} · ${percent(s.score)}`}
            className={`w-5 rounded-t ${s.score >= 0.8 ? 'bg-emerald-500' : s.score >= 0.6 ? 'bg-amber-500' : 'bg-rose-500'} hover:opacity-80`}
            style={{ height: `${Math.max(4, Math.round(s.score * 100))}%` }}
          />
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500">Cada barra es un intento (pasa el mouse para ver la fecha; clic para abrirlo).</p>
    </div>
  )
}

function MasteryBar({ stat }: { stat: MasteryStat }) {
  const value = stat.recentRate ?? 0
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div className={`h-full ${LEVELS[stat.level].bar}`} style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
      <span className="w-12 text-right text-xs tabular-nums">{stat.recentRate === null ? '–' : percent(stat.recentRate)}</span>
    </div>
  )
}

export const LevelBadge = ({ level }: { level: MasteryLevel }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${LEVELS[level].badge}`}>{LEVELS[level].label}</span>
)

/**
 * Tramos del mapa de dominio: el acierto reciente en cinco pasos de un solo tono (azul), del
 * claro (poco acierto) al oscuro (dominado). En oscuro la escala se invierte: lo que retrocede
 * hacia el fondo es lo oscuro. Validado con la skill dataviz (rampa ordinal, fondos blanco y
 * slate-900). Los tres primeros tramos quedan bajo el 60 % («reforzar»).
 */
const MAP_STEPS = [
  { upTo: 0.2, label: '0–19 %', cell: 'bg-[#84b9f3] text-slate-900 dark:bg-[#1757ac] dark:text-white' },
  { upTo: 0.4, label: '20–39 %', cell: 'bg-[#519ced] text-slate-900 dark:bg-[#2370cd] dark:text-white' },
  { upTo: 0.6, label: '40–59 %', cell: 'bg-[#257de0] text-white dark:bg-[#338ced] dark:text-slate-900' },
  { upTo: 0.8, label: '60–79 %', cell: 'bg-[#1b64be] text-white dark:bg-[#6aabf1] dark:text-slate-900' },
  { upTo: Infinity, label: '80–100 %', cell: 'bg-[#0f4a96] text-white dark:bg-[#b6d5f8] dark:text-slate-900' },
] as const
const UNPRACTICED_CELL = 'border border-dashed border-slate-400 text-slate-500 dark:border-slate-600'
const mapStep = (rate: number) => MAP_STEPS.find((s) => rate < s.upTo) ?? MAP_STEPS[MAP_STEPS.length - 1]

/**
 * Mapa de calor del dominio: una fila por capítulo y una celda por concepto, con el color del
 * acierto de sus últimas respuestas. Los conceptos sin practicar van con borde punteado (sin
 * dato, no 0 %). El detalle de cada celda aparece al pasar el cursor o con el foco; la lista
 * «Dominio por capítulo», debajo, es la misma información en forma de tabla.
 */
function MasteryMap({ course, stats, label }: { course: Course; stats: QuizStats; label: string }) {
  const rows = [...stats.chapters]
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
    .map((chapter) => ({
      chapter,
      concepts: stats.concepts.filter((c) => c.nodeId === chapter.nodeId).sort((a, b) => a.name.localeCompare(b.name, 'es')),
    }))
    .filter((r) => r.concepts.length > 0)
  if (rows.length === 0) return null
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">🗺 Mapa de dominio</h2>
      <p className="mb-3 text-xs text-slate-500">
        Una fila por {label.toLowerCase()}; cada cuadro es uno de sus conceptos, con el acierto de tus últimas 10 respuestas. Pasa el cursor por un cuadro para ver su
        nombre.
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400" aria-label="Escala del mapa">
        {MAP_STEPS.map((s) => (
          <span key={s.label} className="flex items-center gap-1">
            <span className={`inline-block h-3 w-5 rounded ${s.cell}`} aria-hidden />
            {s.label}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className={`inline-block h-3 w-5 rounded ${UNPRACTICED_CELL}`} aria-hidden />
          sin practicar
        </span>
        <span className="text-slate-500">· bajo 60 % = reforzar</span>
      </div>
      <div className="space-y-2">
        {rows.map(({ chapter, concepts }) => {
          const to = chapterLink(course, chapter.nodeId)
          const title = `Nº ${chapter.number ?? '–'} · ${chapter.title}`
          return (
            <div key={chapter.nodeId} className="grid items-start gap-2 sm:grid-cols-[14rem_1fr]">
              <span className="truncate pt-1 text-xs text-slate-600 dark:text-slate-400" title={title}>
                {to ? (
                  <Link to={to} className="hover:underline">
                    {title}
                  </Link>
                ) : (
                  title
                )}
              </span>
              <div className="flex flex-wrap gap-0.5">
                {concepts.map((c) => {
                  const practiced = c.recentRate !== null
                  const detail = practiced
                    ? `${c.correct}/${c.answered} correctas · últimas respuestas ${percent(c.recentRate)} · ${LEVELS[c.level].label}`
                    : 'sin practicar'
                  return (
                    <span
                      key={c.conceptId}
                      tabIndex={0}
                      aria-label={`${c.name}: ${detail}`}
                      className={`group relative flex h-8 min-w-12 items-center justify-center rounded px-1 text-xs font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        practiced ? mapStep(c.recentRate!).cell : UNPRACTICED_CELL
                      }`}
                    >
                      {practiced ? Math.round(c.recentRate! * 100) : '–'}
                      <span
                        role="tooltip"
                        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-60 -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1.5 text-left font-normal text-white shadow-lg group-hover:block group-focus:block dark:bg-slate-700"
                      >
                        <span className="block font-medium">{c.name}</span>
                        <span className="block text-slate-300">{detail}</span>
                      </span>
                    </span>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' })

/**
 * Evolución por semana: una columna por semana con su acierto (un solo tono), la línea del 60 %
 * («reforzar») y el detalle al pasar el cursor. Las semanas sin pruebas quedan vacías. Debajo,
 * la misma información como tabla.
 */
function WeeklyProgress({ weeks }: { weeks: QuizWeekStat[] }) {
  if (weeks.length === 0) return null
  const lastWithData = weeks.findLast((w) => w.rate !== null)
  // Con muchas semanas, una etiqueta cada cuatro (y siempre la actual).
  const every = weeks.length > 12 ? 4 : 1
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">📈 Evolución por semana</h2>
      <p className="mb-4 text-xs text-slate-500">
        Acierto de todas tus respuestas de cada semana (de lunes a domingo). Pasa el cursor por una columna para ver el detalle.
      </p>
      <div className="relative ml-9 h-40 border-b border-slate-300 dark:border-slate-600">
        {[0, 0.5, 1].map((v) => (
          <span key={v} className="absolute -left-9 w-7 -translate-y-1/2 text-right text-[10px] text-slate-500 tabular-nums" style={{ top: `${(1 - v) * 100}%` }}>
            {v * 100} %
          </span>
        ))}
        <div className="absolute inset-x-0 border-t border-dashed border-slate-400 dark:border-slate-500" style={{ top: `${(1 - WEAK_RATE) * 100}%` }} aria-hidden>
          <span className="absolute -top-4 right-0 text-[10px] text-slate-500">60 % · reforzar</span>
        </div>
        <div className="absolute inset-0 flex items-end gap-0.5">
          {weeks.map((w) => {
            const detail =
              w.rate === null
                ? 'sin pruebas'
                : `${percent(w.rate)} · ${w.correct}/${w.answered} correctas · ${w.sessions} prueba(s)`
            return (
              <div
                key={w.weekStart}
                tabIndex={0}
                aria-label={`Semana del ${shortDay(w.weekStart)}: ${detail}`}
                className="group relative flex h-full max-w-10 flex-1 items-end justify-center outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {w.rate !== null && (
                  <div
                    className="w-full rounded-t bg-[#2370cd] group-hover:bg-[#1b64be] dark:bg-[#338ced] dark:group-hover:bg-[#6aabf1]"
                    style={{ height: `max(${w.rate * 100}%, 2px)` }}
                  />
                )}
                {w === lastWithData && (
                  <span className="absolute text-[10px] font-medium text-slate-700 tabular-nums dark:text-slate-300" style={{ bottom: `calc(${w.rate! * 100}% + 2px)` }}>
                    {percent(w.rate)}
                  </span>
                )}
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-52 -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus:block dark:bg-slate-700"
                >
                  <span className="block font-medium">Semana del {shortDay(w.weekStart)}</span>
                  <span className="block text-slate-300">{detail}</span>
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="ml-9 flex gap-0.5">
        {weeks.map((w, n) => (
          <span key={w.weekStart} className="max-w-10 flex-1 overflow-visible whitespace-nowrap pt-1 text-center text-[10px] text-slate-500">
            {n % every === 0 || n === weeks.length - 1 ? shortDay(w.weekStart) : ''}
          </span>
        ))}
      </div>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-slate-500">Ver como tabla</summary>
        <table className="mt-2 w-full max-w-md text-left tabular-nums">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1 font-normal">Semana del</th>
              <th className="py-1 font-normal">Pruebas</th>
              <th className="py-1 font-normal">Correctas</th>
              <th className="py-1 font-normal">Acierto</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {[...weeks].reverse().map((w) => (
              <tr key={w.weekStart}>
                <td className="py-1">{shortDay(w.weekStart)}</td>
                <td className="py-1">{w.sessions}</td>
                <td className="py-1">{w.answered ? `${w.correct}/${w.answered}` : '–'}</td>
                <td className="py-1">{percent(w.rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  )
}

/** Bajo este acierto un tema se marca «reforzar» (el mismo umbral del backend, `WEAK_RATE`). */
const WEAK_RATE = 0.6

const FLAGS: Record<QuestionFlag, { label: string; hint: string }> = {
  too_hard: { label: 'Casi nadie la acierta', hint: 'Revisa si el enunciado es claro y si la alternativa correcta lo es de verdad.' },
  too_easy: { label: 'Siempre se acierta', hint: 'Puede ser obvia: los distractores no la hacen pensar.' },
  dead_distractor: { label: 'Distractor sin uso', hint: 'Una alternativa incorrecta nunca se marca: no funciona como distractor.' },
}

/**
 * Calidad del banco: el acierto de cada pregunta que ya salió en pruebas cerradas y cuántas
 * veces se marcó cada alternativa, con las que merecen revisión primero.
 */
function BankQuality({
  course,
  materialId,
  label,
  chapterById,
}: {
  course: Course
  materialId: string
  label: string
  chapterById: Map<string, QuizOverview['chapters'][number]>
}) {
  const [quality, setQuality] = useState<QuestionBankQuality | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState<EditableQuestion | null>(null)
  const [flash, setFlash] = useState<{ message: string; undo?: () => void } | null>(null)
  useEffect(() => {
    let active = true
    studioApi
      .quizQuality(materialId)
      .then((next) => active && setQuality(next))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [materialId, reload])
  const run = (action: () => Promise<unknown>, message: string, undo?: () => void) =>
    action()
      .then(() => {
        setFlash(message ? { message, undo } : null)
        setReload((n) => n + 1)
      })
      .catch((e: unknown) => setFlash({ message: errorMessage(e) }))
  const openEditor = (id: string) => void run(async () => setEditing(await studioApi.getQuestion(id)), '')
  const retire = (id: string) =>
    void run(
      () => studioApi.retireQuestion(id),
      'Pregunta retirada: ya no sale en las pruebas.',
      () => void run(() => studioApi.restoreQuestion(id), 'Pregunta restaurada.'),
    )
  if (error) return <Notice kind="error">{error}</Notice>
  if (!quality) return <p className="text-sm text-slate-500">Cargando…</p>
  const flagged = quality.questions.filter((q) => q.flags.length > 0)
  const shown = showAll ? quality.questions : flagged
  const tile = 'rounded-lg border border-slate-200 p-3 dark:border-slate-800'
  return (
    <div className="space-y-6">
      <Card className="p-5 text-sm">
        <p className="text-slate-600 dark:text-slate-400">
          Cómo funcionan tus preguntas, según tus pruebas terminadas. Una pregunta merece revisión si <strong>casi nadie la acierta</strong> (salió 3 veces o más
          con menos de 30 % de acierto), si <strong>siempre se acierta</strong> (5 veces o más) o si tiene un <strong>distractor sin uso</strong>: una alternativa
          incorrecta que nadie marcó en 5 respuestas o más.
        </p>
      </Card>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={tile}>
          <p className="text-xs text-slate-500">Preguntas aprobadas</p>
          <p className="text-2xl font-bold tabular-nums">{quality.approved}</p>
        </div>
        <div className={tile}>
          <p className="text-xs text-slate-500">Ya salieron en una prueba</p>
          <p className="text-2xl font-bold tabular-nums">{quality.asked}</p>
        </div>
        <div className={tile}>
          <p className="text-xs text-slate-500">Para revisar</p>
          <p className="text-2xl font-bold tabular-nums">{flagged.length}</p>
        </div>
      </div>
      {flash && (
        <Notice kind="info">
          {flash.message}{' '}
          {flash.undo && (
            <button type="button" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400" onClick={flash.undo}>
              Deshacer
            </button>
          )}
        </Notice>
      )}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{showAll ? 'Todas las preguntas que salieron' : '⚠ Preguntas para revisar'}</h2>
          {quality.asked > 0 && (
            <button type="button" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Ver solo las que tienen avisos' : `Ver las ${quality.asked} que salieron`}
            </button>
          )}
        </div>
        {quality.asked === 0 ? (
          <p className="text-sm text-slate-500">Todavía no terminas ninguna prueba: aquí verás cómo funciona cada pregunta.</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-slate-500">
            Ninguna pregunta tiene avisos por ahora. Con pocas respuestas cuesta juzgarlas: los avisos aparecen cuando una pregunta sale 3 o 5 veces.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {shown.slice(0, 50).map((q) => {
              const chapter = q.nodeId ? chapterById.get(q.nodeId) : undefined
              const to = chapterLink(course, q.nodeId ?? undefined)
              if (editing?.id === q.questionId) {
                return (
                  <li key={q.questionId} className="py-4">
                    <QuestionEditor
                      question={editing}
                      onCancel={() => setEditing(null)}
                      onSave={async (edit) => {
                        await studioApi.editQuestion(q.questionId, edit)
                        setEditing(null)
                        setFlash({ message: 'Pregunta guardada. Sus respuestas anteriores siguen contando: es la misma pregunta.' })
                        setReload((n) => n + 1)
                      }}
                    />
                  </li>
                )
              }
              return (
                <li key={q.questionId} className="py-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="flex-1 font-medium">
                      <InlineMarkdown text={q.stem} />
                    </p>
                    <span className="flex gap-2">
                      <button type="button" className={smallButton} onClick={() => openEditor(q.questionId)}>
                        Editar
                      </button>
                      <button type="button" className={smallButton} onClick={() => retire(q.questionId)}>
                        Retirar
                      </button>
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {chapter &&
                      (to ? (
                        <Link to={to} className="text-indigo-600 hover:underline dark:text-indigo-400">
                          {label} Nº {chapter.number ?? '–'} · {chapter.title}
                        </Link>
                      ) : (
                        `${label} Nº ${chapter.number ?? '–'} · ${chapter.title}`
                      ))}
                    {chapter && ' · '}
                    salió {q.asked} vez(ces) · {q.correct}/{q.asked} correctas ({percent(q.rate)})
                    {q.answered < q.asked && ` · ${q.asked - q.answered} sin responder`}
                  </p>
                  {q.flags.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {q.flags.map((f) => (
                        <li key={f} className="text-xs text-amber-800 dark:text-amber-300">
                          ⚠ <strong>{FLAGS[f].label}.</strong> {FLAGS[f].hint}
                        </li>
                      ))}
                    </ul>
                  )}
                  <ul className="mt-2 space-y-1">
                    {q.options.map((o) => {
                      const share = q.answered ? o.picks / q.answered : 0
                      return (
                        <li key={o.optionId} className="grid grid-cols-[1fr_8rem] items-center gap-3 text-xs">
                          <span className={o.isCorrect ? 'font-medium' : 'text-slate-600 dark:text-slate-400'}>
                            {o.isCorrect ? '✓ ' : ''}
                            <InlineMarkdown text={o.text} />
                            {o.isCorrect && <span className="text-slate-500"> (correcta)</span>}
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="h-2 flex-1 overflow-hidden rounded bg-slate-200 dark:bg-slate-800" aria-hidden>
                              <span className="block h-full rounded bg-[#2370cd] dark:bg-[#338ced]" style={{ width: `${share * 100}%` }} />
                            </span>
                            <span className="w-8 text-right tabular-nums text-slate-500" title={`${o.picks} de ${q.answered} respuestas`}>
                              {o.picks}
                            </span>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              )
            })}
          </ul>
        )}
        {shown.length > 50 && <p className="mt-2 text-xs text-slate-500">Se muestran las primeras 50.</p>}
      </Card>
    </div>
  )
}

/** Dominio por capítulo y por concepto, con todas las pruebas cerradas del material. */
function Mastery({
  course,
  stats,
  label,
  busy,
  chapterById,
  onPractice,
}: {
  course: Course
  stats: QuizStats
  label: string
  busy: boolean
  chapterById: Map<string, QuizOverview['chapters'][number]>
  onPractice: (nodeIds: string[], approved: number) => void
}) {
  const chapters = [...stats.chapters].sort(byWeakness)
  const weakConcepts = stats.concepts.filter((c) => c.level === 'weak').sort(byWeakness)
  const conceptsOf = (nodeId: string) => stats.concepts.filter((c) => c.nodeId === nodeId).sort(byWeakness)
  const weakChapters = chapters.filter((c) => c.level === 'weak' && c.approved > 0)
  const tile = 'rounded-lg border border-slate-200 p-3 dark:border-slate-800'

  if (stats.closedSessions === 0) {
    return (
      <Card className="p-5">
        <p className="text-sm text-slate-500">
          Aquí verás tu acierto por {label.toLowerCase()} y por concepto cuando termines tu primera prueba. Cada respuesta suma: así sabes qué temas reforzar.
        </p>
      </Card>
    )
  }
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-4">
        <div className={tile}>
          <p className="text-xs text-slate-500">Pruebas terminadas</p>
          <p className="text-2xl font-bold tabular-nums">{stats.closedSessions}</p>
        </div>
        <div className={tile}>
          <p className="text-xs text-slate-500">Respuestas</p>
          <p className="text-2xl font-bold tabular-nums">{stats.answered}</p>
        </div>
        <div className={tile}>
          <p className="text-xs text-slate-500">Acierto total</p>
          <p className="text-2xl font-bold tabular-nums">{percent(stats.answered ? stats.correct / stats.answered : null)}</p>
        </div>
        <div className={tile}>
          <p className="text-xs text-slate-500">Conceptos por reforzar</p>
          <p className="text-2xl font-bold tabular-nums">{weakConcepts.length}</p>
        </div>
      </div>

      {weakConcepts.length > 0 && (
        <Card className="p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">🔁 Conceptos para reforzar</h2>
            {weakChapters.length > 0 && (
              <button
                type="button"
                className={primaryButton}
                disabled={busy}
                onClick={() => onPractice(weakChapters.map((c) => c.nodeId), weakChapters.reduce((sum, c) => sum + c.approved, 0))}
              >
                Practicar los {weakChapters.length} {label.toLowerCase()}(s) débiles
              </button>
            )}
          </div>
          <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
            {weakConcepts.slice(0, 12).map((c) => {
              const chapter = c.nodeId ? chapterById.get(c.nodeId) : undefined
              const to = chapterLink(course, c.nodeId ?? undefined)
              const refs = formatRefs(c.sourceRefs)
              return (
                <li key={c.conceptId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{c.name}</span>
                    <span className="block text-xs text-slate-500">
                      {chapter &&
                        (to ? (
                          <Link to={to} className="text-indigo-600 hover:underline dark:text-indigo-400">
                            Nº {chapter.number ?? '–'} · {chapter.title}
                          </Link>
                        ) : (
                          `Nº ${chapter.number ?? '–'} · ${chapter.title}`
                        ))}
                      {refs && ` · ${refs}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-xs text-slate-500">
                      {c.correct}/{c.answered}
                    </span>
                    <MasteryBar stat={c} />
                  </span>
                </li>
              )
            })}
          </ul>
          {weakConcepts.length > 12 && (
            <p className="mt-2 text-xs text-slate-500">
              Y {weakConcepts.length - 12} más: los ves al abrir cada {label.toLowerCase()} en el dominio de abajo.
            </p>
          )}
        </Card>
      )}

      <WeeklyProgress weeks={stats.weeks} />

      <MasteryMap course={course} stats={stats} label={label} />

      <Card className="p-5">
        <h2 className="mb-1 font-semibold">Dominio por {label.toLowerCase()}</h2>
        <p className="mb-3 text-xs text-slate-500">
          El porcentaje es el acierto de tus últimas 10 respuestas de cada tema (las sin responder cuentan como incorrectas): menos de 60 % = reforzar; 80 % o más con al
          menos 3 respuestas = dominado. Abre un {label.toLowerCase()} para ver sus conceptos.
        </p>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {chapters.map((c) => {
            const concepts = conceptsOf(c.nodeId)
            const to = chapterLink(course, c.nodeId)
            return (
              <li key={c.nodeId} className="py-2">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-xs text-slate-500">Nº {c.number ?? '–'}</span> · <span className="font-medium">{c.title}</span>
                      <span className="block text-xs text-slate-500">
                        {c.answered ? `${c.correct}/${c.answered} correctas` : 'sin respuestas'} · {c.seen} de {c.approved} preguntas vistas
                        {c.lastAt ? ` · última vez ${dateTime(c.lastAt)}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <MasteryBar stat={c} />
                      <LevelBadge level={c.level} />
                      <button
                        type="button"
                        className={smallButton}
                        disabled={busy || c.approved === 0}
                        onClick={(e) => {
                          e.preventDefault()
                          onPractice([c.nodeId], c.approved)
                        }}
                      >
                        Practicar
                      </button>
                    </span>
                  </summary>
                  <div className="mt-2 ml-4 border-l border-slate-200 pl-3 dark:border-slate-700">
                    {to && (
                      <Link to={to} className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                        📖 Abrir el {label.toLowerCase()}
                      </Link>
                    )}
                    {concepts.length === 0 ? (
                      <p className="text-xs text-slate-500">Sin conceptos con respuestas todavía.</p>
                    ) : (
                      <ul className="mt-1 space-y-1 text-sm">
                        {concepts.map((k) => (
                          <li key={k.conceptId} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              {k.name}
                              {formatRefs(k.sourceRefs) && <span className="ml-1 text-xs text-slate-500">({formatRefs(k.sourceRefs)})</span>}
                            </span>
                            <span className="flex items-center gap-3">
                              <span className="text-xs text-slate-500">
                                {k.correct}/{k.answered}
                              </span>
                              <MasteryBar stat={k} />
                              <LevelBadge level={k.level} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}

/** Por qué un capítulo no se puede elegir, en el orden en que conviene resolverlo. */
function unavailableReason(c: QuizOverview['chapters'][number], isBook: boolean): string {
  if (c.draft > 0) return `${c.draft} pregunta(s) por aprobar en Revisión`
  if (c.queued) return 'sus preguntas están en la cola de Claude Code'
  if (c.busyWith === 'translate_book_chapter') return 'en la cola para traducirse'
  if (c.busyWith === 'generate_guiding_questions') return 'traducido; sus preguntas guía están en la cola (después puedes generar las de prueba)'
  if (c.busyWith) return 'su texto tiene otro trabajo en la cola'
  if (c.hasText) return 'sin preguntas: pídelas más abajo'
  return isBook ? 'sin traducir ni escribir' : 'sin texto: escríbelo o procésalo'
}

const inQuestions = (n: number) => `${n} aprobada(s)`
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(Number.isFinite(n) ? Math.round(n) : min, min), max)

export function SessionRow({ session: s, scope, to, busy, onRepeat }: { session: QuizSessionSummary; scope: string; to: string; busy: boolean; onRepeat: () => void }) {
  const tone =
    s.status === 'in_progress'
      ? 'text-sky-700 dark:text-sky-300'
      : s.score !== null && s.score >= 0.7
        ? 'text-emerald-700 dark:text-emerald-300'
        : 'text-amber-700 dark:text-amber-300'
  return (
    <li className="flex items-center gap-2">
      <Link to={to} className="flex flex-1 flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <span>
          <span className="font-medium">{s.name}</span>
          <span className="ml-2 text-xs text-slate-500">{dateTime(s.startedAt)}</span>
          <span className="block text-xs text-slate-500">
            {s.total} preguntas · {scope}
          </span>
        </span>
        <span className="text-sm">
          <span className="text-slate-500">{QUIZ_STATUS_LABELS[s.status]} · </span>
          {s.status === 'in_progress' ? (
            <span className={tone}>
              {s.answered} de {s.total} respondidas
            </span>
          ) : (
            <span className={`font-medium ${tone}`}>
              {s.correctCount}/{s.total} · {percent(s.score)}
              {s.durationSeconds !== null && <span className="font-normal text-slate-500"> · ⏱ {clock(s.durationSeconds)}</span>}
            </span>
          )}
        </span>
      </Link>
      {s.status !== 'in_progress' && (
        <button type="button" className={smallButton} disabled={busy} title="Una prueba nueva con las mismas preguntas, en otro orden" onClick={onRepeat}>
          ↻ Repetir
        </button>
      )}
    </li>
  )
}

// ───────────────────────────── Una prueba ─────────────────────────────

/** Una prueba: en curso (una pregunta a la vez, con la cuenta regresiva) o su resultado. */
export function QuizSessionPage() {
  const course = useCourse()
  const { pruebaId } = useParams()
  const [session, setSession] = useState<QuizSession | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Diferencia entre el reloj del servidor y el del navegador: la cuenta regresiva usa la del servidor.
  const [skew, setSkew] = useState(0)

  const load = (next: QuizSession) => {
    setSkew(new Date(next.serverNow).getTime() - Date.now())
    setSession(next)
  }
  useEffect(() => {
    if (!pruebaId) return
    let active = true
    studioApi
      .quizSession(pruebaId)
      .then((next) => active && load(next))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [pruebaId])

  if (!course) return <NotFound what="Material" />
  if (error && !session) {
    return (
      <div>
        <QuizCrumbs course={course} last="Prueba" />
        <Notice kind="error">{error}</Notice>
      </div>
    )
  }
  if (!session) return <p className="text-sm text-slate-500">Cargando la prueba…</p>
  return (
    <div>
      <QuizCrumbs course={course} last={session.name} />
      {session.status === 'in_progress' ? (
        <QuizRunner key={session.id} course={course} session={session} skew={skew} onSession={load} />
      ) : (
        <QuizResult course={course} session={session} />
      )}
    </div>
  )
}

function QuizRunner({ course, session, skew, onSession }: { course: Course; session: QuizSession; skew: number; onSession: (s: QuizSession) => void }) {
  const firstOpen = session.items.findIndex((i) => !i.answeredAt)
  const [index, setIndex] = useState(firstOpen === -1 ? 0 : firstOpen)
  const [items, setItems] = useState(session.items)
  const immediate = session.config.settings.feedbackMode === 'immediate'
  const [selected, setSelected] = useState<string[]>(session.items[firstOpen === -1 ? 0 : firstOpen]?.selectedOptionIds ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const remaining = useCountdown(session.deadlineAt, skew)
  const elapsed = useElapsed(session.startedAt, skew)
  const item = items[index]
  const answered = items.filter((i) => i.answeredAt).length
  const correct = items.filter((i) => i.result?.isCorrect).length

  // Se acabó el tiempo: el servidor cierra la prueba (expired) y se muestra el resultado.
  const onSessionRef = useRef(onSession)
  useEffect(() => {
    onSessionRef.current = onSession
  })
  const expired = remaining === 0
  useEffect(() => {
    if (!expired) return
    // El margen de red del servidor es de 3 s: se espera un poco más para que la cierre.
    const timer = setTimeout(() => {
      void studioApi
        .quizSession(session.id)
        .then((next) => onSessionRef.current(next))
        .catch((e: unknown) => setError(errorMessage(e)))
    }, 3500)
    return () => clearTimeout(timer)
  }, [expired, session.id])

  const go = (next: number, list = items) => {
    setIndex(next)
    setSelected(list[next]?.selectedOptionIds ?? [])
    setError(null)
  }
  const saved = item.selectedOptionIds ?? []
  const changed = selected.length !== saved.length || selected.some((id) => !saved.includes(id))
  const toggle = (optionId: string) => {
    // Con feedback inmediato la respuesta queda firme; al final, se puede cambiar hasta entregar.
    if (item.answeredAt && immediate) return
    setSelected((s) => (item.type === 'multiple_choice' ? (s.includes(optionId) ? s.filter((x) => x !== optionId) : [...s, optionId]) : [optionId]))
  }
  const answer = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await studioApi.answerQuiz(session.id, item.id, selected)
      const next = items.map((i) => (i.id === result.item.id ? result.item : i))
      setItems(next)
      if (!immediate) {
        // Sin feedback que leer: se pasa a la siguiente sin responder.
        const open = next.findIndex((i, n) => n > index && !i.answeredAt)
        const any = next.findIndex((i) => !i.answeredAt)
        if (open !== -1 || any !== -1) go(open !== -1 ? open : any, next)
      }
    } catch (e) {
      setError(errorMessage(e))
      // Si la prueba se cerró (tiempo o entrega en otra pestaña), se recarga.
      if (/tiempo|entreg/i.test(errorMessage(e))) void studioApi.quizSession(session.id).then(onSession)
    } finally {
      setBusy(false)
    }
  }
  const submit = async () => {
    setBusy(true)
    try {
      onSession(await studioApi.submitQuiz(session.id))
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  const nextOpen = items.findIndex((i, n) => n > index && !i.answeredAt)
  const anyOpen = items.findIndex((i) => !i.answeredAt)

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{session.name}</h1>
          <p className="text-sm text-slate-500">
            {answered} de {items.length} respondidas{immediate ? ` · ${correct} correcta(s)` : ' · el resultado se ve al entregar'}
          </p>
        </div>
        <div className="text-right">
          {remaining !== null ? (
            <Countdown seconds={remaining} total={session.config.timeLimitSeconds ?? 0} />
          ) : (
            <span role="timer" className="rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-lg font-semibold tabular-nums text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              ⏱ {clock(elapsed)}
            </span>
          )}
          {remaining !== null && <p className="mt-1 text-xs text-slate-500">Llevas {clock(elapsed)}</p>}
        </div>
      </header>

      {session.warnings.length > 0 && (
        <div className="mb-4 space-y-2">
          {session.warnings.map((w) => (
            <Notice key={w} kind="info">
              {w}
            </Notice>
          ))}
        </div>
      )}

      <nav aria-label="Preguntas" className="mb-4 flex flex-wrap gap-1">
        {items.map((i, n) => (
          <button
            key={i.id}
            type="button"
            onClick={() => go(n)}
            aria-current={n === index}
            className={`h-8 w-8 rounded-md border text-xs font-medium ${n === index ? 'ring-2 ring-indigo-500' : ''} ${
              !i.answeredAt
                ? 'border-slate-300 dark:border-slate-700'
                : !i.result
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                  : i.result.isCorrect
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'border-rose-400 bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
            }`}
          >
            {i.position}
          </button>
        ))}
      </nav>

      <Card className="p-5">
        <QuestionView item={item} selected={item.answeredAt && immediate ? saved : selected} onToggle={toggle} />
        {!immediate && item.answeredAt && !changed && <p className="mt-3 text-sm text-indigo-700 dark:text-indigo-300">Respuesta guardada. Puedes cambiarla hasta entregar.</p>}
        {item.result && <Feedback course={course} item={item} />}
        {error && (
          <div className="mt-3">
            <Notice kind="error">{error}</Notice>
          </div>
        )}
        <div className="mt-4 flex flex-wrap justify-between gap-2">
          <button type="button" className={secondaryButton} disabled={index === 0} onClick={() => go(index - 1)}>
            ← Anterior
          </button>
          {!item.answeredAt || (!immediate && changed) ? (
            <button type="button" className={primaryButton} disabled={busy || selected.length === 0 || remaining === 0} onClick={() => void answer()}>
              {immediate ? 'Responder' : item.answeredAt ? 'Cambiar respuesta' : 'Guardar respuesta'}
            </button>
          ) : nextOpen !== -1 || anyOpen !== -1 ? (
            <button type="button" className={primaryButton} onClick={() => go(nextOpen !== -1 ? nextOpen : anyOpen)}>
              Siguiente pregunta →
            </button>
          ) : (
            <button type="button" className={primaryButton} disabled={busy} onClick={() => void submit()}>
              {immediate ? 'Ver resultado' : 'Entregar prueba'}
            </button>
          )}
        </div>
      </Card>

      {anyOpen !== -1 && (
        <div className="mt-4 text-right text-sm">
          {confirmSubmit ? (
            <span className="inline-flex items-center gap-2">
              Las {items.length - answered} sin responder cuentan como incorrectas.
              <button type="button" className={dangerButton} disabled={busy} onClick={() => void submit()}>
                Entregar igual
              </button>
              <button type="button" className={smallButton} onClick={() => setConfirmSubmit(false)}>
                Seguir
              </button>
            </span>
          ) : (
            <button type="button" className={smallButton} onClick={() => setConfirmSubmit(true)}>
              Entregar ahora
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Segundos desde el inicio de la prueba, según el reloj del servidor. */
function useElapsed(startedAt: string, skew: number): number {
  const start = new Date(startedAt).getTime()
  const compute = () => Math.max(0, Math.floor((Date.now() + skew - start) / 1000))
  const [elapsed, setElapsed] = useState(compute)
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() + skew - start) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [start, skew])
  return elapsed
}

/** Segundos que faltan según el reloj del servidor (null: sin límite). */
function useCountdown(deadlineAt: string | null, skew: number): number | null {
  const deadline = deadlineAt ? new Date(deadlineAt).getTime() : null
  const compute = () => (deadline === null ? null : Math.max(0, Math.ceil((deadline - (Date.now() + skew)) / 1000)))
  const [remaining, setRemaining] = useState(compute)
  useEffect(() => {
    if (deadline === null) return
    const timer = setInterval(() => setRemaining(Math.max(0, Math.ceil((deadline - (Date.now() + skew)) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [deadline, skew])
  return remaining
}

function Countdown({ seconds, total }: { seconds: number; total: number }) {
  const mm = Math.floor(seconds / 60)
  const ss = String(seconds % 60).padStart(2, '0')
  const low = seconds <= Math.min(60, total * 0.1)
  return (
    <span
      role="timer"
      aria-live={low ? 'polite' : 'off'}
      className={`rounded-lg px-3 py-1.5 font-mono text-lg font-semibold tabular-nums ${
        low ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
      }`}
    >
      ⏱ {seconds === 0 ? 'Tiempo' : `${mm}:${ss}`}
    </span>
  )
}

function QuestionView({ item, selected, onToggle }: { item: QuizItem; selected: string[]; onToggle: (id: string) => void }) {
  const multiple = item.type === 'multiple_choice'
  const result = item.result
  return (
    <div>
      <p className="mb-1 text-xs text-slate-500">
        Pregunta {item.position} · {QUESTION_TYPE_LABELS[item.type]}
        {multiple ? ' (marca todas las correctas)' : ''}
      </p>
      <p className="mb-4 font-medium">
        <InlineMarkdown text={item.stem} />
      </p>
      <ul className="space-y-2">
        {item.options.map((o) => {
          const chosen = selected.includes(o.id)
          const isRight = result?.correctOptionIds.includes(o.id)
          const tone = result
            ? isRight
              ? 'border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950'
              : chosen
                ? 'border-rose-400 bg-rose-50 dark:border-rose-700 dark:bg-rose-950'
                : 'border-slate-200 opacity-70 dark:border-slate-800'
            : chosen
              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950'
              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
          return (
            <li key={o.id}>
              <label className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${tone} ${result ? 'cursor-default' : ''}`}>
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  name={item.id}
                  className="mt-0.5"
                  checked={chosen}
                  disabled={!!result}
                  onChange={() => onToggle(o.id)}
                />
                <span className="flex-1">
                  <InlineMarkdown text={o.text} />
                </span>
                {result && isRight && <span aria-label="Correcta">✓</span>}
                {result && chosen && !isRight && <span aria-label="Incorrecta">✗</span>}
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** El feedback de lo que elegiste, la explicación y dónde repasar. */
function Feedback({ course, item }: { course: Course; item: QuizItem }) {
  const result = item.result!
  const unanswered = !item.answeredAt
  return (
    <div
      className={`mt-4 rounded-lg border p-4 text-sm ${
        result.isCorrect ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/40' : 'border-rose-300 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/40'
      }`}
    >
      <p className="font-semibold">{unanswered ? '— Sin responder' : result.isCorrect ? '✓ Correcta' : '✗ Incorrecta'}</p>
      {result.feedback.length > 0 && (
        <ul className="mt-2 space-y-1">
          {result.feedback.map((f) => (
            <li key={f.optionId}>
              <span className="font-medium">{f.isCorrect ? '✓' : '✗'}</span> <InlineMarkdown text={f.text} />
            </li>
          ))}
        </ul>
      )}
      {result.explanation && (
        <p className="mt-2 text-slate-700 dark:text-slate-300">
          <InlineMarkdown text={result.explanation} />
        </p>
      )}
      <ReviewLine course={course} review={result.review} />
    </div>
  )
}

function chapterLink(course: Course, nodeId: string | undefined) {
  const mod = nodeId ? course.modules.find((m) => m.nodeId === nodeId) : undefined
  return mod ? `${coursePath(course)}/modulos/${mod.slug}` : null
}

function ReviewLine({ course, review }: { course: Course; review: QuizItemResult['review'] }) {
  const refs = formatRefs(review.sourceRefs)
  const to = chapterLink(course, review.node?.id)
  if (!review.node && !refs && review.concepts.length === 0) return null
  return (
    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
      📖 Repasar:{' '}
      {review.node &&
        (to ? (
          <Link to={to} className="text-indigo-600 hover:underline dark:text-indigo-400">
            Nº {review.node.number ?? '–'} · {review.node.title}
          </Link>
        ) : (
          `Nº ${review.node.number ?? '–'} · ${review.node.title}`
        ))}
      {refs && ` · ${refs}`}
      {review.concepts.length > 0 && ` · ${review.concepts.map((c) => c.name).join(', ')}`}
    </p>
  )
}

// ───────────────────────────── Resultado ─────────────────────────────

function QuizResult({ course, session }: { course: Course; session: QuizSession }) {
  const wrong = session.items.filter((i) => !i.result?.isCorrect)
  // Qué repasar: los capítulos de las incorrectas, con sus páginas y conceptos.
  const toReview = useMemo(() => {
    const byNode = new Map<string, { node: QuizItemResult['review']['node']; refs: Set<string>; concepts: Set<string>; count: number }>()
    for (const item of wrong) {
      const review = item.result!.review
      const key = review.node?.id ?? '—'
      const entry = byNode.get(key) ?? { node: review.node, refs: new Set<string>(), concepts: new Set<string>(), count: 0 }
      entry.count++
      const refs = formatRefs(review.sourceRefs)
      if (refs) entry.refs.add(refs)
      for (const c of review.concepts) entry.concepts.add(c.name)
      byNode.set(key, entry)
    }
    return [...byNode.values()].sort((a, b) => b.count - a.count || (a.node?.number ?? 0) - (b.node?.number ?? 0))
  }, [wrong])
  const navigate = useNavigate()
  const [again, setAgain] = useState({ timeLimitSeconds: session.config.timeLimitSeconds, feedbackMode: session.config.settings.feedbackMode })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const repeat = async () => {
    setBusy(true)
    setError(null)
    try {
      const next = await studioApi.repeatQuiz(session.id, again)
      void navigate(`${quizzesPath(course)}/${next.id}`)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{session.name}</h1>
          <p className="text-sm text-slate-500">
            {QUIZ_STATUS_LABELS[session.status]} · {dateTime(session.startedAt)}
            {session.durationSeconds !== null ? ` · ⏱ ${clock(session.durationSeconds)}` : ''} · límite: {minutesLabel(session.config.timeLimitSeconds)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-3xl font-bold tabular-nums">{percent(session.score)}</p>
          <p className="text-sm text-slate-500">
            {session.correctCount} de {session.total} correctas
            {session.total - session.answered > 0 ? ` · ${session.total - session.answered} sin responder` : ''}
          </p>
        </div>
      </header>

      {toReview.length > 0 && (
        <Card className="mb-6 p-5">
          <h2 className="mb-2 font-semibold">📖 Qué repasar</h2>
          <ul className="space-y-2 text-sm">
            {toReview.map((r) => {
              const to = chapterLink(course, r.node?.id)
              const title = r.node ? `Nº ${r.node.number ?? '–'} · ${r.node.title}` : 'Sin capítulo'
              return (
                <li key={r.node?.id ?? 'none'}>
                  {to ? (
                    <Link to={to} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                      {title}
                    </Link>
                  ) : (
                    <span className="font-medium">{title}</span>
                  )}{' '}
                  <span className="text-slate-500">({r.count} incorrecta(s))</span>
                  {r.refs.size > 0 && <span className="block text-xs text-slate-600 dark:text-slate-400">{[...r.refs].join('; ')}</span>}
                  {r.concepts.size > 0 && <span className="block text-xs text-slate-600 dark:text-slate-400">Conceptos: {[...r.concepts].join(', ')}</span>}
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      <div className="space-y-4">
        {session.items.map((item) => (
          <Card key={item.id} className="p-5">
            <QuestionView item={item} selected={item.selectedOptionIds ?? []} onToggle={() => undefined} />
            {item.result && <Feedback course={course} item={item} />}
            {item.timeSpentMs !== null && <p className="mt-2 text-right text-xs text-slate-500">⏱ {clock(Math.round(item.timeSpentMs / 1000))} en esta pregunta</p>}
          </Card>
        ))}
      </div>

      <Card className="mt-6 p-5">
        <h2 className="mb-1 font-semibold">↻ Repetir esta prueba</h2>
        <p className="mb-3 text-sm text-slate-500">Una prueba nueva con las mismas preguntas, en otro orden. Puedes cambiar el tiempo y el feedback.</p>
        <TimeAndFeedback name="repeat" timeLimitSeconds={again.timeLimitSeconds} feedbackMode={again.feedbackMode} onChange={setAgain} />
        {error && (
          <div className="mt-3">
            <Notice kind="error">{error}</Notice>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={primaryButton} disabled={busy} onClick={() => void repeat()}>
            Repetir
          </button>
          <Link to={quizzesPath(course)} className={secondaryButton}>
            ← Pruebas
          </Link>
          <Link to={`${quizzesPath(course)}?vista=dominio`} className={secondaryButton}>
            📊 Qué reforzar
          </Link>
        </div>
      </Card>
    </div>
  )
}
