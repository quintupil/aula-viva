import { useState } from 'react'
import { Card } from '../../components/ui'
import { InlineMarkdown } from '../../components/InlineMarkdown'
import { formatRefs, QUESTION_TYPE_LABELS, type ReviewQuestion, type ReviewQuestionGroup, studioApi } from '../../studio/api'
import { dangerButton, primaryButton, smallButton } from '../../studio/ui'
import { QuestionEditor } from './QuestionEditor'

type Act = (action: () => Promise<unknown>, ok: string) => Promise<void>

const DIFFICULTY = ['', 'Fácil', 'Media', 'Difícil']
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Revisión de las preguntas de prueba que generó Claude Code para un capítulo (fase 6,
 * iteración 1). Se aprueban o descartan todas juntas o una por una; los conceptos nuevos se
 * aprueban con sus preguntas y se borran si se descartan todas las que los usan.
 */
export function QuestionGroupCard({ group, act }: { group: ReviewQuestionGroup; act: Act }) {
  const ids = group.questions.map((q) => q.id)
  const where = group.node ? `${group.node.number ?? ''}. ${group.node.title}` : 'Material'
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
        <div>
          <h2 className="font-semibold">🎯 Preguntas de prueba: {where}</h2>
          <p className="text-xs text-slate-500">
            {group.material ? `${group.material.notebookTitle} › ${group.material.title}` : ''} · {plural(group.questions.length, 'pregunta', 'preguntas')}
            {group.newConcepts.length ? ` · ${plural(group.newConcepts.length, 'concepto nuevo', 'conceptos nuevos')}` : ''}
          </p>
        </div>
        <span className="flex gap-2">
          <button
            type="button"
            className={primaryButton}
            onClick={() => void act(() => studioApi.approveQuestions(ids), `${plural(ids.length, 'pregunta aprobada', 'preguntas aprobadas')}.`)}
          >
            Aprobar todas
          </button>
          <button
            type="button"
            className={dangerButton}
            onClick={() => void act(() => studioApi.discardQuestions(ids), `${plural(ids.length, 'pregunta descartada', 'preguntas descartadas')}.`)}
          >
            Descartar todas
          </button>
        </span>
      </div>

      {group.newConcepts.length > 0 && (
        <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <h3 className="mb-2 text-sm font-medium">Conceptos nuevos (lo que se mide)</h3>
          <ul className="space-y-1 text-sm">
            {group.newConcepts.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>
                {c.description ? `: ${c.description}` : ''}
                {c.sourceRefs.length ? <span className="text-slate-500"> ({formatRefs(c.sourceRefs)})</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol className="divide-y divide-slate-200 dark:divide-slate-800">
        {group.questions.map((q, i) => (
          <QuestionItem key={q.id} question={q} index={i + 1} act={act} />
        ))}
      </ol>
    </Card>
  )
}

function QuestionItem({ question: q, index, act }: { question: ReviewQuestion; index: number; act: Act }) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <li className="px-5 py-4">
        <p className="mb-2 text-xs text-slate-500">
          {index}. {QUESTION_TYPE_LABELS[q.type]} · {q.concepts.join(', ')}
        </p>
        <QuestionEditor
          question={q}
          onCancel={() => setEditing(false)}
          onSave={async (edit) => {
            await studioApi.editQuestion(q.id, edit)
            setEditing(false)
            await act(() => Promise.resolve(), 'Pregunta guardada. Sigue en borrador: apruébala cuando esté lista.')
          }}
        />
      </li>
    )
  }
  return (
    <li className="px-5 py-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <p className="text-xs text-slate-500">
          {index}. {QUESTION_TYPE_LABELS[q.type]} · {DIFFICULTY[q.difficulty] ?? q.difficulty} · {q.concepts.join(', ')}
        </p>
        <span className="flex gap-2">
          <button type="button" className={smallButton} onClick={() => void act(() => studioApi.approveQuestions([q.id]), 'Pregunta aprobada.')}>
            Aprobar
          </button>
          <button type="button" className={smallButton} onClick={() => setEditing(true)}>
            Editar
          </button>
          <button type="button" className={smallButton} onClick={() => void act(() => studioApi.discardQuestions([q.id]), 'Pregunta descartada.')}>
            Descartar
          </button>
        </span>
      </div>
      <p className="mb-3 font-medium">
        <InlineMarkdown text={q.stem} />
      </p>
      <ul className="mb-3 space-y-2">
        {q.options.map((o) => (
          <li
            key={o.id}
            className={`rounded-lg border px-3 py-2 text-sm ${
              o.isCorrect
                ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <span className="font-medium">
              {o.isCorrect ? '✓' : '✗'} <InlineMarkdown text={o.text} />
            </span>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              <InlineMarkdown text={o.feedback} />
            </p>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        <span className="font-medium">Al responder:</span> <InlineMarkdown text={q.explanation} />
      </p>
      {q.sourceRefs.length > 0 && <p className="mt-1 text-xs text-slate-500">Repasar: {formatRefs(q.sourceRefs)}</p>}
    </li>
  )
}
