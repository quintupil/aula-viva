/**
 * Borradores del editor en el navegador (D14): lo escrito y aún sin guardar sobrevive a una
 * recarga o a cerrar la pestaña. Solo se borran al guardar o al descartar los cambios.
 */
export interface Draft {
  markdown: string
  /** Huella del texto guardado sobre el que se empezó a escribir. */
  base: string
  savedAt: string
  /** Adjuntos subidos desde el editor y aún sin guardar en un texto: si sobran, se borran. */
  uploads: string[]
}

const storageKey = (key: string) => `aula:borrador:${key}`

/** Huella corta (FNV-1a) para saber si el texto guardado cambió después del borrador. */
export const fingerprint = (text: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return `${text.length}-${(hash >>> 0).toString(16)}`
}

export function readDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(storageKey(key))
    const draft = raw ? (JSON.parse(raw) as Partial<Draft>) : null
    if (typeof draft?.markdown !== 'string') return null
    return { markdown: draft.markdown, base: draft.base ?? '', savedAt: draft.savedAt ?? '', uploads: draft.uploads ?? [] }
  } catch {
    return null
  }
}

/** False si el navegador no lo pudo guardar (sin espacio o almacenamiento bloqueado). */
export function writeDraft(key: string, markdown: string, base: string, uploads: string[]): boolean {
  try {
    const draft: Draft = { markdown, base, savedAt: new Date().toISOString(), uploads }
    localStorage.setItem(storageKey(key), JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(storageKey(key))
  } catch {
    // Almacenamiento bloqueado: no había borrador que borrar.
  }
}
