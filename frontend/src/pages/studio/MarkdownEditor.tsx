import { type ClipboardEvent, type DragEvent, type KeyboardEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '../../components/Markdown'
import {
  type AttachmentScope,
  attachmentDownloadUrl,
  attachmentLimits,
  errorMessage,
  formatBytes,
  studioApi,
  uploadAttachment,
} from '../../studio/api'
import { clearDraft, fingerprint, readDraft, writeDraft } from '../../studio/drafts'
import { dangerButton, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'

type View = 'write' | 'split' | 'preview'

/** Las que el servidor deja ver en la página (`isInlineType`); un SVG solo se puede descargar. */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']
const SPLIT_MIN_WIDTH = 1280
const DRAFT_DELAY_MS = 400
/** Desde este largo, la vista previa espera una pausa: volver a armarla en cada tecla frenaría la escritura. */
const LONG_TEXT = 30_000
const LONG_TEXT_DELAY_MS = 700

type Tool = 'h2' | 'h3' | 'bold' | 'italic' | 'list' | 'steps' | 'quote' | 'code' | 'block' | 'table' | 'link' | 'image'

const TOOLS: { tool: Tool; label: string; title: string; look?: string }[] = [
  { tool: 'h2', label: 'Título', title: 'Título de una parte' },
  { tool: 'h3', label: 'Subtítulo', title: 'Subtítulo' },
  { tool: 'bold', label: 'N', title: 'Negrita (Ctrl+B)', look: 'font-bold' },
  { tool: 'italic', label: 'C', title: 'Cursiva (Ctrl+I)', look: 'italic' },
  { tool: 'list', label: '• Lista', title: 'Lista' },
  { tool: 'steps', label: '1. Pasos', title: 'Lista numerada' },
  { tool: 'quote', label: '❝ Cita', title: 'Cita' },
  { tool: 'code', label: '‹› Código', title: 'Código dentro de una frase' },
  { tool: 'block', label: '▤ Bloque', title: 'Bloque de código' },
  { tool: 'table', label: '▦ Tabla', title: 'Tabla' },
  { tool: 'link', label: '🔗 Enlace', title: 'Enlace' },
  { tool: 'image', label: '🖼️ Imagen', title: 'Insertar una imagen donde está el cursor', look: 'font-medium text-indigo-700 dark:text-indigo-300' },
]

const imagesOf = (files: FileList) => Array.from(files).filter((f) => f.type.startsWith('image/'))

/** `captura-2026-12-19-153012.png`: el navegador llama «image.png» a todo lo que se pega. */
const pastedName = (file: File) => {
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
  return `captura-${stamp}.${file.type.split('/')[1]}`
}

/** Texto alternativo a partir del nombre del archivo, sin lo que rompería `![...]`. */
const altOf = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[[\]\\]/g, '')

/** Imágenes del texto, en orden y con su lugar: `![alt](dirección)`. */
const imagesIn = (markdown: string) =>
  Array.from(markdown.matchAll(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g), (m) => ({ start: m.index, end: m.index + m[0].length, alt: m[1], src: m[2] }))

/**
 * Borra del servidor lo que se subió en esta edición y ningún texto guardado usa (una imagen
 * pegada por error). Si falla, el archivo solo queda en «Archivos y enlaces».
 */
async function deleteUnused(scope: AttachmentScope, uploads: string[]) {
  if (uploads.length === 0) return
  try {
    const unused = (await studioApi.attachments(scope)).filter((a) => uploads.includes(a.id) && !a.embedded)
    await Promise.all(unused.map((a) => studioApi.deleteAttachment(a.id)))
  } catch {
    // Se puede quitar a mano.
  }
}

/**
 * Editor de Markdown de los capítulos, las notas y los laboratorios (D14). Botones de formato,
 * vista previa al lado, imágenes pegadas, arrastradas o elegidas (se suben como adjuntos de
 * `scope` y quedan donde está el cursor) y borrador automático en el navegador. Si guardar
 * falla, muestra el error sin perder lo escrito.
 */
export function MarkdownEditor<T>({
  initial,
  start,
  courseId,
  scope,
  draftKey,
  ariaLabel,
  hint,
  maxLength,
  onSave,
  onSaved,
  onCancel,
}: {
  initial: string
  /** Con qué texto empezar si no hay borrador (aún sin guardar); por omisión, `initial`. */
  start?: string
  courseId: string
  /** Dónde se guardan las imágenes: el capítulo o el material. */
  scope: AttachmentScope
  /** Identifica el borrador: uno por texto que se edita. */
  draftKey: string
  ariaLabel: string
  hint: string
  maxLength?: number
  /** Guarda en el servidor; si falla, lo escrito sigue en el editor. */
  onSave: (contentMd: string) => Promise<T>
  /** Ya guardado y sin borrador: cerrar el editor y refrescar la página. */
  onSaved: (result: T) => void | Promise<void>
  onCancel: () => void
}) {
  // El texto guardado al abrir: aunque la página se recargue por debajo, se compara con este.
  const [base] = useState(initial)
  const [recovered, setRecovered] = useState(() => {
    const draft = readDraft(draftKey)
    return draft && draft.markdown !== initial ? draft : null
  })
  const [markdown, setMarkdown] = useState(recovered?.markdown ?? start ?? initial)
  const [view, setView] = useState<View>(() => (window.innerWidth >= SPLIT_MIN_WIDTH ? 'split' : 'write'))
  const [fullscreen, setFullscreen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draftState, setDraftState] = useState<'none' | 'saved' | 'failed'>('none')
  const [uploading, setUploading] = useState(0)
  const [dragging, setDragging] = useState(false)

  const textarea = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadCount = useRef(0)
  const aborts = useRef(new Set<() => void>())
  // Adjuntos subidos en esta edición (también antes de recargar, si venían en el borrador).
  const uploads = useRef<string[]>(recovered?.uploads ?? [])
  // Lo último escrito, para guardar el borrador al salir; null cuando ya se guardó o descartó.
  const latest = useRef<string | null>(markdown)

  const dirty = markdown !== base

  // Al abrir: en un texto nuevo, el cursor va al título (después de «# »); si no, al final.
  useEffect(() => {
    const el = textarea.current
    if (!el) return
    const caret = /^# *\n/.test(el.value) ? el.value.indexOf('\n') : el.value.length
    el.focus()
    el.setSelectionRange(caret, caret)
  }, [])

  useEffect(() => {
    if (latest.current === null) return
    latest.current = markdown
    const timer = setTimeout(() => {
      if (latest.current === null) return
      if (markdown === base) {
        clearDraft(draftKey)
        setDraftState('none')
      } else {
        setDraftState(writeDraft(draftKey, markdown, fingerprint(base), uploads.current) ? 'saved' : 'failed')
      }
    }, DRAFT_DELAY_MS)
    return () => clearTimeout(timer)
  }, [markdown, base, draftKey])

  // Al recargar, cerrar o cambiar de página antes de que venza el temporizador.
  useEffect(() => {
    const flush = () => {
      if (latest.current !== null && latest.current !== base) writeDraft(draftKey, latest.current, fingerprint(base), uploads.current)
    }
    const pending = aborts.current
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
      for (const abort of pending) abort()
    }
  }, [base, draftKey])

  useEffect(() => {
    if (!fullscreen) return
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [fullscreen])

  // La vista previa va un paso atrás del teclado, para no frenar la escritura.
  const [settled, setSettled] = useState(markdown)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(markdown), markdown.length > LONG_TEXT ? LONG_TEXT_DELAY_MS : 0)
    return () => clearTimeout(timer)
  }, [markdown])
  const deferred = useDeferredValue(settled)
  const images = useMemo(() => imagesIn(markdown), [markdown])
  const showPreview = view !== 'write'
  const rendered = useMemo(() => (showPreview ? <Markdown markdown={deferred} courseId={courseId} /> : null), [showPreview, deferred, courseId])

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await onSave(markdown)
      // Antes de refrescar: la página vuelve a abrir el editor si encuentra un borrador.
      latest.current = null
      clearDraft(draftKey)
      await deleteUnused(scope, uploads.current)
      await onSaved(result)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  const cancel = () => {
    latest.current = null
    clearDraft(draftKey)
    void deleteUnused(scope, uploads.current)
    onCancel()
  }

  const discardRecovered = () => {
    clearDraft(draftKey)
    setMarkdown(start ?? base)
    setRecovered(null)
  }

  // ── Edición del texto ──

  /** Reemplaza un tramo y deja seleccionado lo indicado. `insertText` conserva Ctrl+Z. */
  const replaceRange = (start: number, end: number, text: string, select: [number, number]) => {
    const el = textarea.current
    if (!el) return
    el.focus()
    el.setSelectionRange(start, end)
    if (!document.execCommand('insertText', false, text)) el.setRangeText(text, start, end, 'end')
    el.setSelectionRange(select[0], select[1])
    setMarkdown(el.value)
  }

  /** Rodea la selección (`**texto**`); sin selección, deja marcado el texto de ejemplo. */
  const wrap = (before: string, after: string, sample: string) => {
    const el = textarea.current
    if (!el) return
    const { selectionStart: start, selectionEnd: end } = el
    const inner = el.value.slice(start, end) || sample
    replaceRange(start, end, before + inner + after, [start + before.length, start + before.length + inner.length])
  }

  /** Pone un prefijo en cada línea de la selección (títulos, listas, citas). */
  const prefixLines = (prefix: (index: number) => string) => {
    const el = textarea.current
    if (!el) return
    const { value, selectionStart, selectionEnd } = el
    const start = value.slice(0, selectionStart).lastIndexOf('\n') + 1
    const next = value.indexOf('\n', selectionEnd)
    const end = next < 0 ? value.length : next
    const text = value
      .slice(start, end)
      .split('\n')
      .map((line, i) => prefix(i) + line.replace(/^(#{1,6} |- |\d+\. |> )/, ''))
      .join('\n')
    replaceRange(start, end, text, [start + text.length, start + text.length])
  }

  /** Inserta un bloque como párrafo aparte: con una línea vacía antes y después. */
  const insertBlock = (text: string) => {
    const el = textarea.current
    if (!el) return
    const { selectionStart: start, selectionEnd: end, value } = el
    const before = value.slice(0, start)
    const after = value.slice(end)
    const lead = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
    const tail = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
    // El cursor queda en el párrafo siguiente, para seguir escribiendo.
    const caret = start + lead.length + text.length + 2
    replaceRange(start, end, lead + text + tail, [caret, caret])
  }

  const codeBlock = () => {
    const el = textarea.current
    if (el) insertBlock(`\`\`\`bash\n${el.value.slice(el.selectionStart, el.selectionEnd)}\n\`\`\``)
  }

  // ── Imágenes ──

  /** Cambia la marca de una subida por la imagen (o la quita), sin mover el cursor. */
  const settle = (mark: string, replacement: string) => {
    const el = textarea.current
    const at = el ? el.value.indexOf(mark) : -1
    if (!el || at < 0) return
    el.setRangeText(replacement, at, at + mark.length, 'preserve')
    setMarkdown(el.value)
  }

  const insertImages = async (files: File[], pasted = false) => {
    setError(null)
    const maxBytes = await attachmentLimits()
      .then((l) => l.maxBytes)
      .catch(() => null)
    await Promise.all(
      files.map(async (original) => {
        if (!IMAGE_TYPES.includes(original.type)) {
          setError(`«${original.name}» no se puede mostrar en el texto: usa PNG, JPG, GIF, WebP o AVIF.`)
          return
        }
        if (maxBytes !== null && original.size > maxBytes) {
          setError(`«${original.name}» pesa ${formatBytes(original.size)} y el máximo es ${formatBytes(maxBytes)}.`)
          return
        }
        const file = pasted ? new File([original], pastedName(original), { type: original.type }) : original
        const mark = `![Subiendo imagen ${++uploadCount.current}…]()`
        insertBlock(mark)
        const { promise, abort } = uploadAttachment(scope, file, () => undefined)
        aborts.current.add(abort)
        setUploading((n) => n + 1)
        try {
          const saved = await promise
          uploads.current.push(saved.id)
          settle(mark, `![${altOf(file.name)}](${attachmentDownloadUrl(saved.id, true)})`)
        } catch (e) {
          settle(mark, '')
          setError(`«${file.name}»: ${errorMessage(e)}`)
        } finally {
          aborts.current.delete(abort)
          setUploading((n) => n - 1)
        }
      }),
    )
  }

  /** Quita una imagen del texto, con la línea vacía que la separaba. Ctrl+Z la devuelve. */
  const removeImage = ({ start, end }: { start: number; end: number }) => {
    const alone = markdown.slice(0, start).endsWith('\n\n') && markdown.startsWith('\n\n', end)
    replaceRange(start, alone ? end + 2 : end, '', [start, start])
  }

  const onPaste = (e: ClipboardEvent) => {
    const images = imagesOf(e.clipboardData.files)
    // Word y Excel copian el texto y además una imagen de él: ahí se quiere el texto.
    if (!images.length || e.clipboardData.getData('text/plain').trim()) return
    e.preventDefault()
    void insertImages(images, true)
  }

  const onDrop = (e: DragEvent) => {
    setDragging(false)
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    const images = imagesOf(e.dataTransfer.files)
    if (images.length) void insertImages(images)
    else setError('Aquí solo se pueden soltar imágenes. Los demás archivos van en «Archivos y enlaces».')
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
    const key = e.key.toLowerCase()
    if (key === 'b') runTool('bold')
    else if (key === 'i') runTool('italic')
    else return
    e.preventDefault()
  }

  /** La vista previa acompaña al texto, en proporción. */
  const syncScroll = () => {
    const el = textarea.current
    const pane = preview.current
    if (!el || !pane || view !== 'split') return
    const range = el.scrollHeight - el.clientHeight
    pane.scrollTop = range > 0 ? (el.scrollTop / range) * (pane.scrollHeight - pane.clientHeight) : 0
  }

  const runTool = (tool: Tool) => {
    switch (tool) {
      case 'h2':
        return prefixLines(() => '## ')
      case 'h3':
        return prefixLines(() => '### ')
      case 'bold':
        return wrap('**', '**', 'texto')
      case 'italic':
        return wrap('*', '*', 'texto')
      case 'list':
        return prefixLines(() => '- ')
      case 'steps':
        return prefixLines((i) => `${i + 1}. `)
      case 'quote':
        return prefixLines(() => '> ')
      case 'code':
        return wrap('`', '`', 'codigo')
      case 'block':
        return codeBlock()
      case 'table':
        return insertBlock('| Columna | Columna |\n|---|---|\n|  |  |')
      case 'link':
        return wrap('[', '](https://)', 'texto')
      case 'image':
        return fileInput.current?.click()
    }
  }
  const toggleLook = (active: boolean) => `${smallButton} ${active ? 'bg-slate-200 font-medium dark:bg-slate-700' : ''}`

  return (
    <div
      className={fullscreen ? 'fixed inset-0 z-50 flex flex-col gap-3 bg-white p-4 dark:bg-slate-950' : 'space-y-3'}
      role={fullscreen ? 'dialog' : undefined}
      aria-label={fullscreen ? ariaLabel : undefined}
    >
      {recovered && (
        <Notice kind="info">
          Se recuperó lo que habías escrito sin guardar
          {recovered.savedAt && ` (${new Date(recovered.savedAt).toLocaleString('es')})`}.
          {recovered.base !== fingerprint(base) && ' Ojo: el texto guardado cambió después; si guardas, lo reemplazas con este.'}{' '}
          <button type="button" className="underline" onClick={discardRecovered}>
            Volver al texto guardado
          </button>
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
        <div role="toolbar" aria-label="Formato" className="flex flex-wrap items-center gap-0.5">
          {TOOLS.map((t) => (
            <button
              key={t.tool}
              type="button"
              title={t.title}
              aria-label={t.title}
              disabled={view === 'preview'}
              // Sin esto, el botón le quitaría el foco (y la selección) al texto.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runTool(t.tool)}
              className={`${smallButton} ${t.look ?? ''}`}
            >
              {t.label}
            </button>
          ))}
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={IMAGE_TYPES.join(',')}
            aria-label="Elegir imágenes"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              if (files.length) void insertImages(files)
            }}
          />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-0.5">
          {(
            [
              ['write', 'Escribir'],
              ['split', 'Dividido'],
              ['preview', 'Vista previa'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} className={toggleLook(view === key)} onClick={() => setView(key)}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={fullscreen} className={toggleLook(fullscreen)} onClick={() => setFullscreen(!fullscreen)}>
            {fullscreen ? '⤡ Salir' : '⛶ Pantalla completa'}
          </button>
        </div>
      </div>

      <div
        className={`grid grid-rows-[minmax(0,1fr)] gap-3 ${view === 'split' ? 'grid-cols-2' : 'grid-cols-1'} ${
          fullscreen ? 'min-h-0 flex-1' : 'h-[65vh] min-h-[20rem]'
        }`}
      >
        {/* En la vista previa se oculta sin desmontarlo: una subida en curso lo necesita para poner la imagen. */}
        <textarea
          ref={textarea}
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
          onPaste={onPaste}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onKeyDown={onKeyDown}
          onScroll={syncScroll}
          spellCheck
          maxLength={maxLength}
          aria-label={ariaLabel}
          readOnly={busy}
          hidden={view === 'preview'}
          className={`${inputClass} h-full min-h-0 resize-none font-mono leading-relaxed ${dragging ? 'outline-2 outline-dashed outline-indigo-400' : ''}`}
        />
        {showPreview && (
          <div
            ref={preview}
            role="region"
            aria-label="Vista previa"
            className="h-full min-h-0 min-w-0 overflow-y-auto rounded-lg border border-slate-200 p-4 dark:border-slate-800"
          >
            {rendered}
          </div>
        )}
      </div>

      {images.length > 0 && (
        <ul aria-label="Imágenes del texto" className="flex shrink-0 gap-2 overflow-x-auto pb-1">
          {images.map((image, i) => (
            <li key={`${i}-${image.src}`} className="w-28 shrink-0 rounded-lg border border-slate-200 p-1 text-center dark:border-slate-700">
              <img src={image.src} alt={image.alt} title={image.alt} loading="lazy" className="h-16 w-full rounded bg-white object-contain" />
              <button
                type="button"
                title="Quitar esta imagen del texto"
                aria-label={`Quitar la imagen ${i + 1}${image.alt ? `: ${image.alt}` : ''}`}
                disabled={busy}
                className={`${smallButton} text-rose-700 dark:text-rose-300`}
                onClick={() => removeImage(image)}
              >
                ✕ Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">{hint} Pega una captura con Ctrl+V o arrastra una imagen: queda donde está el cursor. Si te equivocas, quítala con «✕ Quitar» o Ctrl+Z.</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || uploading > 0} className={primaryButton} onClick={() => void submit()}>
          {busy ? 'Guardando…' : uploading > 0 ? 'Subiendo imagen…' : 'Guardar'}
        </button>
        {confirmCancel ? (
          <span className="flex items-center gap-2 text-sm">
            ¿Descartar lo que escribiste?
            <button type="button" className={dangerButton} onClick={cancel}>
              Sí, descartar
            </button>
            <button type="button" className={secondaryButton} onClick={() => setConfirmCancel(false)}>
              No
            </button>
          </span>
        ) : (
          <button type="button" disabled={busy} className={secondaryButton} onClick={() => (dirty ? setConfirmCancel(true) : cancel())}>
            Cancelar
          </button>
        )}
        {dirty && draftState !== 'none' && (
          <span role="status" className={`text-xs ${draftState === 'failed' ? 'text-amber-600' : 'text-slate-400'}`}>
            {draftState === 'saved'
              ? 'Borrador guardado en este navegador'
              : 'El navegador no pudo guardar el borrador: guarda el texto antes de salir'}
          </span>
        )}
      </div>
    </div>
  )
}
