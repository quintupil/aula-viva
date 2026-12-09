import {
  categoryName,
  type Chapter,
  headingTitle,
  type IndexRow,
  leadingNumber,
  parseChapters,
  parseIndex,
  parseRoadmap,
  type RoadmapItem,
} from './parse'

export type { RoadmapItem }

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
}

/** Archivo libre de `notas/` (apuntes personales del curso). */
export interface Note {
  slug: string
  number: number
  title: string
  markdown: string
}

export interface Course {
  id: string
  platformSlug: string
  categorySlug: string
  title: string
  status: string
  startDate: string
  repoUrl: string | null
  sections: Section[]
  modules: Module[]
  notes: Note[]
}

export interface Category {
  slug: string
  platformSlug: string
  name: string
  courses: Course[]
}

/** Origen de los cursos (Udemy, libros, otras plataformas...). Nivel superior del menú. */
export interface Platform {
  slug: string
  name: string
  categories: Category[]
  /** Cursos por hacer, desde `_roadmap.md` de la raíz de la plataforma. */
  roadmap: RoadmapItem[]
}

type Files = Record<string, string>

interface Source {
  slug: string
  name: string
  indexFiles: Files
  sectionFiles: Files
  moduleFiles: Files
  noteFiles: Files
  roadmapFiles: Files
}

// Cada plataforma declara sus globs (import.meta.glob solo acepta literales, también en las opciones).
// Las rutas son relativas a este archivo: ../../../../ es la raíz de las notas de Udemy (01-udemy-v1).
// Se resuelven al compilar; en desarrollo Vite recarga al crear o editar un .md.
// Para agregar otra plataforma (p. ej. libros en ../../../../../02-libros-v1), suma una entrada aquí.
const sources: Source[] = [
  {
    slug: 'udemy',
    name: 'Udemy',
    indexFiles: import.meta.glob<string>('../../../../[0-9][0-9]-*/_index.md', { eager: true, query: '?raw', import: 'default' }),
    sectionFiles: import.meta.glob<string>('../../../../[0-9][0-9]-*/*/secciones/*.md', { eager: true, query: '?raw', import: 'default' }),
    moduleFiles: import.meta.glob<string>('../../../../[0-9][0-9]-*/*/modulos/*.md', { eager: true, query: '?raw', import: 'default' }),
    noteFiles: import.meta.glob<string>('../../../../[0-9][0-9]-*/*/notas/*.md', { eager: true, query: '?raw', import: 'default' }),
    roadmapFiles: import.meta.glob<string>('../../../../_roadmap.md', { eager: true, query: '?raw', import: 'default' }),
  },
]

const COURSE_FILE = /\/(\d\d-[^/]+)\/([^/]+)\/(secciones|modulos|notas)\/([^/]+)\.md$/
const CATEGORY_INDEX = /\/(\d\d-[^/]+)\/_index\.md$/

const byNumber = <T extends { number: number; slug: string }>(a: T, b: T) =>
  a.number - b.number || a.slug.localeCompare(b.slug)

function buildPlatform(source: Source): Platform {
  const categories = new Map<string, Category>()
  const courses = new Map<string, Course>()

  const category = (slug: string) => {
    let found = categories.get(slug)
    if (!found) {
      found = { slug, platformSlug: source.slug, name: categoryName(slug), courses: [] }
      categories.set(slug, found)
    }
    return found
  }

  const course = (categorySlug: string, id: string, row?: IndexRow) => {
    let found = courses.get(id)
    if (!found) {
      found = {
        id,
        platformSlug: source.slug,
        categorySlug,
        title: row?.title ?? id,
        status: row?.status ?? '',
        startDate: row?.startDate ?? '',
        repoUrl: row?.repoUrl ?? null,
        sections: [],
        modules: [],
        notes: [],
      }
      courses.set(id, found)
      category(categorySlug).courses.push(found)
    }
    return found
  }

  // 1. Fichas desde los _index.md de cada categoría.
  for (const [path, markdown] of Object.entries(source.indexFiles)) {
    const match = CATEGORY_INDEX.exec(path)
    if (!match) continue
    category(match[1])
    for (const row of parseIndex(markdown)) course(match[1], row.id, row)
  }

  // 2. Secciones, módulos y notas; un curso con contenido pero sin fila en el índice también aparece.
  const courseFiles = function* (files: Files) {
    for (const [path, markdown] of Object.entries(files)) {
      const match = COURSE_FILE.exec(path)
      if (match) yield { categorySlug: match[1], courseId: match[2], slug: match[4], markdown }
    }
  }
  for (const { categorySlug, courseId, slug, markdown } of courseFiles(source.sectionFiles)) {
    course(categorySlug, courseId).sections.push({
      slug,
      number: leadingNumber(slug),
      title: headingTitle(markdown, 'Sección') ?? slug,
      chapters: parseChapters(markdown),
    })
  }
  for (const { categorySlug, courseId, slug, markdown } of courseFiles(source.moduleFiles)) {
    course(categorySlug, courseId).modules.push({
      slug,
      number: leadingNumber(slug),
      title: headingTitle(markdown, 'Capítulo') ?? slug,
      markdown,
    })
  }
  for (const { categorySlug, courseId, slug, markdown } of courseFiles(source.noteFiles)) {
    course(categorySlug, courseId).notes.push({
      slug,
      number: leadingNumber(slug),
      title: firstHeading(markdown) ?? slug,
      markdown,
    })
  }

  for (const c of courses.values()) {
    c.sections.sort(byNumber)
    c.modules.sort(byNumber)
    c.notes.sort((a, b) => a.number - b.number || a.title.localeCompare(b.title, 'es'))
  }
  return {
    slug: source.slug,
    name: source.name,
    roadmap: Object.values(source.roadmapFiles).flatMap(parseRoadmap),
    categories: [...categories.values()]
      .map((cat) => ({ ...cat, courses: cat.courses.sort((a, b) => a.id.localeCompare(b.id)) }))
      .sort((a, b) => a.slug.localeCompare(b.slug)),
  }
}

/** Texto del primer `# ` de un archivo libre (las notas no siguen el formato de capítulo). */
const firstHeading = (markdown: string): string | null =>
  markdown
    .split(/\r?\n/)
    .find((line) => /^#\s+/.test(line))
    ?.replace(/^#\s+/, '')
    .trim() || null

export const platforms: Platform[] = sources.map(buildPlatform)

/** Todas las categorías de todas las plataformas. */
export const catalog: Category[] = platforms.flatMap((p) => p.categories)

export const findCourse = (id: string | undefined): Course | undefined =>
  catalog.flatMap((cat) => cat.courses).find((c) => c.id === id)

/** Curso dentro de una plataforma (null si el curso no existe o es de otra plataforma). */
export const findCourseIn = (platformSlug: string | undefined, id: string | undefined): Course | undefined => {
  const course = findCourse(id)
  return course && course.platformSlug === platformSlug ? course : undefined
}

/** URL base de una plataforma: `/cursos/udemy`. */
export const platformPath = (platformSlug: string): string => `/cursos/${platformSlug}`

/** URL base de un curso: `/cursos/udemy/UD-002-x`. Secciones, módulos y notas cuelgan de aquí. */
export const coursePath = (course: Course): string => `${platformPath(course.platformSlug)}/${course.id}`

/** URL del roadmap de una plataforma: `/cursos/udemy/roadmap`. */
export const roadmapPath = (platformSlug: string): string => `${platformPath(platformSlug)}/roadmap`

export const findPlatform = (slug: string | undefined): Platform | undefined =>
  platforms.find((p) => p.slug === slug)

export const findCategory = (course: Course): Category | undefined =>
  catalog.find((c) => c.platformSlug === course.platformSlug && c.slug === course.categorySlug)

/** Sección que enlaza un módulo (null si no figura en ninguna). */
export const sectionOfModule = (course: Course, moduleSlug: string): Section | null =>
  course.sections.find((s) => s.chapters.some((ch) => ch.moduleSlug === moduleSlug)) ?? null
