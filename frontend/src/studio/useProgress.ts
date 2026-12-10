import { useEffect, useState } from 'react'
import { errorMessage, loadProgress, type MaterialProgress } from './api'

/** El avance de cada material empezado, por código. Se vuelve a pedir al montar con `fresh`. */
export function useProgress(fresh: boolean) {
  const [byCode, setByCode] = useState<Map<string, MaterialProgress> | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    loadProgress(fresh)
      .then((list) => active && setByCode(new Map(list.map((p) => [p.code, p]))))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [fresh])
  return { byCode, error }
}
