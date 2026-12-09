import { useEffect, useId, useRef, useState } from 'react'

export interface FilterOption {
  value: string
  label: string
  count: number
}

/**
 * Filtro de selección múltiple: un botón que despliega casillas. Sin nada marcado no filtra.
 * Se cierra al hacer clic fuera o con Escape.
 */
export function MultiFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string
  options: FilterOption[]
  selected: string[]
  onChange: (values: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (value: string) =>
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value])

  const active = selected.length > 0
  // Con una sola opción marcada se muestra su nombre; con varias, la cantidad.
  const summary =
    selected.length === 1 ? options.find((o) => o.value === selected[0])?.label : active ? `${selected.length}` : null

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition ${
          active
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
            : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
        }`}
      >
        <span className="font-medium">{label}</span>
        {summary && (
          <span
            className={`max-w-40 truncate rounded-full px-1.5 text-xs ${
              selected.length === 1 ? '' : 'bg-indigo-600 text-white'
            }`}
          >
            {selected.length === 1 ? `: ${summary}` : summary}
          </span>
        )}
        <span aria-hidden className={`text-xs transition-transform ${open ? 'rotate-180' : ''}`}>
          ▾
        </span>
      </button>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label={`Filtrar por ${label.toLowerCase()}`}
          className="absolute left-0 z-30 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <ul className="max-h-64 space-y-0.5 overflow-y-auto">
            {options.map((option) => (
              <li key={option.value}>
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
                  <input
                    type="checkbox"
                    checked={selected.includes(option.value)}
                    onChange={() => toggle(option.value)}
                    className="size-4 accent-indigo-600"
                  />
                  <span className={`flex-1 truncate ${option.value === '' ? 'text-slate-400 italic' : ''}`}>
                    {option.label}
                  </span>
                  <span className="text-xs text-slate-400">{option.count}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onChange(options.map((o) => o.value))}
              className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Marcar todos
            </button>
            <button
              type="button"
              disabled={!active}
              onClick={() => onChange([])}
              className="rounded-md px-2 py-1 text-xs text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 dark:text-indigo-400 dark:hover:bg-indigo-950"
            >
              Limpiar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
