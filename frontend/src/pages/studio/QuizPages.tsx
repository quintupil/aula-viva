import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Breadcrumbs, Card, NotFound } from '../../components/ui'
import { type Course, coursePath, findCourseIn, findTemplate, notebookOf, notebookPath, useCatalogVersion } from '../../content'
import {
  errorMessage,
  FEEDBACK_MODE_LABELS,
  type FeedbackMode,
  formatRefs,
  QUESTION_TYPE_LABELS,
  QUIZ_STATUS_LABELS,
  type QuizBlueprint,
  type QuizConfigForm,
  type QuizItem,
  type QuizItemResult,
  type QuizOverview,
  type QuizSession,
  type QuizSessionSummary,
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
function TimeAndFeedback({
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

/**
 * Pruebas de un material (fase 6, iteración 2; doc/as-to-be/14-pruebas-y-dominio.md): las
 * recetas guardadas, una prueba nueva (rápida o como receta) y el historial.
 */
export function QuizzesPage() {
  const course = useCourse()
  const navigate = useNavigate()
  const materialId = course?.materialId
  const [overview, setOverview] = useState<QuizOverview | null>(null)
  const [version, setVersion] = useState(0)
  const [flash, setFlash] = useState<Flash>(null)
  const [form, setForm] = useState(DEFAULT_FORM)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
  const allChapters = overview?.chapters ?? []
  const chapters = allChapters.filter((c) => c.approved > 0)
  // En un libro el texto de un capítulo se traduce; en otros materiales, se procesa.
  const isBook = findTemplate(course.platformSlug)?.levels.some((l) => l.sources?.includes('pdf')) ?? false
  const inScope = form.scopeNodeIds.length
    ? chapters.filter((c) => form.scopeNodeIds.includes(c.nodeId)).reduce((sum, c) => sum + c.approved, 0)
    : (overview?.approvedQuestions ?? 0)
  const label = overview?.chapterLabel ?? 'Capítulo'
  const { name, ...config } = form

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
  const saveBlueprint = () =>
    run(async () => {
      const body = { ...config, name: name.trim() }
      if (editing) await studioApi.updateQuizBlueprint(editing, body)
      else await studioApi.createQuizBlueprint(materialId, body)
      setFlash({ kind: 'ok', message: editing ? 'Receta actualizada.' : `Receta «${body.name}» guardada.` })
      setEditing(null)
      setForm(DEFAULT_FORM)
      setVersion((v) => v + 1)
    })
  const edit = (b: QuizBlueprint) => {
    setEditing(b.id)
    setForm({
      name: b.name,
      questionCount: b.questionCount,
      timeLimitSeconds: b.timeLimitSeconds,
      scopeNodeIds: b.scopeNodeIds,
      feedbackMode: b.settings.feedbackMode,
      shuffleOptions: b.settings.shuffleOptions,
      avoidRecent: b.settings.avoidRecent,
    })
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
  const chapterName = (nodeId: string) => {
    const c = overview?.chapters.find((x) => x.nodeId === nodeId)
    return c ? `Nº ${c.number ?? '–'}` : '?'
  }

  return (
    <div>
      <QuizCrumbs course={course} />
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">🎯 Pruebas</h1>
        <p className="mt-1 text-sm text-slate-500">
          Preguntas al azar del banco aprobado, con tiempo límite y feedback apenas respondes. Solo entran las preguntas aprobadas en{' '}
          <Link to="/revision" className="text-indigo-600 hover:underline dark:text-indigo-400">
            Revisión
          </Link>
          .
        </p>
      </header>
      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      {overview && overview.approvedQuestions === 0 && (
        <div className="mb-4">
          <Notice kind="info">
            Este material todavía no tiene preguntas aprobadas. Genéralas en la página del libro y apruébalas en Revisión.
          </Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{editing ? 'Editar receta' : 'Nueva prueba'}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Preguntas" hint={`${inQuestions(inScope)} en el alcance`}>
              <input
                type="number"
                min={1}
                max={100}
                value={form.questionCount}
                onChange={(e) => setForm({ ...form, questionCount: clamp(Number(e.target.value), 1, 100) })}
                className={inputClass}
              />
            </Field>
          </div>

          <div className="mt-4">
            <TimeAndFeedback
              name="new"
              timeLimitSeconds={form.timeLimitSeconds}
              feedbackMode={form.feedbackMode}
              onChange={(next) => setForm({ ...form, ...next })}
            />
          </div>

          <fieldset className="mt-4">
            <legend className="text-sm font-medium">
              {label}s <span className="font-normal text-slate-500">(ninguno marcado = todos)</span>
            </legend>
            {allChapters.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500">Este material todavía no tiene {label.toLowerCase()}s.</p>
            ) : (
              <>
                <p className="mt-1 text-xs text-slate-500">
                  {chapters.length} de {allChapters.length} con preguntas aprobadas. Los demás aparecen en gris con su motivo.
                </p>
                <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm">
                  {allChapters.map((c) => {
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
              </>
            )}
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

          <div className="mt-4 flex flex-wrap items-end gap-2">
            {!editing && (
              <button type="button" className={primaryButton} disabled={busy || inScope === 0} onClick={() => void start({ materialId, ...config })}>
                Empezar ahora
              </button>
            )}
            <label className="text-sm">
              <span className="mb-1 block text-slate-600 dark:text-slate-400">Nombre de la receta</span>
              <input value={name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="p. ej. Repaso parte II" maxLength={120} className={`${inputClass} w-56`} />
            </label>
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
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Recetas</h2>
          {!overview || overview.blueprints.length === 0 ? (
            <p className="text-sm text-slate-500">Guarda una configuración que repitas (cuántas preguntas, cuánto tiempo, qué {label.toLowerCase()}s) para empezarla con un clic.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {overview.blueprints.map((b) => {
                const running = overview.sessions.find((s) => s.blueprintId === b.id && s.status === 'in_progress')
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-medium">{b.name}</p>
                      <p className="text-xs text-slate-500">
                        {b.questionCount} preguntas · {minutesLabel(b.timeLimitSeconds)} · {FEEDBACK_MODE_LABELS[b.settings.feedbackMode]} ·{' '}
                        {b.scopeNodeIds.length ? b.scopeNodeIds.map(chapterName).join(', ') : `todos los ${label.toLowerCase()}s`}
                      </p>
                    </div>
                    <span className="flex gap-1">
                      <button type="button" className={primaryButton} disabled={busy} onClick={() => void start({ blueprintId: b.id })}>
                        {running ? 'Continuar' : 'Empezar'}
                      </button>
                      <button type="button" className={smallButton} onClick={() => edit(b)}>
                        Editar
                      </button>
                      <button type="button" className={dangerButton} disabled={busy} onClick={() => void remove(b)}>
                        Borrar
                      </button>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6 p-5">
        <h2 className="mb-3 font-semibold">Historial</h2>
        {!overview || overview.sessions.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no haces pruebas de este material.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {overview.sessions.map((s) => (
              <SessionRow
                key={s.id}
                session={s}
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
  if (c.hasText) return isBook ? 'sin preguntas: genéralas en la página del libro' : 'sin preguntas todavía'
  return isBook ? 'sin traducir' : 'texto sin procesar'
}

const inQuestions = (n: number) => `${n} aprobada(s)`
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(Number.isFinite(n) ? Math.round(n) : min, min), max)

function SessionRow({ session: s, to, busy, onRepeat }: { session: QuizSessionSummary; to: string; busy: boolean; onRepeat: () => void }) {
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
      <p className="mb-4 font-medium whitespace-pre-line">{item.stem}</p>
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
                <span className="flex-1">{o.text}</span>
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
              <span className="font-medium">{f.isCorrect ? '✓' : '✗'}</span> {f.text}
            </li>
          ))}
        </ul>
      )}
      {result.explanation && <p className="mt-2 text-slate-700 dark:text-slate-300">{result.explanation}</p>}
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
        </div>
      </Card>
    </div>
  )
}
