import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { reloadCatalog } from '../../content'
import { errorMessage, studioApi } from '../../studio/api'
import { inputClass, smallButton } from '../../studio/ui'

/** Palabras que no aportan al código (`UD-NNN-<nombre>`). */
const STOP_WORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'o', 'en', 'para', 'con', 'a', 'un', 'una', 'the', 'and', 'of', 'for', 'to', 'in', 'with', 'espanol', 'english'])

/** Sugiere un nombre corto en forma de slug, de hasta 4 palabras: `Claude Code: Guía completa…` → `claude-code-guia-completa`. */
const suggestShortName = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .slice(0, 4)
    .join('-')

/**
 * «Empezar» un material planificado: pide el nombre corto (forma el código `UD-NNN-<nombre>`),
 * le asigna su código y abre su estructura. Es el mismo material; la fila del roadmap queda enlazada.
 */
export function StartMaterial({
  materialId,
  templateKey,
  defaultShortName,
}: {
  materialId: string
  templateKey: string
  defaultShortName: string
}) {
  const navigate = useNavigate()
  const [shortName, setShortName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (shortName === null) {
    return (
      <button type="button" className={`${smallButton} whitespace-nowrap text-indigo-700 dark:text-indigo-300`} title="Darle su código y empezar a cargar su estructura" onClick={() => setShortName(suggestShortName(defaultShortName))}>
        ▶ Empezar
      </button>
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const started = await studioApi.startMaterial(materialId, shortName.trim() || undefined)
      await reloadCatalog()
      navigate(`/cursos/${templateKey}/${started.code}/estructura`)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-1 text-xs">
      <input
        autoFocus
        value={shortName}
        onChange={(e) => setShortName(e.target.value)}
        maxLength={60}
        placeholder="Nombre corto"
        aria-label="Nombre corto (forma el código)"
        className={`${inputClass} w-36 py-1 text-xs`}
      />
      <button type="submit" disabled={busy} className="rounded-md bg-indigo-600 px-2 py-1 text-white hover:bg-indigo-700 disabled:opacity-60">
        Empezar
      </button>
      <button type="button" className={smallButton} onClick={() => setShortName(null)} aria-label="Cancelar">
        ✕
      </button>
      {error && <span className="basis-full text-rose-600">{error}</span>}
    </form>
  )
}
