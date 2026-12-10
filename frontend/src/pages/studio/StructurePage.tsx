import { type FormEvent, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Breadcrumbs, Card, EmptyState, NotFound } from '../../components/ui'
import { coursePath, findCourseIn, findPlatform, platformPath, reloadCatalog, useCatalogVersion } from '../../content'
import { errorMessage, type ChapterRow, type OutlineImportResult, type OutlineView, type SectionRow, studioApi } from '../../studio/api'
import {
  Field,
  inputClass,
  JobBadge,
  Notice,
  primaryButton,
  secondaryButton,
  smallButton,
  SourceBadge,
} from '../../studio/ui'

type Flash = { kind: 'ok' | 'error'; message: string } | null
const ACCEPT = '.txt,.md,.vtt,.srt'

/** Número del capítulo al inicio del nombre del archivo: `09-docker.vtt`, `9. Docker.srt`. */
const numberOfFile = (name: string) => {
  const match = /^(\d+)/.exec(name)
  return match ? Number(match[1]) : null
}

/**
 * Estructura y transcripciones de un curso (`/cursos/:plataforma/:id/estructura`): pegar el
 * temario, agregar o editar secciones y capítulos, y cargar la transcripción de cada capítulo.
 * Lo cargado queda **pendiente**, con su trabajo en la cola.
 */
export function StructurePage() {
  const { plataformaId, cursoId } = useParams()
  useCatalogVersion()
  const platform = findPlatform(plataformaId)
  const course = findCourseIn(plataformaId, cursoId)
  const [outline, setOutline] = useState<OutlineView | null>(null)
  const [flash, setFlash] = useState<Flash>(null)
  const notebookId = course?.notebookId
  // Cambia después de cada acción para volver a pedir la estructura.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!notebookId) return
    let active = true
    studioApi
      .outline(notebookId)
      .then((view) => active && setOutline(view))
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [notebookId, version])

  /** Ejecuta una acción, muestra el resultado y recarga la estructura (y el catálogo si cambió el árbol). */
  const run: Run = async (action, ok, structural = false) => {
    try {
      await action()
      setFlash({ kind: 'ok', message: ok })
      setVersion((v) => v + 1)
      if (structural) await reloadCatalog()
      return true
    } catch (error) {
      setFlash({ kind: 'error', message: errorMessage(error) })
      return false
    }
  }

  if (!platform || !course) return <NotFound what="Cuaderno" />

  const chapters = outline ? [...outline.sections.flatMap((s) => s.chapters), ...outline.looseChapters] : []
  const pending = chapters.filter((c) => c.source?.status === 'pending').length
  const withoutTranscript = chapters.filter((c) => !c.source && !c.hasSummary).length

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          { label: platform.name, to: platformPath(platform.slug) },
          { label: course.title, to: coursePath(course) },
          { label: 'Estructura y transcripciones' },
        ]}
      />
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Estructura y transcripciones</h1>
          <p className="mt-1 text-sm text-slate-500">
            {course.title} · {chapters.length} capítulo(s) · {pending} pendiente(s) de procesar · {withoutTranscript} sin transcripción
          </p>
        </div>
        <span className="flex gap-2">
          <Link to={`${coursePath(course)}/editar`} className={secondaryButton}>
            Editar cuaderno
          </Link>
          <Link to={`/cola?curso=${course.notebookId}`} className={secondaryButton}>
            Ver cola
          </Link>
        </span>
      </header>

      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      {!outline ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="space-y-6">
          <TemarioImport notebookId={course.notebookId} onDone={run} empty={chapters.length === 0} />
          <BulkUpload chapters={chapters} onDone={run} />
          <AddNodes outline={outline} onDone={run} />
          {outline.sections.length === 0 && outline.looseChapters.length === 0 ? (
            <EmptyState>El cuaderno no tiene secciones ni capítulos. Pega el temario o agrégalos a mano.</EmptyState>
          ) : (
            <>
              {outline.sections.map((section) => (
                <SectionCard key={section.id} section={section} sections={outline.sections} onDone={run} />
              ))}
              {outline.looseChapters.length > 0 && (
                <SectionCard
                  section={{ id: '', number: null, title: 'Capítulos sin sección', slug: null, chapters: outline.looseChapters }}
                  sections={outline.sections}
                  onDone={run}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

type Run = (action: () => Promise<unknown>, ok: string, structural?: boolean) => Promise<boolean>

function TemarioImport({ notebookId, onDone, empty }: { notebookId: string; onDone: Run; empty: boolean }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<OutlineImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const showPreview = async () => {
    setError(null)
    try {
      setPreview(await studioApi.importOutline(notebookId, text, true))
    } catch (e) {
      setPreview(null)
      setError(errorMessage(e))
    }
  }
  const apply = async () => {
    const ok = await onDone(() => studioApi.importOutline(notebookId, text, false), 'Temario importado.', true)
    if (ok) {
      setText('')
      setPreview(null)
      setError(null)
    }
  }

  return (
    <details open={empty || undefined} className="group">
      <summary className="cursor-pointer text-lg font-semibold">📋 Pegar el temario de Udemy</summary>
      <Card className="mt-3 space-y-3 p-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          En la página del curso, abre «Contenido del curso», expande todas las secciones, selecciona el texto y pégalo aquí. Se
          reconocen las líneas «Sección N: …» y «N. Título»; las duraciones y botones se ignoran. Lo que ya existe (mismo número)
          no se duplica.
        </p>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setPreview(null)
          }}
          rows={8}
          className={`${inputClass} font-mono`}
          placeholder={'Sección 1: Introducción\n1. Bienvenida\n2. Cómo aprovechar el curso\nSección 2: Fundamentos\n3. ...'}
        />
        <span className="flex gap-2">
          <button type="button" disabled={!text.trim()} className={secondaryButton} onClick={() => void showPreview()}>
            Vista previa
          </button>
          <button type="button" disabled={!preview} className={primaryButton} onClick={() => void apply()}>
            Importar
          </button>
        </span>
        {error && <Notice kind="error">{error}</Notice>}
        {preview && (
          <div className="space-y-2 text-sm">
            <Notice kind="info">
              Se crearán {preview.sections.created} sección(es) y {preview.chapters.created} capítulo(s). Ya existen{' '}
              {preview.sections.existing} sección(es) y {preview.chapters.existing} capítulo(s).
            </Notice>
            {preview.warnings.map((w) => (
              <Notice key={w} kind="error">
                {w}
              </Notice>
            ))}
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              {preview.parsed.map((s) => (
                <li key={`${s.number}-${s.title}`}>
                  <b>{s.number > 0 ? `Sección ${s.number}: ` : ''}{s.title}</b>
                  <ul className="ml-4 text-slate-600 dark:text-slate-400">
                    {s.chapters.map((c) => (
                      <li key={c.number}>
                        {c.number}. {c.title}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </details>
  )
}

/** Varios archivos de una vez: cada uno va al capítulo con el número del inicio de su nombre. */
function BulkUpload({ chapters, onDone }: { chapters: ChapterRow[]; onDone: Run }) {
  const [report, setReport] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  if (chapters.length === 0) return null

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const lines: string[] = []
    let uploaded = 0
    for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))) {
      const number = numberOfFile(file.name)
      const chapter = chapters.find((c) => c.number === number)
      if (!chapter) {
        lines.push(`⚠ ${file.name}: ${number === null ? 'el nombre no empieza con el número del capítulo' : `no hay capítulo ${number}`}.`)
        continue
      }
      try {
        const result = await studioApi.ingestTranscript(chapter.id, await file.text(), file.name)
        lines.push(`${file.name} → ${chapter.number}. ${chapter.title}: ${result.changed ? 'cargada' : 'sin cambios'}`)
        if (result.changed) uploaded++
      } catch (error) {
        lines.push(`✗ ${file.name}: ${errorMessage(error)}`)
      }
    }
    setReport(lines)
    setBusy(false)
    await onDone(async () => undefined, `${uploaded} transcripción(es) cargada(s) como pendientes.`)
  }

  return (
    <details className="group">
      <summary className="cursor-pointer text-lg font-semibold">📂 Subir varias transcripciones</summary>
      <Card className="mt-3 space-y-3 p-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Archivos .txt, .md, .vtt o .srt. Cada uno va al capítulo cuyo número está al inicio del nombre (<code>09-docker.vtt</code> →
          capítulo 9). Los subtítulos se limpian de marcas de tiempo.
        </p>
        <input type="file" multiple accept={ACCEPT} disabled={busy} onChange={(e) => void upload(e.target.files)} className="text-sm" />
        {report.length > 0 && (
          <ul className="space-y-0.5 rounded-lg border border-slate-200 p-3 font-mono text-xs dark:border-slate-800">
            {report.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </Card>
    </details>
  )
}

function AddNodes({ outline, onDone }: { outline: OutlineView; onDone: Run }) {
  const [section, setSection] = useState({ number: '', title: '' })
  const [chapter, setChapter] = useState({ number: '', title: '', parentId: outline.sections.at(-1)?.id ?? '' })
  const num = (v: string) => (v.trim() ? Number(v) : undefined)

  const addSection = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await onDone(
      () => studioApi.createNode(outline.notebook.id, { kind: 'section', title: section.title, number: num(section.number) }),
      `Sección «${section.title}» agregada.`,
      true,
    )
    if (ok) setSection({ number: '', title: '' })
  }
  const addChapter = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await onDone(
      () =>
        studioApi.createNode(outline.notebook.id, {
          kind: 'chapter',
          title: chapter.title,
          number: num(chapter.number),
          parentId: chapter.parentId || undefined,
        }),
      `Capítulo «${chapter.title}» agregado.`,
      true,
    )
    if (ok) setChapter((c) => ({ ...c, number: '', title: '' }))
  }

  return (
    <details className="group">
      <summary className="cursor-pointer text-lg font-semibold">➕ Agregar sección o capítulo</summary>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <form onSubmit={(e) => void addSection(e)} className="space-y-3">
            <h3 className="font-semibold">Sección</h3>
            <div className="grid grid-cols-[5rem_1fr] gap-2">
              <Field label="N°">
                <input type="number" min={0} value={section.number} onChange={(e) => setSection({ ...section, number: e.target.value })} className={inputClass} placeholder="auto" />
              </Field>
              <Field label="Título">
                <input required value={section.title} onChange={(e) => setSection({ ...section, title: e.target.value })} className={inputClass} />
              </Field>
            </div>
            <button type="submit" className={primaryButton}>
              Agregar sección
            </button>
          </form>
        </Card>
        <Card className="p-5">
          <form onSubmit={(e) => void addChapter(e)} className="space-y-3">
            <h3 className="font-semibold">Capítulo</h3>
            <Field label="Sección">
              <select value={chapter.parentId} onChange={(e) => setChapter({ ...chapter, parentId: e.target.value })} className={inputClass}>
                <option value="">— Sin sección —</option>
                {outline.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.number}. {s.title}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-[5rem_1fr] gap-2">
              <Field label="N°">
                <input type="number" min={0} value={chapter.number} onChange={(e) => setChapter({ ...chapter, number: e.target.value })} className={inputClass} placeholder="auto" />
              </Field>
              <Field label="Título">
                <input required value={chapter.title} onChange={(e) => setChapter({ ...chapter, title: e.target.value })} className={inputClass} />
              </Field>
            </div>
            <button type="submit" className={primaryButton}>
              Agregar capítulo
            </button>
          </form>
        </Card>
      </div>
    </details>
  )
}

/** Título editable en el lugar (Enter guarda, Escape cancela). */
function InlineTitle({ value, onSave, className = '' }: { value: string; onSave: (title: string) => Promise<boolean>; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <button type="button" className={`text-left hover:underline ${className}`} title="Editar el título" onClick={() => setDraft(value)}>
        {value}
      </button>
    )
  }
  const save = async () => {
    if (draft.trim() && draft.trim() !== value && !(await onSave(draft.trim()))) return
    setDraft(null)
  }
  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void save()
        if (e.key === 'Escape') setDraft(null)
      }}
      className={`${inputClass} py-1`}
    />
  )
}

function SectionCard({ section, sections, onDone }: { section: SectionRow; sections: SectionRow[]; onDone: Run }) {
  const real = section.id !== ''
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
        <h2 className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
          {real && <span className="shrink-0">Sección {section.number}:</span>}
          {real ? (
            <InlineTitle
              value={section.title}
              onSave={(title) => onDone(() => studioApi.updateNode(section.id, { title }), 'Sección renombrada.', true)}
            />
          ) : (
            section.title
          )}
        </h2>
        {real && (
          <button
            type="button"
            className={smallButton}
            title="Borrar la sección y sus capítulos (solo si no tienen transcripción ni síntesis)"
            onClick={() => void onDone(() => studioApi.deleteNode(section.id), 'Sección borrada.', true)}
          >
            🗑️
          </button>
        )}
      </div>
      {section.chapters.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-500">Sin capítulos.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {section.chapters.map((chapter) => (
            <ChapterItem key={chapter.id} chapter={chapter} sections={sections} onDone={onDone} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function ChapterItem({ chapter, sections, onDone }: { chapter: ChapterRow; sections: SectionRow[]; onDone: Run }) {
  const [panel, setPanel] = useState<'upload' | 'view' | null>(null)
  const { source, job } = chapter

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="w-8 shrink-0 text-right text-sm text-slate-400">{chapter.number}.</span>
        <span className="min-w-0 flex-1 text-sm">
          <InlineTitle
            value={chapter.title}
            onSave={(title) => onDone(() => studioApi.updateNode(chapter.id, { title }), 'Capítulo renombrado.', true)}
          />
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {chapter.hasSummary && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">Síntesis ✓</span>}
          {source ? <SourceBadge status={source.status} /> : <span className="text-xs text-slate-400">Sin transcripción</span>}
          {job && job.status !== 'completed' && <JobBadge status={job.status} />}
        </span>
        <span className="flex items-center gap-0.5">
          <button type="button" className={smallButton} onClick={() => setPanel(panel === 'upload' ? null : 'upload')}>
            {source ? '⟳ Reemplazar' : '⬆ Cargar'}
          </button>
          {source && (
            <button type="button" className={smallButton} onClick={() => setPanel(panel === 'view' ? null : 'view')}>
              👁 Ver
            </button>
          )}
          {source && ['processed', 'approved', 'failed', 'discarded'].includes(source.status) && (
            <button type="button" className={smallButton} title="Volver a dejarla pendiente" onClick={() => void onDone(() => studioApi.reprocessSource(source.id), 'Transcripción pendiente otra vez.')}>
              ↻ Reprocesar
            </button>
          )}
          {source && ['pending', 'failed'].includes(source.status) && (
            <button type="button" className={smallButton} title="No procesar esta transcripción" onClick={() => void onDone(() => studioApi.discardSource(source.id), 'Transcripción descartada.')}>
              ⊘ Descartar
            </button>
          )}
          <select
            aria-label="Mover a la sección"
            title="Mover a otra sección"
            value=""
            onChange={(e) => {
              const parentId = e.target.value === 'none' ? null : e.target.value
              void onDone(() => studioApi.updateNode(chapter.id, { parentId }), 'Capítulo movido.', true)
            }}
            className="rounded-md bg-transparent px-1 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <option value="">⇄</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                Sección {s.number}: {s.title}
              </option>
            ))}
            <option value="none">Sin sección</option>
          </select>
          {!source && !chapter.hasSummary && (
            <button type="button" className={smallButton} title="Borrar el capítulo" onClick={() => void onDone(() => studioApi.deleteNode(chapter.id), 'Capítulo borrado.', true)}>
              🗑️
            </button>
          )}
        </span>
      </div>
      {source?.statusReason && <p className="mt-1 ml-11 text-xs text-slate-500">{source.statusReason}</p>}
      {job?.error && job.status === 'failed' && <p className="mt-1 ml-11 text-xs text-rose-600">{job.error}</p>}
      {panel === 'upload' && <UploadPanel chapter={chapter} onDone={onDone} onClose={() => setPanel(null)} />}
      {panel === 'view' && source && <SourceViewer sourceId={source.id} />}
    </li>
  )
}

function UploadPanel({ chapter, onDone, onClose }: { chapter: ChapterRow; onDone: Run; onClose: () => void }) {
  const [text, setText] = useState('')
  const [filename, setFilename] = useState<string | undefined>(undefined)

  const pick = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setFilename(file.name)
    setText(await file.text())
  }
  const save = async () => {
    const ok = await onDone(
      () => studioApi.ingestTranscript(chapter.id, text, filename),
      `Transcripción del capítulo ${chapter.number} cargada: queda pendiente de procesar.`,
    )
    if (ok) onClose()
  }

  return (
    <div className="mt-3 ml-11 space-y-2">
      {chapter.source && (
        <Notice kind="info">Reemplaza la transcripción actual; el capítulo vuelve a quedar pendiente de procesar.</Notice>
      )}
      <textarea
        autoFocus
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setFilename(undefined)
        }}
        rows={8}
        className={`${inputClass} font-mono text-xs`}
        placeholder="Pega aquí la transcripción del capítulo, o elige un archivo .txt, .md, .vtt o .srt."
      />
      <span className="flex flex-wrap items-center gap-2">
        <input type="file" accept={ACCEPT} onChange={(e) => void pick(e.target.files)} className="text-xs" />
        {filename && <span className="text-xs text-slate-500">{filename}</span>}
        <button type="button" disabled={!text.trim()} className={primaryButton} onClick={() => void save()}>
          Guardar transcripción
        </button>
        <button type="button" className={secondaryButton} onClick={onClose}>
          Cancelar
        </button>
      </span>
    </div>
  )
}

function SourceViewer({ sourceId }: { sourceId: string }) {
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    studioApi
      .source(sourceId)
      .then((s) => active && setText(s.rawText))
      .catch((e: unknown) => active && setError(errorMessage(e)))
    return () => {
      active = false
    }
  }, [sourceId])
  if (error) return <div className="mt-3 ml-11"><Notice kind="error">{error}</Notice></div>
  return (
    <pre className="mt-3 ml-11 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900">
      {text ?? 'Cargando…'}
    </pre>
  )
}

