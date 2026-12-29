import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Card } from '../../components/ui'
import { type Course, coursePath } from '../../content'
import { errorMessage, type QuizBlueprint, type QuizConfigForm, type QuizOverview, SELECTION_STRATEGY_OPTIONS, studioApi } from '../../studio/api'
import { inputClass, Notice, primaryButton, secondaryButton } from '../../studio/ui'
import { LevelBadge, SessionRow, TimeAndFeedback } from './QuizPages'

const POLL_MS = 15_000
const RECIPE_PREFIX = 'Repaso: '

/** Lo que se configura en el capítulo; el alcance es siempre el propio capítulo. */
type Config = Omit<QuizConfigForm, 'scopeNodeIds'>
const DEFAULT_CONFIG: Config = {
  questionCount: 10,
  timeLimitSeconds: null,
  selectionStrategy: 'weak_first',
  feedbackMode: 'immediate',
  shuffleOptions: true,
  avoidRecent: 2,
}

const onlyChapter = (ids: string[], nodeId: string) => ids.length === 1 && ids[0] === nodeId
const between = (text: string, min: number, max: number) => Math.min(Math.max(Math.round(Number(text)) || min, min), max)

/** La configuración guardada del capítulo: su receta «Repaso: …». Otras recetas del mismo capítulo no se tocan. */
const chapterRecipe = (overview: QuizOverview | null, nodeId: string) =>
  overview?.blueprints.find((b) => b.name.startsWith(RECIPE_PREFIX) && onlyChapter(b.scopeNodeIds, nodeId))

const configOf = (b: QuizBlueprint | undefined): Config =>
  b
    ? {
        questionCount: b.questionCount,
        timeLimitSeconds: b.timeLimitSeconds,
        selectionStrategy: b.selectionStrategy === 'spaced' ? 'random' : b.selectionStrategy,
        ...b.settings,
      }
    : DEFAULT_CONFIG

/**
 * Pestaña «Repaso» de un capítulo: pedir sus preguntas, configurar la prueba y hacerla. Usa el
 * banco y las pruebas del material (fase 6) con el alcance de este capítulo, así que sus
 * resultados cuentan en «Qué reforzar». La configuración se guarda como una receta.
 */
export function ChapterQuiz({ course, nodeId, visible }: { course: Course; nodeId: string; visible: boolean }) {
  const navigate = useNavigate()
  const { materialId } = course
  const [overview, setOverview] = useState<QuizOverview | null>(null)
  const [version, setVersion] = useState(0)
  /** Cambios sin guardar sobre la configuración del capítulo. */
  const [changes, setChanges] = useState<Partial<Config>>({})
  const [toGenerate, setToGenerate] = useState(10)
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error' | 'info'; message: string } | null>(null)

  // El panel queda montado aunque no se vea: se pide al abrir la pestaña, y de nuevo al volver a ella.
  useEffect(() => {
    if (!visible) return
    let active = true
    studioApi
      .quizOverview(materialId)
      .then((next) => active && setOverview(next))
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [materialId, visible, version])

  const chapter = overview?.chapters.find((c) => c.nodeId === nodeId)
  const queued = chapter?.queued ?? false
  useEffect(() => {
    if (!queued || !visible) return
    const timer = setInterval(() => setVersion((v) => v + 1), POLL_MS)
    return () => clearInterval(timer)
  }, [queued, visible])

  if (!overview) return flash ? <Notice kind={flash.kind}>{flash.message}</Notice> : <p className="text-sm text-slate-500">Cargando las preguntas…</p>
  if (!chapter) return <Notice kind="info">Este capítulo no admite preguntas.</Notice>

  const recipe = chapterRecipe(overview, nodeId)
  const saved = configOf(recipe)
  const config: Config = { ...saved, ...changes }
  const dirty = (Object.keys(changes) as (keyof Config)[]).some((key) => config[key] !== saved[key])
  const change = (next: Partial<Config>) => setChanges((prev) => ({ ...prev, ...next }))
  const running = recipe && overview.sessions.find((s) => s.blueprintId === recipe.id && s.status === 'in_progress')
  const sessions = overview.sessions.filter((s) => onlyChapter(s.scopeNodeIds, nodeId))
  const stat = overview.stats.chapters.find((c) => c.nodeId === nodeId)
  const weak = overview.stats.concepts.filter((c) => c.nodeId === nodeId && c.level === 'weak')
  const quizzes = `${coursePath(course)}/pruebas`
  const total = chapter.approved + chapter.draft
  // La API pide las preguntas por número de capítulo: tiene que identificar solo a este.
  const { number } = chapter
  const addressable = number !== null && overview.chapters.filter((c) => c.number === number).length === 1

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
  const generate = () =>
    run(async () => {
      if (number === null) return
      const result = await studioApi.generateQuestions(materialId, [number], toGenerate)
      setFlash(
        result.queued
          ? { kind: 'ok', message: `${toGenerate} preguntas pedidas. Procésalas en Claude Code con /aula-procesar y después apruébalas en Revisión.` }
          : { kind: 'info', message: result.skipped.join(' ') || 'No se agregó nada a la cola.' },
      )
      setVersion((v) => v + 1)
    })
  const saveConfig = async (): Promise<QuizBlueprint> => {
    if (recipe && !dirty) return recipe
    const body = { ...config, scopeNodeIds: [nodeId], name: `${RECIPE_PREFIX}${number === null ? '' : `${number}. `}${chapter.title}`.slice(0, 120).trim() }
    const next = recipe ? await studioApi.updateQuizBlueprint(recipe.id, body) : await studioApi.createQuizBlueprint(materialId, body)
    setOverview((prev) => prev && { ...prev, blueprints: [...prev.blueprints.filter((b) => b.id !== next.id), next] })
    setChanges({})
    return next
  }
  const save = () =>
    run(async () => {
      await saveConfig()
      setFlash({ kind: 'ok', message: 'Configuración guardada para este capítulo.' })
    })
  const start = () =>
    run(async () => {
      const blueprintId = running && recipe ? recipe.id : (await saveConfig()).id
      const session = await studioApi.startQuiz({ blueprintId })
      void navigate(`${quizzes}/${session.id}`)
    })
  const repeat = (id: string) =>
    run(async () => {
      const session = await studioApi.repeatQuiz(id)
      void navigate(`${quizzes}/${session.id}`)
    })

  const blocked = queued
    ? 'Las preguntas ya están en la cola de Claude Code.'
    : chapter.busyWith
      ? 'El texto del capítulo tiene otro trabajo en la cola: espera a que termine.'
      : !chapter.hasText
        ? 'El capítulo necesita un texto aprobado o ya procesado para sacar preguntas.'
        : !addressable
          ? 'El número de este capítulo falta o está repetido: corrígelo en Estructura.'
          : null

  return (
    <div className="space-y-4">
      {flash && <Notice kind={flash.kind}>{flash.message}</Notice>}

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Preguntas de este capítulo</h2>
          {stat && <LevelBadge level={stat.level} />}
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {chapter.approved} aprobada(s) · {chapter.draft} por revisar
          {queued && ' · ⏳ en la cola'}
          {stat && stat.answered > 0 && ` · ${stat.correct} de ${stat.answered} respuestas correctas`}
        </p>
        {weak.length > 0 && <p className="mt-1 text-sm">Conceptos por reforzar: {weak.map((c) => c.name).join(', ')}.</p>}
        {chapter.draft > 0 && (
          <p className="mt-3">
            <Link to="/revision" className={secondaryButton}>
              Revisar las {chapter.draft} pendientes
            </Link>
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="mb-1 block text-slate-600 dark:text-slate-400">Cuántas pedir</span>
            <input
              type="number"
              min={1}
              max={30}
              value={toGenerate}
              onChange={(e) => setToGenerate(between(e.target.value, 1, 30))}
              className={`${inputClass} w-24`}
            />
          </label>
          <button type="button" className={total ? secondaryButton : primaryButton} disabled={busy || blocked !== null} onClick={() => void generate()}>
            {total ? 'Pedir más preguntas' : 'Pedir preguntas'}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">{blocked ?? 'Las escribe Claude Code desde el texto del capítulo (gasta tokens) y entran al repaso cuando las apruebas.'}</p>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-semibold">Configurar el repaso</h2>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Preguntas por repaso</span>
          <input
            type="number"
            min={1}
            max={100}
            value={config.questionCount}
            onChange={(e) => change({ questionCount: between(e.target.value, 1, 100) })}
            className={`${inputClass} w-24`}
          />
          {chapter.approved > 0 && config.questionCount > chapter.approved && (
            <span className="ml-2 text-xs text-slate-500">Hay {chapter.approved} aprobada(s): saldrán esas.</span>
          )}
        </label>
        <div className="mt-4">
          <TimeAndFeedback name="chapter" timeLimitSeconds={config.timeLimitSeconds} feedbackMode={config.feedbackMode} onChange={change} />
        </div>
        <fieldset className="mt-4 space-y-1 text-sm">
          <legend className="mb-1 font-medium">Qué preguntas</legend>
          {SELECTION_STRATEGY_OPTIONS.map((option) => (
            <label key={option.value} className="flex items-start gap-2">
              <input
                type="radio"
                name="chapter-strategy"
                className="mt-1"
                checked={config.selectionStrategy === option.value}
                onChange={() => change({ selectionStrategy: option.value })}
              />
              <span>
                {option.label} <span className="text-slate-500">({option.hint})</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={config.shuffleOptions} onChange={(e) => change({ shuffleOptions: e.target.checked })} />
          Barajar las alternativas
        </label>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" className={primaryButton} disabled={busy || (!running && chapter.approved === 0)} onClick={() => void start()}>
            {running ? 'Continuar el repaso' : 'Empezar el repaso'}
          </button>
          <button type="button" className={secondaryButton} disabled={busy || (recipe !== undefined && !dirty)} onClick={() => void save()}>
            Guardar configuración
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {running
            ? 'Tienes un repaso a medias. Los cambios que guardes valen para el siguiente.'
            : chapter.approved === 0
              ? 'Para empezar necesitas al menos una pregunta aprobada.'
              : 'Al empezar también se guarda la configuración.'}
        </p>
      </Card>

      {sessions.length > 0 && (
        <Card className="p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Tus repasos</h2>
            <Link to={`${quizzes}?vista=dominio`} className="text-sm text-indigo-600 hover:underline dark:text-indigo-400">
              Qué reforzar en todo el material
            </Link>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {sessions.slice(0, 10).map((s) => (
              <SessionRow key={s.id} session={s} scope="este capítulo" to={`${quizzes}/${s.id}`} busy={busy} onRepeat={() => void repeat(s.id)} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
