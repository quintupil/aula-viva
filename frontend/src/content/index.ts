/**
 * Catálogo Categoría → Cuaderno → Material, desde GET /api/catalog (fase 2.5, D8). Un
 * material conserva la forma del «curso» de la fase 1 (`Course`), así sus páginas no cambian.
 * Para cargar los .md en la base: scripts/migrar-contenido.ts.
 *
 * Las «plataformas» se derivan de las plantillas (Curso de Udemy, Libro...): agrupan los
 * materiales de una plantilla por categoría. El roadmap (D9) es una lista de materiales de
 * cualquier plantilla, cada uno en su cuaderno.
 *
 * El catálogo vive en este módulo: `CatalogGate` lo carga antes de mostrar las páginas y
 * `reloadCatalog()` lo vuelve a pedir después de un cambio. Los componentes que deben
 * repintarse con esa recarga usan `useCatalogVersion()`.
 */
import { useSyncExternalStore } from 'react'
import { request } from '../auth/api'
import type { TemplateView } from '../studio/api'
import type { Chapter, RoadmapItem } from './parse'

export type { RoadmapItem }

/** Fila del roadmap guardada: `id` es el del material y la identifica al editar o borrar. */
export interface RoadmapEntry extends RoadmapItem {
  id: string
  templateKey: string
  notebookId: string
  notebookSlug: string
  notebookTitle: string
}

/** Material planificado de un cuaderno: aún sin código ni estructura. */
export interface PlannedMaterial {
  id: string
  title: string
  shortTitle: string
  templateKey: string
  url: string | null
  priority: string
}

export interface Section {
  slug: string
  number: number
  title: string
  chapters: Chapter[]
}

export interface Module {
  slug: string
  number: number
  title: string
  markdown: string
  /** Nodo del capítulo: abre su detalle (`GET /api/nodes/:id`) para editar y tomar notas. */
  nodeId: string | null
}

/** Capítulo que todavía no tiene texto: su página permite escribirlo (D14). */
export interface BlankChapter {
  slug: string
  number: number
  title: string
  nodeId: string
}

/** Archivo libre de `notas/` (apuntes personales del curso) o laboratorio. */
export interface Note {
  slug: string
  number: number
  title: string
  markdown: string
}

/** Un material (curso, libro...) con la forma del curso de la fase 1. */
export interface Course {
  /** Código del material (`UD-002-x`): lo identifica en las rutas. */
  id: string
  /** Id del material en la base: lo usan las pantallas de edición. */
  materialId: string
  notebookId: string
  notebookSlug: string
  /** Clave de la plantilla (`udemy`, `book`...): primer segmento de la ruta. */
  platformSlug: string
  /** Categoría del cuaderno ('' si no tiene). */
  categorySlug: string
  title: string
  status: string
  startDate: string
  repoUrl: string | null
  /** Campos de la plantilla con valor (`URL del curso en Udemy`, `Instructor`...). */
  fields: { label: string; type: string; value: string }[]
  sections: Section[]
  modules: Module[]
  blanks: BlankChapter[]
  notes: Note[]
  /** Laboratorios del material (D14); los de cada capítulo vienen en su detalle. */
  labs: Note[]
}

export interface Category {
  slug: string
  platformSlug: string
  name: string
  courses: Course[]
}

/** El tema que se estudia: agrupa materiales de cualquier plantilla. */
export interface Notebook {
  id: string
  slug: string
  title: string
  description: string | null
  categorySlug: string | null
  materials: Course[]
  planned: PlannedMaterial[]
}

/** Materiales de una plantilla agrupados por categoría (las páginas `/cursos/:plataforma`). */
export interface Platform {
  slug: string
  name: string
  icon: string | null
  categories: Category[]
}

// ─── Respuesta de GET /api/catalog (números null = slug sin número) ───────────

type WithNullNumber<T extends { number: number }> = Omit<T, 'number'> & { number: number | null }
interface CourseResponse extends Omit<Course, 'sections' | 'modules' | 'blanks' | 'notes' | 'labs'> {
  sections: WithNullNumber<Section>[]
  modules: WithNullNumber<Module>[]
  blanks: WithNullNumber<BlankChapter>[]
  notes: WithNullNumber<Note>[]
  labs: WithNullNumber<Note>[]
}
interface CatalogResponse {
  categories: { slug: string; name: string }[]
  notebooks: (Omit<Notebook, 'materials'> & { materials: CourseResponse[] })[]
  templates: TemplateView[]
  roadmap: RoadmapEntry[]
}

/** Plantilla principal: su página `/cursos/udemy` muestra todas las categorías. */
const MAIN_PLATFORM = 'udemy'

/** Como leadingNumber de parse.ts: sin número, va al final. */
const withNumber = <T extends { number: number | null }>(item: T) => ({
  ...item,
  number: item.number ?? Number.POSITIVE_INFINITY,
})

const byNumber = <T extends { number: number; slug: string }>(a: T, b: T) =>
  a.number - b.number || a.slug.localeCompare(b.slug)

const toNotes = (docs: WithNullNumber<Note>[]): Note[] =>
  docs.map(withNumber).sort((a, b) => a.number - b.number || a.title.localeCompare(b.title, 'es'))

/**
 * Mismo orden que cuando el catálogo se armaba con los .md. La API entrega los nodos del primer nivel
 * como secciones; en una plantilla de un solo nivel («Material libre») esos nodos son los capítulos,
 * que ya vienen en `modules` o `blanks`.
 */
const toCourse = (c: CourseResponse): Course => ({
  ...c,
  sections: findTemplate(c.platformSlug)?.levels.length === 1 ? [] : c.sections.map(withNumber).sort(byNumber),
  modules: c.modules.map(withNumber).sort(byNumber),
  blanks: c.blanks.map(withNumber).sort(byNumber),
  notes: toNotes(c.notes),
  labs: toNotes(c.labs),
})

// ─── Estado del catálogo ──────────────────────────────────────────────────────

// Enlaces vivos de ES modules: quien importa `platforms`, `catalog`... ve el valor actual.
export let platforms: Platform[] = []
/** Todas las categorías de todas las plataformas. */
export let catalog: Category[] = []
/** Categorías del usuario (también las que no tienen cuadernos). */
export let categories: { slug: string; name: string }[] = []
export let notebooks: Notebook[] = []
export let templates: TemplateView[] = []
/** Materiales por estudiar, de cualquier plantilla (en el orden guardado). */
export let roadmap: RoadmapEntry[] = []

let version = 0
const listeners = new Set<() => void>()

export async function reloadCatalog(): Promise<void> {
  const response = await request<CatalogResponse>('/catalog')
  categories = [...response.categories].sort((a, b) => a.slug.localeCompare(b.slug))
  templates = response.templates
  roadmap = response.roadmap
  notebooks = response.notebooks
    .map((n) => ({ ...n, materials: n.materials.map(toCourse) }))
    .sort((a, b) => a.title.localeCompare(b.title, 'es'))
  const materials = notebooks.flatMap((n) => n.materials)
  // Una plataforma por plantilla con materiales (la de Udemy siempre).
  platforms = templates
    .filter((t) => t.key === MAIN_PLATFORM || materials.some((c) => c.platformSlug === t.key))
    .map((t) => {
      const own = materials.filter((c) => c.platformSlug === t.key)
      const groups = [...categories, { slug: '', name: 'Sin categoría' }]
        .map((cat) => ({
          ...cat,
          platformSlug: t.key,
          courses: own.filter((c) => c.categorySlug === cat.slug).sort((a, b) => a.id.localeCompare(b.id)),
        }))
        // Udemy muestra todas sus categorías, como antes; las demás, solo las que tienen materiales.
        .filter((cat) => cat.courses.length > 0 || (t.key === MAIN_PLATFORM && cat.slug !== ''))
      return {
        slug: t.key,
        name: t.key === MAIN_PLATFORM ? 'Udemy' : t.name,
        icon: t.icon,
        categories: groups,
      }
    })
  catalog = platforms.flatMap((p) => p.categories)
  version++
  for (const listener of listeners) listener()
}

/** Vacía el catálogo (al cerrar sesión, para que otro usuario no vea el anterior). */
export function clearCatalog(): void {
  platforms = []
  catalog = []
  categories = []
  notebooks = []
  templates = []
  roadmap = []
  version++
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Número que cambia con cada carga del catálogo: suscribe el componente a las recargas. */
export const useCatalogVersion = (): number => useSyncExternalStore(subscribe, () => version)

export const findCourse = (id: string | undefined): Course | undefined =>
  notebooks.flatMap((n) => n.materials).find((c) => c.id === id)

export const findNotebook = (slug: string | undefined): Notebook | undefined => notebooks.find((n) => n.slug === slug)

export const notebookOf = (course: Course): Notebook | undefined => notebooks.find((n) => n.id === course.notebookId)

export const findTemplate = (key: string | undefined): TemplateView | undefined => templates.find((t) => t.key === key)

/** URL de un cuaderno: `/cuadernos/aws`. */
export const notebookPath = (notebook: { slug: string }): string => `/cuadernos/${notebook.slug}`

export const categoryName = (slug: string | null): string =>
  slug ? (categories.find((c) => c.slug === slug)?.name ?? slug) : 'Sin categoría'

/** Curso dentro de una plataforma (null si el curso no existe o es de otra plataforma). */
export const findCourseIn = (platformSlug: string | undefined, id: string | undefined): Course | undefined => {
  const course = findCourse(id)
  return course && course.platformSlug === platformSlug ? course : undefined
}

/** URL base de una plataforma: `/cursos/udemy`. */
export const platformPath = (platformSlug: string): string => `/cursos/${platformSlug}`

/** URL base de un curso: `/cursos/udemy/UD-002-x`. Secciones, módulos y notas cuelgan de aquí. */
export const coursePath = (course: Course): string => `${platformPath(course.platformSlug)}/${course.id}`

/** URL del roadmap (`?cuaderno=<id>` abre el formulario con ese cuaderno elegido). */
export const ROADMAP_PATH = '/roadmap'

export const findPlatform = (slug: string | undefined): Platform | undefined =>
  platforms.find((p) => p.slug === slug)

export const findCategory = (course: Course): Category | undefined =>
  catalog.find((c) => c.platformSlug === course.platformSlug && c.slug === course.categorySlug)

/** Cuadernos agrupados por categoría, en el orden del menú (los sin categoría al final). */
export const notebooksByCategory = (): { slug: string; name: string; notebooks: Notebook[] }[] =>
  [...categories, { slug: '', name: 'Sin categoría' }]
    .map((cat) => ({ ...cat, notebooks: notebooks.filter((n) => (n.categorySlug ?? '') === cat.slug) }))
    .filter((cat) => cat.notebooks.length > 0)

/** Sección que enlaza un módulo (null si no figura en ninguna). */
export const sectionOfModule = (course: Course, moduleSlug: string): Section | null =>
  course.sections.find((s) => s.chapters.some((ch) => ch.moduleSlug === moduleSlug)) ?? null

/** Capítulos con página que no están en ninguna sección, en orden de lectura. */
export const looseChapters = (course: Course): (Module | BlankChapter)[] =>
  [...course.modules, ...course.blanks].filter((c) => !sectionOfModule(course, c.slug)).sort(byNumber)
