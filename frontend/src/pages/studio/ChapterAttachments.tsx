import { type FormEvent, useRef, useState } from 'react'
import { Card } from '../../components/ui'
import {
  type Attachment,
  attachmentDownloadUrl,
  errorMessage,
  MAX_ATTACHMENT_BYTES,
  studioApi,
  uploadAttachment,
} from '../../studio/api'
import { dangerButton, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const iconFor = (a: Attachment) => {
  if (a.kind === 'link') return '🔗'
  const type = a.file?.contentType ?? ''
  if (type === 'application/pdf') return '📕'
  if (type.startsWith('image/')) return '🖼️'
  if (/zip|gzip|x-7z|x-rar|x-tar/.test(type) || /\.(zip|rar|7z|tar|gz)$/i.test(a.file?.filename ?? '')) return '🗜️'
  return '📄'
}

interface Upload {
  name: string
  progress: number
  abort: () => void
}

/**
 * Archivos y enlaces de un capítulo (D10, iteración 2): cualquier tipo de archivo hasta 100 MB
 * (D10-d), subido con barra de progreso, y enlaces externos. Los PDF y las imágenes se pueden
 * abrir en el navegador; el resto se descarga.
 */
export function ChapterAttachments({
  nodeId,
  attachments,
  onChanged,
}: {
  nodeId: string
  attachments: Attachment[]
  onChanged: () => void
}) {
  const [uploads, setUploads] = useState<Upload[]>([])
  const [error, setError] = useState<string | null>(null)
  const [addingLink, setAddingLink] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const upload = async (files: FileList | File[]) => {
    setError(null)
    for (const file of Array.from(files)) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`«${file.name}» supera los 100 MB.`)
        continue
      }
      const { promise, abort } = uploadAttachment(nodeId, file, (progress) =>
        setUploads((prev) => prev.map((u) => (u.abort === abort ? { ...u, progress } : u))),
      )
      setUploads((prev) => [...prev, { name: file.name, progress: 0, abort }])
      try {
        await promise
        onChanged()
      } catch (e) {
        setError(`«${file.name}»: ${errorMessage(e)}`)
      } finally {
        setUploads((prev) => prev.filter((u) => u.abort !== abort))
      }
    }
  }

  const remove = async (id: string) => {
    try {
      await studioApi.deleteAttachment(id)
      setConfirmDelete(null)
      setError(null)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Card className="p-6 sm:p-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Archivos y enlaces
          {attachments.length > 0 && <span className="ml-1 text-sm font-normal text-slate-400">({attachments.length})</span>}
        </h2>
        <span className="flex gap-2">
          <button type="button" className={secondaryButton} onClick={() => fileInput.current?.click()}>
            📎 Subir archivo
          </button>
          {!addingLink && (
            <button type="button" className={secondaryButton} onClick={() => setAddingLink(true)}>
              🔗 Agregar enlace
            </button>
          )}
        </span>
        <input
          ref={fileInput}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void upload(e.target.files)
            e.target.value = ''
          }}
        />
      </div>

      {error && (
        <div className="mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {addingLink && (
        <LinkForm
          onSave={async (url, title) => {
            await studioApi.createLink(nodeId, url, title)
            setAddingLink(false)
            onChanged()
          }}
          onCancel={() => setAddingLink(false)}
        />
      )}

      {uploads.map((u, i) => (
        <div key={i} className="mb-3 flex items-center gap-3 text-sm">
          <span className="min-w-0 flex-1 truncate">{u.name}</span>
          <progress className="h-2 w-40" value={u.progress} max={1} aria-label={`Subiendo ${u.name}`} />
          <span className="w-10 text-right text-xs text-slate-500">{Math.round(u.progress * 100)}%</span>
          <button type="button" className={smallButton} onClick={u.abort}>
            Cancelar
          </button>
        </div>
      ))}

      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          if (e.dataTransfer.files.length) void upload(e.dataTransfer.files)
        }}
        className={`rounded-lg ${dragging ? 'outline-2 outline-dashed outline-indigo-400' : ''}`}
      >
        {attachments.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">
            Arrastra aquí un PDF, un ZIP o cualquier archivo (hasta 100 MB), o agrega un enlace.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {attachments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                <span aria-hidden>{iconFor(a)}</span>
                {renaming === a.id ? (
                  <RenameForm
                    initial={a.title}
                    onSave={async (title) => {
                      await studioApi.updateAttachment(a.id, { title })
                      setRenaming(null)
                      onChanged()
                    }}
                    onCancel={() => setRenaming(null)}
                  />
                ) : (
                  <>
                    <span className="min-w-0 flex-1">
                      {a.kind === 'link' ? (
                        <a href={a.url ?? '#'} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                          {a.title}
                        </a>
                      ) : (
                        <span className="font-medium">{a.title}</span>
                      )}
                      <span className="ml-2 text-xs text-slate-400">
                        {a.kind === 'link' ? a.url : `${a.file?.filename} · ${formatSize(a.file?.sizeBytes ?? 0)}`}
                      </span>
                    </span>
                    <span className="flex items-center gap-1">
                      {a.kind === 'file' && a.inline && (
                        <a className={smallButton} href={attachmentDownloadUrl(a.id, true)} target="_blank" rel="noopener noreferrer">
                          Abrir
                        </a>
                      )}
                      {a.kind === 'file' && (
                        <a className={smallButton} href={attachmentDownloadUrl(a.id)} download>
                          ⬇ Descargar
                        </a>
                      )}
                      <button type="button" className={smallButton} title="Cambiar el título" onClick={() => setRenaming(a.id)}>
                        ✎
                      </button>
                      {confirmDelete === a.id ? (
                        <span className="flex items-center gap-1 text-xs">
                          ¿Quitar?
                          <button type="button" className={dangerButton} onClick={() => void remove(a.id)}>
                            Sí
                          </button>
                          <button type="button" className={smallButton} onClick={() => setConfirmDelete(null)}>
                            No
                          </button>
                        </span>
                      ) : (
                        <button type="button" className={smallButton} title="Quitar" onClick={() => setConfirmDelete(a.id)}>
                          🗑️
                        </button>
                      )}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

function LinkForm({ onSave, onCancel }: { onSave: (url: string, title?: string) => Promise<void>; onCancel: () => void }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await onSave(url.trim(), title.trim() || undefined)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mb-4 space-y-2">
      <div className="flex flex-wrap gap-2">
        <input
          className={`${inputClass} min-w-60 flex-[2]`}
          type="url"
          required
          placeholder="https://…"
          aria-label="Dirección del enlace"
          value={url}
          autoFocus
          onChange={(e) => setUrl(e.target.value)}
        />
        <input
          className={`${inputClass} min-w-40 flex-1`}
          placeholder="Título (opcional)"
          aria-label="Título del enlace"
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <button type="submit" className={primaryButton} disabled={saving}>
          {saving ? 'Guardando…' : 'Agregar'}
        </button>
        <button type="button" className={secondaryButton} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

function RenameForm({ initial, onSave, onCancel }: { initial: string; onSave: (title: string) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(initial)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await onSave(title.trim())
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <input
        className={`${inputClass} min-w-40 flex-1`}
        aria-label="Título del adjunto"
        required
        maxLength={300}
        value={title}
        autoFocus
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      />
      <button type="submit" className={smallButton}>
        Guardar
      </button>
      <button type="button" className={smallButton} onClick={onCancel}>
        Cancelar
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </form>
  )
}
