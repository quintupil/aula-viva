import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Markdown } from '../components/Markdown'
import { BookStudyGuide } from './studio/BookStudyGuide'
import { MaterialAttachments } from './studio/ChapterAttachments'
import { MaterialReadingSummary } from './studio/ChapterReading'
import { ChapterWorkspace } from './studio/ChapterWorkspace'
import { BackLink, Breadcrumbs, Card, EmptyState, NotFound, StatusBadge } from '../components/ui'
import {
  categoryName,
  type Course,
  coursePath,
  findCourse,
  findCourseIn,
  findPlatform,
  findTemplate,
  looseChapters,
  type Notebook,
  notebookOf,
  notebookPath,
  notebooksByCategory,
  platformPath,
  type Platform,
  sectionOfModule,
  reloadCatalog,
  useCatalogVersion,
} from '../content'
import { errorMessage } from '../studio/api'
import { materialDocs, PERSONAL, type PersonalKind } from '../studio/personal'
import { dangerButton, Notice } from '../studio/ui'

const templateNameOf = (course: Course) => findTemplate(course.platformSlug)?.name ?? course.platformSlug

/** Migas comunes: Inicio › Cuaderno › Material (el material enlaza a su ficha si se indica). */
const courseCrumbs = (course: Course, linkCourse = true) => {
  const notebook = notebookOf(course)
  return [
    { label: 'Inicio', to: '/' },
    ...(notebook ? [{ label: notebook.title, to: notebookPath(notebook) }] : []),
    linkCourse ? { label: course.title, to: `${coursePath(course)}` } : { label: course.title },
  ]
}

const primaryLink = 'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700'
const secondaryLink =
  'rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'

/** Tarjeta de un cuaderno en el inicio: sus materiales con el ícono de su plantilla. */
function NotebookCard({ notebook }: { notebook: Notebook }) {
  return (
    <Card className="h-full p-5">
      <Link to={notebookPath(notebook)} className="font-semibold hover:text-indigo-600 dark:hover:text-indigo-400">
        📓 {notebook.title}
      </Link>
      {notebook.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{notebook.description}</p>}
      {notebook.materials.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">
          {notebook.planned.length > 0 ? `${notebook.planned.length} planificado(s) en el roadmap.` : 'Sin materiales todavía.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {notebook.materials.map((course) => (
            <li key={course.id} className="flex items-center justify-between gap-2 text-sm">
              <Link to={coursePath(course)} className="truncate hover:text-indigo-600 hover:underline dark:hover:text-indigo-400" title={course.title}>
                {findTemplate(course.platformSlug)?.icon ?? '•'} {course.title}
              </Link>
              <StatusBadge status={course.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function CourseCard({ course }: { course: Course }) {
  return (
    <Link to={`${coursePath(course)}`} className="group block">
      <Card className="h-full p-5 transition group-hover:border-indigo-300 group-hover:shadow-md dark:group-hover:border-indigo-700">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
            {course.title}
          </h3>
          <StatusBadge status={course.status} />
        </div>
        <p className="mt-1 font-mono text-xs text-slate-500">{course.id}</p>
        <dl className="mt-4 flex gap-6 text-sm text-slate-600 dark:text-slate-400">
          <div>
            <dt className="text-xs text-slate-400">Secciones</dt>
            <dd className="font-medium">{course.sections.length}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Capítulos</dt>
            <dd className="font-medium">{course.modules.length}</dd>
          </div>
          {course.startDate && (
            <div>
              <dt className="text-xs text-slate-400">Inicio</dt>
              <dd className="font-medium">{course.startDate}</dd>
            </div>
          )}
        </dl>
      </Card>
    </Link>
  )
}

function PlatformCategories({ platform, headingLevel }: { platform: Platform; headingLevel: 'h2' | 'h3' }) {
  const Heading = headingLevel
  return (
    <div className="space-y-8">
      {platform.categories.map((category) => (
        <section key={category.slug} aria-labelledby={`cat-${platform.slug}-${category.slug}`}>
          <Heading id={`cat-${platform.slug}-${category.slug}`} className="mb-4 text-lg font-semibold">
            {category.name}
          </Heading>
          {category.courses.length === 0 ? (
            <EmptyState>Aún no hay cuadernos en esta categoría.</EmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {category.courses.map((course) => (
                <CourseCard key={course.id} course={course} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}

export function HomePage() {
  useCatalogVersion()
  const groups = notebooksByCategory()
  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mis cuadernos</h1>
          <p className="mt-1 text-slate-500 dark:text-slate-400">
            Cada cuaderno es un tema y agrupa sus materiales: cursos, libros, documentación.
          </p>
        </div>
        <span className="flex flex-wrap gap-2">
          <Link to="/cuadernos/nuevo" className={secondaryLink}>
            + Nuevo cuaderno
          </Link>
          <Link to={`${platformPath('udemy')}/nuevo`} className={primaryLink}>
            + Nuevo curso de Udemy
          </Link>
        </span>
      </header>
      {groups.length === 0 ? (
        <EmptyState>Aún no tienes cuadernos. Crea uno o agrega un curso de Udemy.</EmptyState>
      ) : (
        groups.map((category) => (
          <section key={category.slug} aria-labelledby={`cat-${category.slug || 'sin'}`}>
            <h2 id={`cat-${category.slug || 'sin'}`} className="mb-4 text-lg font-semibold">
              {category.name}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {category.notebooks.map((notebook) => (
                <NotebookCard key={notebook.id} notebook={notebook} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}

export function PlatformPage() {
  const { plataformaId } = useParams()
  const platform = findPlatform(plataformaId)
  if (!platform) {
    // URL antigua `/cursos/<ID>` (antes de agregar la plataforma a la ruta): redirige a la nueva.
    const legacy = findCourse(plataformaId)
    return legacy ? <Navigate to={coursePath(legacy)} replace /> : <NotFound what="Plataforma" />
  }

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: platform.name }]} />
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{platform.name}</h1>
        <Link to={`${platformPath(platform.slug)}/nuevo`} className={primaryLink}>
          + Nuevo {platform.slug === 'udemy' ? 'curso de Udemy' : (findTemplate(platform.slug)?.name.toLowerCase() ?? 'material')}
        </Link>
      </div>
      <PlatformCategories platform={platform} headingLevel="h2" />
    </div>
  )
}

const toolbarButton = 'rounded-md px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-60 dark:hover:bg-slate-800'

/** Secciones del material como acordeón: cada una muestra u oculta sus capítulos. */
function CourseSections({ course }: { course: Course }) {
  const [openSlugs, setOpenSlugs] = useState<Set<string>>(() => new Set())
  const all = course.sections.map((s) => s.slug)
  const allOpen = all.every((slug) => openSlugs.has(slug))
  const toggle = (slug: string) =>
    setOpenSlugs((prev) => {
      const next = new Set(prev)
      if (!next.delete(slug)) next.add(slug)
      return next
    })

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Secciones</h2>
        <span className="flex gap-2">
          <button type="button" className={toolbarButton} disabled={allOpen} onClick={() => setOpenSlugs(new Set(all))}>
            ⊞ Expandir todo
          </button>
          <button type="button" className={toolbarButton} disabled={openSlugs.size === 0} onClick={() => setOpenSlugs(new Set())}>
            ⊟ Contraer todo
          </button>
        </span>
      </div>
      <div className="space-y-4">
        {course.sections.map((section) => {
          const open = openSlugs.has(section.slug)
          const count = section.chapters.length
          return (
            <Card key={section.slug} className="p-5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-expanded={open}
                  title={open ? 'Ocultar los capítulos' : 'Mostrar los capítulos'}
                  onClick={() => toggle(section.slug)}
                  className="shrink-0 rounded px-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
                    {'\u25B6\uFE0E'}
                  </span>
                </button>
                <Link
                  to={`${coursePath(course)}/secciones/${section.slug}`}
                  className="min-w-0 flex-1 font-semibold hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  Sección {section.number}: {section.title}
                </Link>
                <button type="button" onClick={() => toggle(section.slug)} className="shrink-0 text-xs text-slate-400 hover:underline">
                  {count} {count === 1 ? 'capítulo' : 'capítulos'}
                </button>
              </div>
              {open && (
                <ul className="mt-3 space-y-1 text-sm">
                  {section.chapters.map((chapter) => (
                    <li key={chapter.moduleSlug}>
                      <Link
                        to={`${coursePath(course)}/modulos/${chapter.moduleSlug}`}
                        className="text-slate-600 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
                      >
                        <span className="inline-block w-8 text-slate-400">{chapter.number}.</span>
                        {chapter.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )
        })}
      </div>
    </>
  )
}

/**
 * Capítulos que no cuelgan de una sección: los de una plantilla de un solo nivel («Temas» en
 * «Material libre») y los sueltos de un libro (glosario, índice).
 */
function LooseChapters({ course }: { course: Course }) {
  const chapters = looseChapters(course)
  if (chapters.length === 0) return null
  const withText = new Set(course.modules.map((m) => m.slug))
  const leaf = findTemplate(course.platformSlug)?.levels.at(-1)?.plural ?? 'Capítulos'
  return (
    <section className={course.sections.length > 0 ? 'mt-8' : ''}>
      <h2 className="mb-4 text-lg font-semibold">{course.sections.length > 0 ? `${leaf} sin sección` : leaf}</h2>
      <ol className="space-y-2">
        {chapters.map((chapter) => (
          <li key={chapter.slug}>
            <Link to={`${coursePath(course)}/modulos/${chapter.slug}`} className="group block">
              <Card className="flex items-center gap-4 p-4 transition group-hover:border-indigo-300 dark:group-hover:border-indigo-700">
                {Number.isFinite(chapter.number) && <span className="w-8 shrink-0 text-sm text-slate-400">{chapter.number}.</span>}
                <span className="font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400">{chapter.title}</span>
                {!withText.has(chapter.slug) && <span className="ml-auto shrink-0 text-xs text-slate-500">Sin texto · ✍️ Escribir</span>}
              </Card>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Notas o laboratorios del material: la lista y el botón para escribir otro. */
function CourseDocs({ course, kind }: { course: Course; kind: PersonalKind }) {
  const text = PERSONAL[kind]
  const docs = text.of(course)
  const base = `${coursePath(course)}/${text.segment}`
  return (
    <section className="mb-10">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{text.title}</h2>
        <Link to={`${base}/${text.newSegment}`} className={secondaryLink}>
          {text.create}
        </Link>
      </div>
      {docs.length === 0 ? (
        <p className="text-sm text-slate-500">{text.empty}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {docs.map((doc) => (
            <Link key={doc.slug} to={`${base}/${doc.slug}`} className="group block">
              <Card className="p-4 transition group-hover:border-indigo-300 dark:group-hover:border-indigo-700">
                <span className="font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                  {text.icon} {doc.title}
                </span>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

export function CoursePage() {
  useCatalogVersion()
  const { plataformaId, cursoId } = useParams()
  const course = findCourseIn(plataformaId, cursoId)
  if (!course) return <NotFound what="Material" />
  const notebook = notebookOf(course)

  return (
    <div>
      <Breadcrumbs items={courseCrumbs(course, false)} />
      <header className="mb-8">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{course.title}</h1>
          <StatusBadge status={course.status} />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            {findTemplate(course.platformSlug)?.icon} {templateNameOf(course)}
          </span>
          {notebook && (
            <Link to={notebookPath(notebook)} className="text-indigo-600 hover:underline dark:text-indigo-400">
              📓 {notebook.title}
            </Link>
          )}
          <span className="font-mono">{course.id}</span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to={`${coursePath(course)}/estructura`} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
            Estructura y transcripciones
          </Link>
          {findTemplate(course.platformSlug)?.levels.some((l) => l.sources?.includes('pdf')) && (
            <Link to={`${coursePath(course)}/libro`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
              📕 Libro en PDF
            </Link>
          )}
          {findTemplate(course.platformSlug)?.levels.some((l) => l.sources?.length) && (
            <Link to={`${coursePath(course)}/pruebas`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
              🎯 Pruebas
            </Link>
          )}
          <Link to={`${coursePath(course)}/editar`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
            Editar material
          </Link>
          <Link to={`/tareas?material=${course.materialId}`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
            📋 Agregar a tareas
          </Link>
        </div>
      </header>

      <MaterialReadingSummary key={course.materialId} materialId={course.materialId} />

      {findTemplate(course.platformSlug)?.levels.some((l) => l.sources?.includes('pdf')) && (
        <BookStudyGuide key={course.materialId} materialId={course.materialId} courseId={course.id} bookLink={`${coursePath(course)}/libro`} />
      )}

      <Card className="mb-10 overflow-hidden">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {[
              ['Plantilla', templateNameOf(course)],
              ['Cuaderno', notebook?.title ?? '—'],
              ['Categoría', categoryName(course.categorySlug || null)],
              ['Estado', course.status || '—'],
              ['Inicio', course.startDate || '—'],
              ['Secciones', String(course.sections.length)],
              ['Capítulos', String(course.modules.length)],
              ['Notas', String(course.notes.length)],
              ['Laboratorios', String(course.labs.length)],
            ].map(([label, value]) => (
              <tr key={label}>
                <th className="w-40 bg-slate-50 px-4 py-2.5 text-left font-medium text-slate-500 dark:bg-slate-800/50">
                  {label}
                </th>
                <td className="px-4 py-2.5">{value}</td>
              </tr>
            ))}
            {(course.fields ?? []).map((field) => (
              <tr key={field.label}>
                <th className="bg-slate-50 px-4 py-2.5 text-left font-medium text-slate-500 dark:bg-slate-800/50">
                  {field.label}
                </th>
                <td className="px-4 py-2.5 break-all">
                  {field.type === 'url' ? (
                    <a href={field.value} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline dark:text-indigo-400">
                      {field.value} ↗
                    </a>
                  ) : (
                    field.value
                  )}
                </td>
              </tr>
            ))}
            {course.repoUrl && (
              <tr>
                <th className="bg-slate-50 px-4 py-2.5 text-left font-medium text-slate-500 dark:bg-slate-800/50">
                  Código
                </th>
                <td className="px-4 py-2.5">
                  <a href={course.repoUrl} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline dark:text-indigo-400">
                    Ver repositorio ↗
                  </a>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <CourseDocs course={course} kind="note" />
      <CourseDocs course={course} kind="lab" />

      {course.sections.length > 0 && <CourseSections course={course} />}
      <LooseChapters course={course} />
      {course.sections.length === 0 && looseChapters(course).length === 0 && (
        <>
          <h2 className="mb-4 text-lg font-semibold">Contenido</h2>
          <EmptyState>Este material todavía no tiene contenido. Agrégalo en «Estructura y transcripciones».</EmptyState>
        </>
      )}

      <div className="mt-10">
        <MaterialAttachments key={course.materialId} materialId={course.materialId} />
      </div>
    </div>
  )
}

export function SectionPage() {
  useCatalogVersion()
  const { plataformaId, cursoId, secId } = useParams()
  const course = findCourseIn(plataformaId, cursoId)
  const section = course?.sections.find((s) => s.slug === secId)
  // En una plantilla de un solo nivel no hay secciones: el enlace es el de un capítulo.
  if (course && !section && looseChapters(course).some((c) => c.slug === secId)) {
    return <Navigate to={`${coursePath(course)}/modulos/${secId}`} replace />
  }
  if (!course || !section) return <NotFound what="Sección" up={course ? { to: coursePath(course), label: `Ir a ${course.title}` } : undefined} />

  const available = new Set(course.modules.map((m) => m.slug))
  const blanks = new Set(course.blanks.map((b) => b.slug))

  return (
    <div>
      <Breadcrumbs
        items={[...courseCrumbs(course), { label: `Sección ${section.number}` }]}
      />
      <BackLink to={coursePath(course)} label="Volver al material" className="mb-4" />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">
          Sección {section.number}: {section.title}
        </h1>
        {section.chapters.length > 0 && (
          <Link to={`/tareas?material=${course.materialId}&seccion=${encodeURIComponent(section.slug)}`} className="text-sm text-indigo-600 hover:underline dark:text-indigo-400">
            📋 Agregar la sección a tareas
          </Link>
        )}
      </div>
      {section.chapters.length === 0 ? (
        <EmptyState>Esta sección todavía no tiene capítulos.</EmptyState>
      ) : (
        <ol className="space-y-2">
          {section.chapters.map((chapter) => (
            <li key={chapter.moduleSlug}>
              {available.has(chapter.moduleSlug) || blanks.has(chapter.moduleSlug) ? (
                <Link to={`${coursePath(course)}/modulos/${chapter.moduleSlug}`} className="group block">
                  <Card className="flex items-center gap-4 p-4 transition group-hover:border-indigo-300 dark:group-hover:border-indigo-700">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      {chapter.number}
                    </span>
                    <span className="font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                      {chapter.title}
                    </span>
                    {!available.has(chapter.moduleSlug) && (
                      <span className="ml-auto shrink-0 text-xs text-slate-500">Sin texto · ✍️ Escribir</span>
                    )}
                  </Card>
                </Link>
              ) : (
                <Card className="flex items-center gap-4 p-4 opacity-60">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm dark:bg-slate-800">
                    {chapter.number}
                  </span>
                  <span>{chapter.title} (sin síntesis)</span>
                </Card>
              )}
            </li>
          ))}
        </ol>
      )}
      <BackLink to={coursePath(course)} label="Volver al material" className="mt-8" />
    </div>
  )
}

export function ModulePage() {
  useCatalogVersion()
  const { plataformaId, cursoId, modId } = useParams()
  const course = findCourseIn(plataformaId, cursoId)
  // Orden de lectura: número de capítulo (el de Udemy es correlativo en todo el curso). Los que
  // todavía no tienen texto también tienen página, para escribirlos (D14).
  const order = [...(course?.modules ?? []), ...(course?.blanks ?? [])].sort((a, b) => a.number - b.number || a.slug.localeCompare(b.slug))
  const module = order.find((m) => m.slug === modId)
  if (!course || !module) return <NotFound what="Capítulo" up={course ? { to: coursePath(course), label: `Ir a ${course.title}` } : undefined} />

  const section = sectionOfModule(course, module.slug)
  const index = order.findIndex((m) => m.slug === module.slug)
  const prev = order[index - 1]
  const next = order[index + 1]

  return (
    <div>
      <Breadcrumbs
        items={[
          ...courseCrumbs(course),
          ...(section ? [{ label: `Sección ${section.number}`, to: `${coursePath(course)}/secciones/${section.slug}` }] : []),
          { label: `Capítulo ${module.number}` },
        ]}
      />
      {module.nodeId && (
        <p className="mb-3 text-right">
          <Link to={`/tareas?capitulo=${module.nodeId}`} className="text-sm text-indigo-600 hover:underline dark:text-indigo-400">
            📋 Agregar a tareas
          </Link>
        </p>
      )}
      {module.nodeId ? (
        <ChapterWorkspace key={module.nodeId} nodeId={module.nodeId} courseId={course.id} />
      ) : (
        <Card className="p-6 sm:p-10">
          <Markdown markdown={'markdown' in module ? module.markdown : ''} courseId={course.id} />
        </Card>
      )}
      <nav aria-label="Capítulos" className="mt-6 grid gap-4 sm:grid-cols-2">
        {prev ? (
          <Link to={`${coursePath(course)}/modulos/${prev.slug}`} className="group">
            <Card className="p-4 group-hover:border-indigo-300 dark:group-hover:border-indigo-700">
              <span className="text-xs text-slate-400">← Anterior</span>
              <span className="block font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                {prev.number}. {prev.title}
              </span>
            </Card>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link to={`${coursePath(course)}/modulos/${next.slug}`} className="group sm:text-right">
            <Card className="p-4 group-hover:border-indigo-300 dark:group-hover:border-indigo-700">
              <span className="text-xs text-slate-400">Siguiente →</span>
              <span className="block font-medium group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                {next.number}. {next.title}
              </span>
            </Card>
          </Link>
        )}
      </nav>
    </div>
  )
}

export function NotePage({ kind }: { kind: PersonalKind }) {
  useCatalogVersion()
  const { plataformaId, cursoId, notaId, labId } = useParams()
  const text = PERSONAL[kind]
  const course = findCourseIn(plataformaId, cursoId)
  const note = course && text.of(course).find((n) => n.slug === (notaId ?? labId))
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!course || !note) return <NotFound what={text.name} up={course ? { to: coursePath(course), label: `Ir a ${course.title}` } : undefined} />

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await materialDocs(kind).remove(course.materialId, note.slug)
      await reloadCatalog()
      navigate(coursePath(course))
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div>
      <Breadcrumbs items={[...courseCrumbs(course), { label: text.title }, { label: note.title }]} />
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        {confirmDelete ? (
          <>
            <span className="text-sm">¿Borrar «{note.title}»?</span>
            <button type="button" disabled={busy} className={dangerButton} onClick={() => void remove()}>
              Sí, borrar
            </button>
            <button type="button" className={secondaryLink} onClick={() => setConfirmDelete(false)}>
              No
            </button>
          </>
        ) : (
          <>
            <Link to={`${coursePath(course)}/${text.segment}/${note.slug}/editar`} className={secondaryLink}>
              Editar {text.one}
            </Link>
            <button type="button" className={dangerButton} onClick={() => setConfirmDelete(true)}>
              Borrar {text.one}
            </button>
          </>
        )}
      </div>
      {error && (
        <div className="mb-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <Card className="p-6 sm:p-10">
        <Markdown markdown={note.markdown} courseId={course.id} />
      </Card>
    </div>
  )
}

/** URLs antiguas `/cursos/<ID>/secciones|modulos|notas/...`: redirige a `/cursos/<plataforma>/<ID>/...`. */
export function LegacyCourseRedirect() {
  const { cursoId, '*': rest = '' } = useParams()
  const course = findCourse(cursoId)
  if (!course) return <NotFound what="Material" />
  return <Navigate to={`${coursePath(course)}/${rest}`} replace />
}
