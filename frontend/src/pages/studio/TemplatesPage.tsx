import { type FormEvent, useState } from 'react'
import { Breadcrumbs, Card } from '../../components/ui'
import { reloadCatalog, templates, useCatalogVersion } from '../../content'
import {
  errorMessage,
  FIELD_TYPE_LABELS,
  type FieldType,
  JOB_TASK_LABELS,
  SOURCE_KIND_LABELS,
  type SourceKind,
  studioApi,
  TEMPLATE_TASKS,
  type TemplateForm,
  type TemplateView,
} from '../../studio/api'
import { dangerButton, Field, inputClass, Notice, primaryButton, secondaryButton, smallButton } from '../../studio/ui'

const slugify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[^a-z]+/, '')
    .slice(0, 20)

const toForm = (t: TemplateView): TemplateForm => ({
  key: t.key,
  name: t.name,
  description: t.description,
  icon: t.icon,
  codePrefix: t.codePrefix,
  outlineImport: t.outlineImport,
  levels: t.levels.map((l) => ({ ...l, sources: l.sources ?? [], tasks: l.tasks ?? [] })),
  fields: t.fields.map((f) => ({ ...f })),
})

const emptyForm = (): TemplateForm => ({
  key: '',
  name: '',
  description: '',
  icon: '📘',
  codePrefix: '',
  outlineImport: null,
  levels: [{ kind: 'topic', label: 'Tema', plural: 'Temas', numbered: true, sources: ['text', 'markdown'], tasks: ['format_and_summarize'] }],
  fields: [],
})

/** Plantillas de material (`/plantillas`): las del sistema se pueden duplicar; las propias, editar. */
export function TemplatesPage() {
  useCatalogVersion()
  const [editing, setEditing] = useState<{ id: string | null; form: TemplateForm; inUse: boolean } | null>(null)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)

  const duplicate = (t: TemplateView) =>
    setEditing({ id: null, inUse: false, form: { ...toForm(t), key: `${t.key}-copia`, name: `${t.name} (copia)`, codePrefix: '' } })

  const remove = async (t: TemplateView) => {
    try {
      await studioApi.deleteTemplate(t.id)
      await reloadCatalog()
      setFlash({ kind: 'ok', message: `Plantilla «${t.name}» borrada.` })
    } catch (error) {
      setFlash({ kind: 'error', message: errorMessage(error) })
    }
  }

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Plantillas' }]} />
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Plantillas de material</h1>
        {!editing && (
          <button type="button" className={primaryButton} onClick={() => setEditing({ id: null, inUse: false, form: emptyForm() })}>
            + Nueva plantilla
          </button>
        )}
      </div>
      <p className="mb-6 text-sm text-slate-500">
        Una plantilla define un tipo de material: sus niveles (Sección › Capítulo, Parte › Capítulo...), qué recursos acepta cada nivel, qué tarea
        se encola al cargarlos y los campos de su ficha. Las del sistema no se editan: duplícalas para adaptarlas.
      </p>

      {flash && (
        <div className="mb-4">
          <Notice kind={flash.kind}>{flash.message}</Notice>
        </div>
      )}

      {editing ? (
        <TemplateEditor
          key={editing.id ?? 'nueva'}
          id={editing.id}
          initial={editing.form}
          inUse={editing.inUse}
          onCancel={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null)
            setFlash({ kind: 'ok', message })
          }}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {templates.map((t) => (
            <Card key={t.id} className="p-5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">
                  {t.icon} {t.name}
                </h2>
                <span className="font-mono text-xs text-slate-400">{t.codePrefix}</span>
              </div>
              {t.description && <p className="mt-1 text-sm text-slate-500">{t.description}</p>}
              <p className="mt-2 text-sm">{t.levels.map((l) => l.plural).join(' › ')}</p>
              <p className="mt-1 text-xs text-slate-500">
                {t.system ? 'Del sistema' : 'Propia'} · {t.materials} material(es)
                {t.fields.length > 0 && ` · campos: ${t.fields.map((f) => f.label).join(', ')}`}
              </p>
              <span className="mt-3 flex gap-1">
                <button type="button" className={smallButton} onClick={() => duplicate(t)}>
                  ⧉ Duplicar
                </button>
                {!t.system && (
                  <>
                    <button type="button" className={smallButton} onClick={() => setEditing({ id: t.id, inUse: t.materials > 0, form: toForm(t) })}>
                      ✎ Editar
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      disabled={t.materials > 0}
                      title={t.materials > 0 ? 'Está en uso' : 'Borrar'}
                      onClick={() => void remove(t)}
                    >
                      🗑️ Borrar
                    </button>
                  </>
                )}
              </span>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

function TemplateEditor({
  id,
  initial,
  inUse,
  onCancel,
  onSaved,
}: {
  id: string | null
  initial: TemplateForm
  inUse: boolean
  onCancel: () => void
  onSaved: (message: string) => void
}) {
  const [form, setForm] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  // Con materiales, los niveles existentes no cambian de clave ni de orden (solo se agregan al final).
  const lockedLevels = inUse ? initial.levels.length : 0

  const setLevel = (i: number, patch: Partial<TemplateForm['levels'][number]>) =>
    setForm((f) => ({ ...f, levels: f.levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))
  const setFieldDef = (i: number, patch: Partial<TemplateForm['fields'][number]>) =>
    setForm((f) => ({ ...f, fields: f.fields.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
  const toggle = <T,>(list: T[] | undefined, value: T) => (list?.includes(value) ? list.filter((v) => v !== value) : [...(list ?? []), value])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const clean: TemplateForm = {
      ...form,
      description: form.description || null,
      icon: form.icon || null,
      levels: form.levels.map((l) => ({ ...l, kind: l.kind || slugify(l.label) })),
    }
    try {
      if (id) await studioApi.updateTemplate(id, clean)
      else await studioApi.createTemplate(clean)
      await reloadCatalog()
      onSaved(`Plantilla «${form.name}» guardada.`)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <Card className="p-5">
      <form onSubmit={(e) => void submit(e)} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_6rem_6rem]">
          <Field label="Nombre *">
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} placeholder="Curso de Platzi" />
          </Field>
          <Field label="Clave *" hint="Va en la URL: /cursos/<clave>/…">
            <input
              required
              disabled={!!id}
              pattern="[a-z][a-z0-9\-]{1,39}"
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value })}
              className={inputClass}
              placeholder="platzi"
            />
          </Field>
          <Field label="Prefijo *" hint={inUse ? 'En uso: fijo.' : 'Del código'}>
            <input
              required
              disabled={inUse}
              pattern="[A-Z]{2,5}"
              value={form.codePrefix}
              onChange={(e) => setForm({ ...form, codePrefix: e.target.value.toUpperCase() })}
              className={inputClass}
              placeholder="PZ"
            />
          </Field>
          <Field label="Ícono">
            <input value={form.icon ?? ''} maxLength={8} onChange={(e) => setForm({ ...form, icon: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Descripción" wide>
            <input value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Pegar temario">
            <select
              value={form.outlineImport ?? ''}
              onChange={(e) => setForm({ ...form, outlineImport: e.target.value === 'udemy' ? 'udemy' : null })}
              className={inputClass}
            >
              <option value="">No</option>
              <option value="udemy">Formato Udemy</option>
            </select>
          </Field>
        </div>

        <section>
          <h3 className="mb-2 font-semibold">Niveles de la estructura (máx. 4)</h3>
          {inUse && <p className="mb-2 text-xs text-slate-500">La plantilla tiene materiales: los niveles existentes no se quitan ni se reordenan, pero puedes agregar al final.</p>}
          <div className="space-y-3">
            {form.levels.map((level, i) => (
              <div key={i} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-800">
                <Field label={`Nivel ${i + 1}: nombre`}>
                  <input
                    required
                    value={level.label}
                    onChange={(e) => setLevel(i, { label: e.target.value, ...(i >= lockedLevels && !id ? { kind: slugify(e.target.value) } : {}) })}
                    className={inputClass}
                  />
                </Field>
                <Field label="Plural">
                  <input required value={level.plural} onChange={(e) => setLevel(i, { plural: e.target.value })} className={inputClass} />
                </Field>
                <Field label="Clave" hint={i < lockedLevels ? 'En uso: fija.' : undefined}>
                  <input
                    required
                    disabled={i < lockedLevels}
                    pattern="[a-z][a-z0-9_]{0,19}"
                    value={level.kind}
                    onChange={(e) => setLevel(i, { kind: e.target.value })}
                    className={inputClass}
                  />
                </Field>
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={level.numbered} onChange={(e) => setLevel(i, { numbered: e.target.checked })} /> Numerado
                </label>
                <fieldset className="text-sm sm:col-span-2">
                  <legend className="font-medium">Recursos que acepta</legend>
                  {(Object.keys(SOURCE_KIND_LABELS) as SourceKind[]).map((k) => (
                    <label key={k} className="mr-3 inline-flex items-center gap-1">
                      <input type="checkbox" checked={level.sources?.includes(k) ?? false} onChange={() => setLevel(i, { sources: toggle(level.sources, k) })} />
                      {SOURCE_KIND_LABELS[k]}
                    </label>
                  ))}
                </fieldset>
                <Field label="Tarea al cargar">
                  <select
                    value={level.tasks?.[0] ?? ''}
                    onChange={(e) => setLevel(i, { tasks: e.target.value ? [e.target.value] : [] })}
                    className={inputClass}
                  >
                    <option value="">Ninguna</option>
                    {TEMPLATE_TASKS.map((t) => (
                      <option key={t} value={t}>
                        {JOB_TASK_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </Field>
                {i >= lockedLevels && form.levels.length > 1 && (
                  <button
                    type="button"
                    className={`${dangerButton} self-end`}
                    onClick={() => setForm((f) => ({ ...f, levels: f.levels.filter((_, j) => j !== i) }))}
                  >
                    Quitar nivel
                  </button>
                )}
              </div>
            ))}
          </div>
          {form.levels.length < 4 && (
            <button
              type="button"
              className={`${secondaryButton} mt-3`}
              onClick={() => setForm((f) => ({ ...f, levels: [...f.levels, { kind: '', label: '', plural: '', numbered: true, sources: [], tasks: [] }] }))}
            >
              + Agregar nivel
            </button>
          )}
        </section>

        <section>
          <h3 className="mb-2 font-semibold">Campos de la ficha</h3>
          <p className="mb-2 text-xs text-slate-500">Título, estado, inicio y repositorio ya los tiene todo material.</p>
          <div className="space-y-2">
            {form.fields.map((field, i) => (
              <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_8rem_auto_auto]">
                <Field label="Nombre">
                  <input
                    required
                    value={field.label}
                    onChange={(e) => setFieldDef(i, { label: e.target.value, ...(field.key ? {} : { key: '' }) })}
                    className={inputClass}
                  />
                </Field>
                <Field label="Clave">
                  <input
                    required
                    pattern="[a-z][a-zA-Z0-9]{0,39}"
                    value={field.key}
                    onChange={(e) => setFieldDef(i, { key: e.target.value })}
                    className={inputClass}
                    placeholder="isbn"
                  />
                </Field>
                <Field label="Tipo">
                  <select value={field.type} onChange={(e) => setFieldDef(i, { type: e.target.value as FieldType })} className={inputClass}>
                    {(Object.keys(FIELD_TYPE_LABELS) as FieldType[]).map((t) => (
                      <option key={t} value={t}>
                        {FIELD_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="flex items-center gap-1 pb-2 text-sm">
                  <input type="checkbox" checked={field.required ?? false} onChange={(e) => setFieldDef(i, { required: e.target.checked })} /> Obligatorio
                </label>
                <button type="button" className={smallButton} onClick={() => setForm((f) => ({ ...f, fields: f.fields.filter((_, j) => j !== i) }))}>
                  ✕
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={`${secondaryButton} mt-3`}
            onClick={() => setForm((f) => ({ ...f, fields: [...f.fields, { key: '', label: '', type: 'text' }] }))}
          >
            + Agregar campo
          </button>
        </section>

        <span className="flex gap-2">
          <button type="submit" className={primaryButton}>
            Guardar plantilla
          </button>
          <button type="button" className={secondaryButton} onClick={onCancel}>
            Cancelar
          </button>
        </span>
        {error && <Notice kind="error">{error}</Notice>}
      </form>
    </Card>
  )
}
