import { type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Breadcrumbs, Card, EmptyState, NotFound } from '../../components/ui'
import { coursePath, findCourseIn, notebookOf, notebookPath, notebooks, reloadCatalog, useCatalogVersion } from '../../content'
import {
  errorMessage,
  formatDuration,
  type NodeRow,
  type OutlineImportResult,
  type OutlineView,
  SOURCE_KIND_LABELS,
  studioApi,
  type TemplateLevel,
  type TemplateView,
} from '../../studio/api'
import { Field, inputClass, JobBadge, Notice, primaryButton, secondaryButton, smallButton, SourceBadge } from '../../studio/ui'

type Flash = { kind: 'ok' | 'error'; message: string } | null
type Run = (action: () => Promise<unknown>, ok: string, structural?: boolean) => Promise<boolean>

const ACCEPT = '.txt,.md,.vtt,.srt'
const TEXT_KINDS = ['transcript', 'markdown', 'text']

/** El nivel acepta recursos de texto (transcripción, Markdown o texto). */
const acceptsText = (level: TemplateLevel | undefined) => !!level?.sources?.some((k) => TEXT_KINDS.includes(k))

/** «Sección 3», «Clase», según el nivel. */
const nodeLabel = (template: TemplateView, node: NodeRow) => {
  const level = template.levels[node.level]
  return `${level?.label ?? node.kind}${node.number === null ? '' : ` ${node.number}`}`
}

const flatten = (nodes: NodeRow[]): NodeRow[] => nodes.flatMap((n) => [n, ...flatten(n.children)])

/** Número del inicio del nombre del archivo: `09-docker.vtt`, `9. Docker.srt`. */
const numberOfFile = (name: string) => {
  const match = /^(\d+)/.exec(name)
  return match ? Number(match[1]) : null
}

/**
 * Estructura y transcripciones de un material (`/cursos/:plataforma/:id/estructura`), con los niveles
 * de su plantilla: pegar el temario (si la plantilla lo admite), agregar o editar nodos y
 * cargar el texto de los nodos que aceptan recursos. Lo cargado queda **pendiente**.
 */
export function StructurePage() {
  const { plataformaId, cursoId } = useParams()
  useCatalogVersion()
  const course = findCourseIn(plataformaId, cursoId)
  const [outline, setOutline] = useState<OutlineView | null>(null)
  const [flash, setFlash] = useState<Flash>(null)
  const materialId = course?.materialId
  // Cambia después de cada acción para volver a pedir la estructura.
  const [version, setVersion] = useState(0)
  // Nodos con hijos que están desplegados (acordeón).
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set())
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  useEffect(() => {
    if (!materialId) return
    let active = true
    studioApi
      .outline(materialId)
      .then((view) => active && setOutline(view))
      .catch((error: unknown) => active && setFlash({ kind: 'error', message: errorMessage(error) }))
    return () => {
      active = false
    }
  }, [materialId, version])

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

  if (!course || !materialId) return <NotFound what="Material" />
  const notebook = notebookOf(course)
  const template = outline?.template
  const all = outline ? flatten(outline.nodes) : []
  const textNodes = template ? all.filter((n) => acceptsText(template.levels[n.level])) : []
  const pending = textNodes.filter((n) => n.source?.status === 'pending').length
  const empty = textNodes.filter((n) => !n.source && !n.hasSummary).length
  const groupIds = all.filter((n) => n.children.length > 0).map((n) => n.id)
  const allOpen = groupIds.length > 0 && groupIds.every((id) => openIds.has(id))

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Inicio', to: '/' },
          ...(notebook ? [{ label: notebook.title, to: notebookPath(notebook) }] : []),
          { label: course.title, to: coursePath(course) },
          { label: 'Estructura' },
        ]}
      />
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Estructura y transcripciones</h1>
          <p className="mt-1 text-sm text-slate-500">
            {template ? `${template.icon ?? ''} ${template.name} · ` : ''}
            {course.title}
            {template && textNodes.length > 0 && (
              <>
                {' '}
                · {textNodes.length} {template.levels.find(acceptsText)?.plural.toLowerCase()} · {pending} pendiente(s) · {empty} sin
                texto
              </>
            )}
          </p>
        </div>
        <span className="flex gap-2">
          {template?.levels.some((l) => l.sources?.includes('pdf')) && (
            <Link to={`${coursePath(course)}/libro`} className={secondaryButton}>
              📕 Libro en PDF
            </Link>
          )}
          <Link to={`${coursePath(course)}/editar`} className={secondaryButton}>
            Editar material
          </Link>
          <Link to={`/cola?material=${materialId}`} className={secondaryButton}>
            Ver cola
          </Link>
        </span>
      </header>

      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      {!outline || !template ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="space-y-6">
          {template.outlineImport && template.levels.length >= 2 && (
            <TemarioImport materialId={materialId} template={template} onDone={run} empty={all.length === 0} />
          )}
          <BulkUpload nodes={textNodes} template={template} onDone={run} />
          <AddNode outline={outline} all={all} onDone={run} chaptersPath={`${coursePath(course)}/modulos`} />
          {outline.nodes.length === 0 ? (
            <EmptyState>
              La estructura está vacía. {template.outlineImport ? 'Pega el temario o agrega' : 'Agrega'}{' '}
              {template.levels.map((l) => l.plural.toLowerCase()).join(' y ')}.
            </EmptyState>
          ) : (
            <>
              {groupIds.length > 0 && (
                <div className="flex justify-end gap-2">
                  <button type="button" className={smallButton} disabled={allOpen} onClick={() => setOpenIds(new Set(groupIds))}>
                    ⊞ Expandir todo
                  </button>
                  <button type="button" className={smallButton} disabled={openIds.size === 0} onClick={() => setOpenIds(new Set())}>
                    ⊟ Contraer todo
                  </button>
                </div>
              )}
              {outline.nodes.map((node) => (
                <Card key={node.id} className="overflow-hidden">
                  <NodeItem chaptersPath={`${coursePath(course)}/modulos`} node={node} template={template} all={all} onDone={run} depth={0} openIds={openIds} onToggle={toggle} />
                </Card>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function TemarioImport({ materialId, template, onDone, empty }: { materialId: string; template: TemplateView; onDone: Run; empty: boolean }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<OutlineImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [top, child] = template.levels

  const showPreview = async () => {
    setError(null)
    try {
      setPreview(await studioApi.importOutline(materialId, text, true))
    } catch (e) {
      setPreview(null)
      setError(errorMessage(e))
    }
  }
  const apply = async () => {
    if (await onDone(() => studioApi.importOutline(materialId, text, false), 'Temario importado.', true)) {
      setText('')
      setPreview(null)
      setError(null)
    }
  }

  return (
    <details open={empty || undefined} className="group">
      <summary className="cursor-pointer text-lg font-semibold">📋 Pegar el temario</summary>
      <Card className="mt-3 space-y-3 p-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          En Udemy, abre «Contenido del curso», expande todas las secciones, selecciona el texto y pégalo aquí. Las líneas «Sección N: …»
          crean {top.plural.toLowerCase()} y las «N. Título» crean {child.plural.toLowerCase()}; las duraciones y botones se ignoran. Lo que
          ya existe (mismo número) no se duplica.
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
              Se crearán {preview.sections.created} {top.plural.toLowerCase()} y {preview.chapters.created} {child.plural.toLowerCase()}. Ya
              existen {preview.sections.existing} y {preview.chapters.existing}.
            </Notice>
            {preview.warnings.map((w) => (
              <Notice key={w} kind="error">
                {w}
              </Notice>
            ))}
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              {preview.parsed.map((s) => (
                <li key={`${s.number}-${s.title}`}>
                  <b>
                    {s.number > 0 ? `${top.label} ${s.number}: ` : ''}
                    {s.title}
                  </b>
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

/** Varios archivos de una vez: cada uno va al nodo con el número del inicio de su nombre. */
function BulkUpload({ nodes, template, onDone }: { nodes: NodeRow[]; template: TemplateView; onDone: Run }) {
  const [report, setReport] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  if (nodes.length === 0) return null
  const label = template.levels[nodes[0].level]?.label.toLowerCase() ?? 'nodo'

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const lines: string[] = []
    let uploaded = 0
    for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))) {
      const number = numberOfFile(file.name)
      const node = nodes.find((n) => n.number === number)
      if (!node) {
        lines.push(`⚠ ${file.name}: ${number === null ? 'el nombre no empieza con un número' : `no hay ${label} ${number}`}.`)
        continue
      }
      try {
        const result = await studioApi.ingestTranscript(node.id, await file.text(), file.name)
        lines.push(`${file.name} → ${node.number}. ${node.title}: ${result.changed ? 'cargado' : 'sin cambios'}`)
        if (result.changed) uploaded++
      } catch (error) {
        lines.push(`✗ ${file.name}: ${errorMessage(error)}`)
      }
    }
    setReport(lines)
    setBusy(false)
    await onDone(async () => undefined, `${uploaded} archivo(s) cargado(s) como pendientes.`)
  }

  return (
    <details className="group">
      <summary className="cursor-pointer text-lg font-semibold">📂 Subir varios archivos</summary>
      <Card className="mt-3 space-y-3 p-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Archivos .txt, .md, .vtt o .srt. Cada uno va al {label} cuyo número está al inicio del nombre (<code>09-docker.vtt</code> → {label}{' '}
          9). Los subtítulos se limpian de marcas de tiempo.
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

/** Agrega un nodo de cualquier nivel, colgando de un nodo de un nivel anterior o de la raíz. */
function AddNode({ outline, all, onDone, chaptersPath }: { outline: OutlineView; all: NodeRow[]; onDone: Run; chaptersPath: string }) {
  const { template } = outline
  const navigate = useNavigate()
  const [kind, setKind] = useState(template.levels[0].kind)
  const [values, setValues] = useState({ number: '', title: '', parentId: '' })
  const levelIdx = Math.max(0, template.levels.findIndex((l) => l.kind === kind))
  const level = template.levels[levelIdx]
  const parents = all.filter((n) => n.level < levelIdx)
  // Por omisión, el último nodo del nivel anterior (lo habitual al ir agregando en orden).
  const parentId = parents.some((p) => p.id === values.parentId)
    ? values.parentId
    : values.parentId === 'root'
      ? ''
      : (parents.filter((p) => p.level === levelIdx - 1).at(-1)?.id ?? '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    // «Agregar y escribir» es el segundo botón del formulario.
    const write = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'write'
    let nodeId: string | undefined
    const ok = await onDone(
      async () => {
        const created = await studioApi.createNode(outline.material.id, {
          kind: level.kind,
          title: values.title,
          number: values.number.trim() ? Number(values.number) : undefined,
          parentId: parentId || undefined,
        })
        nodeId = created.id
      },
      `${level.label} «${values.title}» agregado(a).`,
      true,
    )
    if (!ok) return
    setValues((v) => ({ ...v, number: '', title: '' }))
    if (!write) return
    // El catálogo ya se recargó: el capítulo nuevo está entre los que no tienen texto.
    const chapter = notebooks.flatMap((n) => n.materials.flatMap((c) => c.blanks)).find((b) => b.nodeId === nodeId)
    if (chapter) navigate(`${chaptersPath}/${chapter.slug}`, { state: { write: true } })
  }

  return (
    <details className="group">
      <summary className="cursor-pointer text-lg font-semibold">➕ Agregar a la estructura</summary>
      <Card className="mt-3 p-5">
        <form onSubmit={(e) => void submit(e)} className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field label="Nivel">
            <select value={level.kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
              {template.levels.map((l) => (
                <option key={l.kind} value={l.kind}>
                  {l.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Dentro de">
            <select
              value={parentId || 'root'}
              onChange={(e) => setValues({ ...values, parentId: e.target.value })}
              className={inputClass}
              disabled={levelIdx === 0}
            >
              <option value="root">— Raíz —</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {'· '.repeat(p.level)}
                  {nodeLabel(template, p)}: {p.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="N°">
            <input
              type="number"
              min={0}
              value={values.number}
              onChange={(e) => setValues({ ...values, number: e.target.value })}
              className={inputClass}
              placeholder={level.numbered ? 'auto' : '—'}
            />
          </Field>
          <Field label="Título">
            <input required value={values.title} onChange={(e) => setValues({ ...values, title: e.target.value })} className={inputClass} />
          </Field>
          <span className="flex gap-2 sm:col-span-2">
            <button type="submit" className={primaryButton}>
              Agregar {level.label.toLowerCase()}
            </button>
            {acceptsText(level) && (
              <button type="submit" value="write" className={secondaryButton}>
                ✍️ Agregar y escribir
              </button>
            )}
          </span>
        </form>
      </Card>
    </details>
  )
}

/** Título editable en el lugar (Enter guarda, Escape cancela). */
function InlineTitle({ value, onSave }: { value: string; onSave: (title: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <button type="button" className="text-left hover:underline" title="Editar el título" onClick={() => setDraft(value)}>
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

type NodeItemProps = {
  /** Ruta de las páginas de los capítulos del material. */
  chaptersPath: string
  node: NodeRow
  template: TemplateView
  all: NodeRow[]
  onDone: Run
  depth: number
  openIds: Set<string>
  onToggle: (id: string) => void
}

function NodeItem({ chaptersPath, node, template, all, onDone, depth, openIds, onToggle }: NodeItemProps) {
  const [panel, setPanel] = useState<'upload' | 'view' | null>(null)
  const open = openIds.has(node.id)
  const toggleOpen = () => onToggle(node.id)
  const text = acceptsText(template.levels[node.level])
  const hasChildren = node.children.length > 0
  const childLevel = template.levels[node.level + 1]
  const { source, job } = node
  const parents = all.filter((n) => n.level < node.level)
  const isGroup = node.children.length > 0 || !text
  const indent = { paddingLeft: `${1 + depth * 1.25}rem` }
  const noteIndent = { paddingLeft: `${3 + depth * 1.25}rem` }

  return (
    <div className={depth > 0 ? 'border-t border-slate-100 dark:border-slate-800' : ''}>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 ${isGroup ? 'bg-slate-50 dark:bg-slate-800/50' : ''}`} style={indent}>
        {hasChildren ? (
          <button
            type="button"
            aria-expanded={open}
            title={open ? 'Ocultar' : 'Mostrar'}
            onClick={toggleOpen}
            className="flex shrink-0 items-center gap-2 text-sm font-semibold"
          >
            <span className={`inline-block text-xs text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
              {'\u25B6\uFE0E'}
            </span>
            {nodeLabel(template, node)}:
          </button>
        ) : (
          <span className={`shrink-0 text-sm ${isGroup ? 'font-semibold' : 'text-slate-400'}`}>{nodeLabel(template, node)}:</span>
        )}
        <span className={`min-w-0 flex-1 text-sm ${isGroup ? 'font-semibold' : ''}`}>
          <InlineTitle value={node.title} onSave={(title) => onDone(() => studioApi.updateNode(node.id, { title }), 'Título cambiado.', true)} />
        </span>
        {hasChildren && (
          <button type="button" onClick={toggleOpen} className="text-xs text-slate-400 hover:underline">
            {node.children.length} {(node.children.length === 1 ? childLevel?.label : childLevel?.plural)?.toLowerCase() ?? ''}
          </button>
        )}
        {text && (
          <span className="flex flex-wrap items-center gap-1.5">
            {node.hasSummary && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                Síntesis ✓
              </span>
            )}
            {node.readAt && (
              <span
                className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                title={`Leído el ${new Date(node.readAt).toLocaleString('es')}`}
              >
                Leído ✓
              </span>
            )}
            {node.readingSeconds >= 60 && (
              <span className="text-xs text-slate-500" title="Tiempo de lectura registrado">
                ⏱ {formatDuration(node.readingSeconds)}
              </span>
            )}
            {node.attachmentCount > 0 && (
              <span
                className="text-xs text-slate-500"
                title={`${node.attachmentCount} ${node.attachmentCount === 1 ? 'archivo o enlace' : 'archivos o enlaces'}`}
              >
                📎 {node.attachmentCount}
              </span>
            )}
            {source ? (
              <>
                <SourceBadge status={source.status} />
                <span className="text-xs text-slate-400">{SOURCE_KIND_LABELS[source.kind]}</span>
              </>
            ) : (
              <span className="text-xs text-slate-400">Sin texto</span>
            )}
            {job && job.status !== 'completed' && <JobBadge status={job.status} />}
          </span>
        )}
        <span className="flex items-center gap-0.5">
          {text && node.slug && (
            <Link
              to={`${chaptersPath}/${node.slug}`}
              state={node.hasSummary ? undefined : { write: true }}
              className={`${smallButton} font-medium text-indigo-700 dark:text-indigo-300`}
              title={node.hasSummary ? 'Abrir la página del capítulo' : 'Escribir el texto tú, sin pasar por la cola'}
            >
              {node.hasSummary ? '📖 Abrir' : '✍️ Escribir'}
            </Link>
          )}
          {text && (
            <button type="button" className={smallButton} onClick={() => setPanel(panel === 'upload' ? null : 'upload')}>
              {source ? '⟳ Reemplazar' : '⬆ Cargar'}
            </button>
          )}
          {source && (
            <button type="button" className={smallButton} onClick={() => setPanel(panel === 'view' ? null : 'view')}>
              👁 Ver
            </button>
          )}
          {source && ['processed', 'approved', 'failed', 'discarded'].includes(source.status) && (
            <button
              type="button"
              className={smallButton}
              title="Volver a dejarlo pendiente"
              onClick={() => void onDone(() => studioApi.reprocessSource(source.id), 'Pendiente otra vez.')}
            >
              ↻ Reprocesar
            </button>
          )}
          {source && ['pending', 'failed'].includes(source.status) && (
            <button
              type="button"
              className={smallButton}
              title="No procesar este texto"
              onClick={() => void onDone(() => studioApi.discardSource(source.id), 'Descartado.')}
            >
              ⊘ Descartar
            </button>
          )}
          {node.level > 0 && (
            <select
              aria-label="Mover"
              title="Mover dentro de otro nodo"
              value=""
              onChange={(e) => {
                const parentId = e.target.value === 'root' ? null : e.target.value
                void onDone(() => studioApi.updateNode(node.id, { parentId }), 'Movido.', true)
              }}
              className="rounded-md bg-transparent px-1 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <option value="">⇄</option>
              {parents
                .filter((p) => p.id !== node.parentId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {nodeLabel(template, p)}: {p.title}
                  </option>
                ))}
              {node.parentId && <option value="root">— Raíz —</option>}
            </select>
          )}
          {!source && !node.hasSummary && (
            <button
              type="button"
              className={smallButton}
              title="Borrar (con lo que tenga debajo)"
              onClick={() => void onDone(() => studioApi.deleteNode(node.id), 'Borrado.', true)}
            >
              🗑️
            </button>
          )}
        </span>
      </div>
      {source?.statusReason && (
        <p className="px-4 pb-2 text-xs text-slate-500" style={noteIndent}>
          {source.statusReason}
        </p>
      )}
      {job?.error && job.status === 'failed' && (
        <p className="px-4 pb-2 text-xs text-rose-600" style={noteIndent}>
          {job.error}
        </p>
      )}
      {panel === 'upload' && <UploadPanel node={node} label={nodeLabel(template, node)} onDone={onDone} onClose={() => setPanel(null)} />}
      {panel === 'view' && source && <SourceViewer sourceId={source.id} />}
      {open &&
        node.children.map((child) => (
          <NodeItem key={child.id} chaptersPath={chaptersPath} node={child} template={template} all={all} onDone={onDone} depth={depth + 1} openIds={openIds} onToggle={onToggle} />
        ))}
    </div>
  )
}

function UploadPanel({ node, label, onDone, onClose }: { node: NodeRow; label: string; onDone: Run; onClose: () => void }) {
  const [text, setText] = useState('')
  const [filename, setFilename] = useState<string | undefined>(undefined)

  const pick = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setFilename(file.name)
    setText(await file.text())
  }
  const save = async () => {
    if (await onDone(() => studioApi.ingestTranscript(node.id, text, filename), `Texto de ${label} cargado: queda pendiente de procesar.`)) onClose()
  }

  return (
    <div className="space-y-2 px-4 pb-3">
      {node.source && <Notice kind="info">Reemplaza el texto actual; vuelve a quedar pendiente de procesar.</Notice>}
      <textarea
        autoFocus
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setFilename(undefined)
        }}
        rows={8}
        className={`${inputClass} font-mono text-xs`}
        placeholder="Pega aquí el texto (transcripción, Markdown...) o elige un archivo .txt, .md, .vtt o .srt."
      />
      <span className="flex flex-wrap items-center gap-2">
        <input type="file" accept={ACCEPT} onChange={(e) => void pick(e.target.files)} className="text-xs" />
        {filename && <span className="text-xs text-slate-500">{filename}</span>}
        <button type="button" disabled={!text.trim()} className={primaryButton} onClick={() => void save()}>
          Guardar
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
  if (error) {
    return (
      <div className="px-4 pb-3">
        <Notice kind="error">{error}</Notice>
      </div>
    )
  }
  return (
    <pre className="mx-4 mb-3 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900">
      {text ?? 'Cargando…'}
    </pre>
  )
}
