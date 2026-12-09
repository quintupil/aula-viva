import { isValidElement, useEffect, useRef, useState, type ComponentProps } from 'react'

/** Copia texto al portapapeles; si la Clipboard API no está disponible (contexto no seguro), usa un textarea temporal. */
async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const ok = document.execCommand('copy')
  textarea.remove()
  if (!ok) throw new Error('No se pudo copiar')
}

/** Lenguaje del bloque (```bash → "bash"), leído de la clase `language-*` del <code> hijo. */
function languageOf(children: ComponentProps<'pre'>['children']): string | null {
  if (!isValidElement<{ className?: string }>(children)) return null
  return /language-([\w-]+)/.exec(children.props.className ?? '')?.[1] ?? null
}

type CopyState = 'idle' | 'copied' | 'error'

/**
 * Reemplaza al <pre> de react-markdown: muestra el bloque de código (o prompt) con una barra
 * superior que indica el lenguaje y un botón para copiar su contenido al portapapeles.
 */
export function CodeBlock({ children, node: _node, ...rest }: ComponentProps<'pre'> & { node?: unknown }) {
  const preRef = useRef<HTMLPreElement>(null)
  const [state, setState] = useState<CopyState>('idle')
  const language = languageOf(children)

  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])

  const handleCopy = async () => {
    const text = (preRef.current?.textContent ?? '').replace(/\n$/, '')
    try {
      await copyText(text)
      setState('copied')
    } catch {
      setState('error')
    }
  }

  const label = state === 'copied' ? 'Copiado' : state === 'error' ? 'Error' : 'Copiar'

  return (
    <div className="not-prose group my-5 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-700 bg-slate-800 px-3 py-1.5 text-xs">
        <span className="font-mono text-slate-400">{language ?? 'texto'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={state === 'copied' ? 'Copiado al portapapeles' : 'Copiar al portapapeles'}
          title="Copiar al portapapeles"
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 transition ${
            state === 'copied'
              ? 'text-emerald-400'
              : state === 'error'
                ? 'text-rose-400'
                : 'text-slate-300 hover:bg-slate-700 hover:text-white'
          }`}
        >
          {state === 'copied' ? (
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <rect x="7" y="7" width="10" height="10" rx="2" />
              <path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
            </svg>
          )}
          <span aria-live="polite">{label}</span>
        </button>
      </div>
      <pre ref={preRef} {...rest} className="overflow-x-auto p-4 font-mono text-sm leading-relaxed">
        {children}
      </pre>
    </div>
  )
}
