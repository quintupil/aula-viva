import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '../../components/Markdown'
import { Card } from '../../components/ui'
import { type ComparisonRow, type ComparisonView, errorMessage, studioApi } from '../../studio/api'
import { clearDraft, readDraft, writeDraft } from '../../studio/drafts'
import { Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'

type Side = 'base' | 'translation'
/** Lo editado y sin guardar: `12:translation` → texto. */
type Edits = Record<string, string>
const editKey = (row: number, side: Side) => `${row}:${side}`
/** Las versiones a las que corresponden los números de fila. */
const stamp = (view: ComparisonView) => `${view.base.id}|${view.translation.id}`

/** Por qué conviene mirar una fila; null si está bien. */
function attention(row: ComparisonRow, base: string | undefined, translation: string | undefined): string | null {
  const left = (base ?? row.base).trim()
  const right = (translation ?? row.translation).trim()
  if (row.baseChanged && translation === undefined) return 'El original cambió después de traducir'
  if (left && !right) return 'Sin traducción'
  if (!left && right) return 'Sin original'
  return null
}

/**
 * El original y su traducción como dos editores en paralelo (D15): una fila por párrafo, cada uno
 * al lado del suyo. Se edita cualquiera de los dos lados y se guarda todo junto, en una versión
 * nueva de cada texto que cambió. Lo que falta por guardar queda en el navegador.
 */
export function CompareTexts({ nodeId, courseId, onSaved }: { nodeId: string; courseId: string; onSaved: () => Promise<void> }) {
  const draftKey = `comparar:${nodeId}`
  const [data, setData] = useState<ComparisonView | null>(null)
  const [edits, setEdits] = useState<Edits>({})
  const [lostDraft, setLostDraft] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const [version, setVersion] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    studioApi
      .chapterComparison(nodeId)
      .then((view) => {
        if (!active) return
        setData(view)
        const draft = readDraft(draftKey)
        const same = draft?.base === stamp(view)
        setEdits(draft && same ? (JSON.parse(draft.markdown) as Edits) : {})
        setLostDraft(draft !== null && !same)
      })
      .catch((e: unknown) => active && setFlash({ kind: 'error', message: errorMessage(e) }))
    return () => {
      active = false
    }
  }, [nodeId, version, draftKey])

  useEffect(() => {
    if (!fullscreen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement) && setFullscreen(false)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [fullscreen])

  const change = useCallback(
    (row: number, side: Side, value: string) => {
      if (!data) return
      setEdits((prev) => {
        const next = { ...prev, [editKey(row, side)]: value }
        if (value === data.rows[row][side]) delete next[editKey(row, side)]
        return next
      })
    },
    [data],
  )
  // Cada cambio queda en el navegador hasta guardarlo. Un borrador de otra versión no se pisa sin avisar.
  useEffect(() => {
    if (!data) return
    if (Object.keys(edits).length) writeDraft(draftKey, JSON.stringify(edits), stamp(data), [])
    else if (readDraft(draftKey)?.base === stamp(data)) clearDraft(draftKey)
  }, [edits, data, draftKey])

  const pending = useMemo(
    () => (data ? data.rows.filter((r, i) => attention(r, edits[editKey(i, 'base')], edits[editKey(i, 'translation')])).length : 0),
    [data, edits],
  )

  if (!data) return flash ? <Notice kind="error">{flash.message}</Notice> : <p className="text-sm text-slate-500">Calzando los párrafos…</p>

  const count = Object.keys(edits).length
  const save = async () => {
    setBusy(true)
    setFlash(null)
    try {
      await studioApi.saveChapterComparison(nodeId, {
        baseId: data.base.id,
        translationId: data.translation.id,
        rows: data.rows.map((r, i) => ({ base: edits[editKey(i, 'base')] ?? r.base, translation: edits[editKey(i, 'translation')] ?? r.translation })),
      })
      clearDraft(draftKey)
      setEdits({})
      setOpen(null)
      setFlash({ kind: 'ok', message: 'Guardado. Las versiones anteriores quedan en el historial.' })
      setVersion((v) => v + 1)
      await onSaved()
    } catch (e) {
      setFlash({ kind: 'error', message: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }
  const goToNext = () => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-atencion]') ?? [])]
    const next = rows.find((r) => r.getBoundingClientRect().top > window.innerHeight / 2 + 1) ?? rows[0]
    next?.scrollIntoView({ block: 'center' })
  }

  const baseLabel = `${data.base.kind === 'original' ? 'Texto original' : `${data.base.kind === 'formatted' ? 'Texto formateado' : 'Texto del capítulo'} · v${data.base.version}`}${data.base.editable ? '' : ' · solo lectura'}`
  const translationLabel = `${data.translation.kind === 'summary' ? 'Texto del capítulo' : 'Traducción'} · v${data.translation.version}${
    data.translation.reviewStatus === 'draft' ? ' · borrador (al guardar un cambio queda aprobada)' : ''
  }`

  return (
    <div
      className={fullscreen ? 'fixed inset-0 z-50 flex flex-col gap-3 bg-white p-4 dark:bg-slate-950' : 'space-y-3'}
      role={fullscreen ? 'dialog' : undefined}
      aria-label={fullscreen ? 'Original y traducción' : undefined}
    >
      {flash && <Notice kind={flash.kind}>{flash.message}</Notice>}
      {lostDraft && (
        <Notice kind="info">
          Había cambios sin guardar sobre otra versión de estos textos, que ya no calzan con estos párrafos.{' '}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              clearDraft(draftKey)
              setLostDraft(false)
            }}
          >
            Descartarlos
          </button>
        </Notice>
      )}
      {data.base.notice === 'old_version' && (
        <Notice kind="info">
          {data.base.kind === 'formatted' ? 'El texto formateado cambió mucho desde la traducción o tiene un borrador por revisar.' : 'El texto del capítulo cambió mucho desde la traducción.'} A la izquierda está la versión que se tradujo, de solo lectura.
        </Notice>
      )}
      {!data.exact && (
        <Notice kind="info">
          Esta traducción es anterior a la vista en paralelo: los párrafos se calzaron por su forma y alguno puede quedar corrido.
        </Notice>
      )}
      <Card className={`overflow-clip ${fullscreen ? 'flex min-h-0 flex-1 flex-col' : ''}`}>
        <div className={`z-10 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${fullscreen ? '' : 'sticky top-14'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
            <span className="text-slate-500">
              Doble clic en un párrafo (o ✎) para editarlo.
              {pending > 0 && (
                <button type="button" className="ml-2 font-medium text-amber-700 underline dark:text-amber-400" onClick={goToNext}>
                  {pending} por revisar ↓
                </button>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {count > 0 && (
                <>
                  <span className="text-xs text-slate-500">{count} párrafo(s) sin guardar</span>
                  <button type="button" className={primaryButton} disabled={busy} onClick={() => void save()}>
                    {busy ? 'Guardando…' : 'Guardar'}
                  </button>
                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={busy}
                    onClick={() => {
                      setEdits({})
                      setOpen(null)
                    }}
                  >
                    Descartar cambios
                  </button>
                </>
              )}
              <button type="button" aria-pressed={fullscreen} className={secondaryButton} onClick={() => setFullscreen(!fullscreen)}>
                {fullscreen ? '⤡ Salir' : '⛶ Pantalla completa'}
              </button>
            </span>
          </div>
          <div className="hidden grid-cols-2 text-xs font-semibold text-slate-500 md:grid">
            <span className="px-4 pb-2">{baseLabel}</span>
            <span className="px-4 pb-2">{translationLabel}</span>
          </div>
        </div>
        <div ref={list} className={fullscreen ? 'min-h-0 flex-1 overflow-y-auto' : ''}>
          {data.rows.map((row, i) => (
            <Row
              key={i}
              index={i}
              row={row}
              base={edits[editKey(i, 'base')]}
              translation={edits[editKey(i, 'translation')]}
              openSide={open === editKey(i, 'base') ? 'base' : open === editKey(i, 'translation') ? 'translation' : null}
              baseEditable={data.base.editable}
              courseId={courseId}
              onOpen={setOpen}
              onChange={change}
            />
          ))}
        </div>
      </Card>
    </div>
  )
}

const Row = memo(function Row({
  index,
  row,
  base,
  translation,
  openSide,
  baseEditable,
  courseId,
  onOpen,
  onChange,
}: {
  index: number
  row: ComparisonRow
  base: string | undefined
  translation: string | undefined
  openSide: Side | null
  baseEditable: boolean
  courseId: string
  onOpen: (key: string | null) => void
  onChange: (row: number, side: Side, value: string) => void
}) {
  const note = attention(row, base, translation)
  const cell = (side: Side, edited: string | undefined, editable: boolean) => (
    <Cell
      value={edited ?? row[side]}
      edited={edited !== undefined}
      editable={editable}
      editing={openSide === side}
      label={`${side === 'base' ? 'Original' : 'Traducción'}, párrafo ${index + 1}`}
      courseId={courseId}
      onOpen={() => onOpen(editKey(index, side))}
      onClose={() => onOpen(null)}
      onChange={(next) => onChange(index, side, next)}
    />
  )
  return (
    <div
      data-fila={index}
      data-atencion={note ? '' : undefined}
      // El navegador no dibuja las filas lejanas: un capítulo largo tiene cientos.
      className={`grid border-b border-slate-100 [contain-intrinsic-size:auto_8rem] [content-visibility:auto] md:grid-cols-2 dark:border-slate-800 ${
        note ? 'bg-amber-50/60 dark:bg-amber-950/30' : ''
      }`}
    >
      {cell('base', base, baseEditable)}
      <div className="min-w-0 border-slate-100 md:border-l dark:border-slate-800">
        {cell('translation', translation, true)}
        {note && <p className="px-4 pb-2 text-xs text-amber-700 dark:text-amber-400">{note}</p>}
      </div>
    </div>
  )
})

function Cell({
  value,
  edited,
  editable,
  editing,
  label,
  courseId,
  onOpen,
  onClose,
  onChange,
}: {
  value: string
  edited: boolean
  editable: boolean
  editing: boolean
  label: string
  courseId: string
  onOpen: () => void
  onClose: () => void
  onChange: (value: string) => void
}) {
  if (editing) {
    return (
      <div className="min-w-0 p-2">
        <textarea
          autoFocus
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              onClose()
            }
          }}
          className="field-sizing-content min-h-24 w-full rounded-lg border border-indigo-400 bg-white p-2 font-mono text-sm leading-relaxed dark:bg-slate-900"
        />
        <button type="button" className={smallButton} onClick={onClose}>
          ✓ Listo
        </button>
      </div>
    )
  }
  return (
    <div onDoubleClick={editable ? onOpen : undefined} className={`group relative min-w-0 px-4 py-1 ${edited ? 'border-l-2 border-indigo-500' : ''}`}>
      {value.trim() ? <Markdown markdown={value} courseId={courseId} /> : <p className="py-3 text-sm text-slate-400 italic">(vacío)</p>}
      {editable && (
        <button
          type="button"
          aria-label={`Editar: ${label}`}
          className="absolute top-1 right-1 rounded bg-white/90 px-1.5 py-0.5 text-xs shadow group-hover:opacity-100 focus:opacity-100 md:opacity-0 dark:bg-slate-800"
          onClick={onOpen}
        >
          ✎
        </button>
      )}
    </div>
  )
}
