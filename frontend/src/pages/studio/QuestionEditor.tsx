import { useState } from 'react'
import { errorMessage, type QuestionEdit, type ReviewQuestion, type SourceRef } from '../../studio/api'
import { inputClass, primaryButton, secondaryButton, smallButton } from '../../studio/ui'

const MAX_REFS = 5

/**
 * Edita una pregunta del banco: enunciado, dificultad, explicación, páginas y, de cada
 * alternativa, su texto, su feedback y si es correcta. No se agregan ni se quitan
 * alternativas (las pruebas ya hechas guardan sus ids), y el tipo y los conceptos no cambian.
 * El servidor valida con las mismas reglas que una entrega del agente y devuelve los errores.
 */
export function QuestionEditor({
  question,
  onSave,
  onCancel,
}: {
  question: ReviewQuestion
  onSave: (edit: QuestionEdit) => Promise<unknown>
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<QuestionEdit>({
    stem: question.stem,
    difficulty: question.difficulty,
    explanation: question.explanation,
    sourceRefs: question.sourceRefs.length ? question.sourceRefs : [{ pages: '' }],
    options: question.options,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const single = question.type !== 'multiple_choice'

  const setOption = (id: string, change: Partial<ReviewQuestion['options'][number]>) =>
    setDraft({ ...draft, options: draft.options.map((o) => (o.id === id ? { ...o, ...change } : o)) })
  const markCorrect = (id: string, checked: boolean) =>
    setDraft({
      ...draft,
      options: draft.options.map((o) => (single ? { ...o, isCorrect: o.id === id } : o.id === id ? { ...o, isCorrect: checked } : o)),
    })
  const setRef = (n: number, change: Partial<SourceRef>) =>
    setDraft({ ...draft, sourceRefs: draft.sourceRefs.map((r, i) => (i === n ? { ...r, ...change } : r)) })

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave({ ...draft, sourceRefs: draft.sourceRefs.filter((r) => r.pages?.trim() || r.section?.trim()) })
    } catch (e: unknown) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const textarea = `${inputClass} min-h-[4rem]`
  return (
    <div className="space-y-4 rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 text-sm dark:border-indigo-900 dark:bg-indigo-950/20">
      <label className="block">
        <span className="mb-1 block font-medium">Enunciado</span>
        <textarea className={textarea} value={draft.stem} onChange={(e) => setDraft({ ...draft, stem: e.target.value })} />
        <span className="mt-1 block text-xs text-slate-500">Admite *cursiva*, **negrita** y `código`.</span>
      </label>

      <fieldset>
        <legend className="mb-1 font-medium">Alternativas {single ? '(marca la correcta)' : '(marca las correctas)'}</legend>
        <ul className="space-y-3">
          {draft.options.map((o, n) => (
            <li key={o.id} className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <label className="mb-2 flex items-center gap-2 text-xs font-medium">
                <input
                  type={single ? 'radio' : 'checkbox'}
                  name={`correct-${question.id}`}
                  checked={o.isCorrect}
                  onChange={(e) => markCorrect(o.id, e.target.checked)}
                />
                Alternativa {n + 1} {o.isCorrect ? '· correcta' : ''}
              </label>
              <input className={inputClass} value={o.text} onChange={(e) => setOption(o.id, { text: e.target.value })} aria-label={`Texto de la alternativa ${n + 1}`} />
              <textarea
                className={`${textarea} mt-2`}
                value={o.feedback}
                placeholder="Por qué es correcta o incorrecta"
                onChange={(e) => setOption(o.id, { feedback: e.target.value })}
                aria-label={`Feedback de la alternativa ${n + 1}`}
              />
            </li>
          ))}
        </ul>
      </fieldset>

      <label className="block">
        <span className="mb-1 block font-medium">Explicación (se muestra al responder)</span>
        <textarea className={textarea} value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} />
      </label>

      <div className="flex flex-wrap gap-6">
        <label>
          <span className="mb-1 block font-medium">Dificultad</span>
          <select className={inputClass} value={draft.difficulty} onChange={(e) => setDraft({ ...draft, difficulty: Number(e.target.value) })}>
            <option value={1}>Fácil</option>
            <option value={2}>Media</option>
            <option value={3}>Difícil</option>
          </select>
        </label>
        <fieldset className="min-w-64 flex-1">
          <legend className="mb-1 font-medium">Dónde repasar</legend>
          <ul className="space-y-2">
            {draft.sourceRefs.map((r, n) => (
              <li key={n} className="flex gap-2">
                <input className={`${inputClass} w-28`} placeholder="Páginas" value={r.pages ?? ''} onChange={(e) => setRef(n, { pages: e.target.value })} />
                <input className={inputClass} placeholder="Sección" value={r.section ?? ''} onChange={(e) => setRef(n, { section: e.target.value })} />
                {draft.sourceRefs.length > 1 && (
                  <button type="button" className={smallButton} onClick={() => setDraft({ ...draft, sourceRefs: draft.sourceRefs.filter((_, i) => i !== n) })}>
                    Quitar
                  </button>
                )}
              </li>
            ))}
          </ul>
          {draft.sourceRefs.length < MAX_REFS && (
            <button
              type="button"
              className="mt-1 text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              onClick={() => setDraft({ ...draft, sourceRefs: [...draft.sourceRefs, { pages: '' }] })}
            >
              + Otra referencia
            </button>
          )}
        </fieldset>
      </div>

      <p className="text-xs text-slate-500">
        El tipo, los conceptos y la cantidad de alternativas no cambian. Las pruebas que ya hiciste mostrarán el texto nuevo.
      </p>
      {error && <p className="rounded-md border border-rose-300 bg-rose-50 p-2 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={primaryButton} disabled={busy} onClick={() => void save()}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className={secondaryButton} disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
