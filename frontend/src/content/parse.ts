// Parsers puros del formato de las notas (ver procesar-capitulo/SKILL.md y nuevo-curso.ps1).

export interface IndexRow {
  id: string
  title: string
  status: string
  startDate: string
  repoUrl: string | null
}

export interface Chapter {
  number: number
  title: string
  moduleSlug: string
}

/** Número del prefijo `NN-` de un nombre de archivo o carpeta. */
export const leadingNumber = (slug: string): number => {
  const match = /^(\d+)/.exec(slug)
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY
}

/** `01-frontend` → `Frontend`, `03-IA` → `IA`. */
export const categoryName = (slug: string): string => {
  const rest = slug.replace(/^\d+-/, '').replace(/-/g, ' ')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim())

const linkParts = (cell: string) => /\[([^\]]*)\]\(([^)]*)\)/.exec(cell)

/**
 * Filas de la tabla de `_index.md`:
 * `| [UD-001-x](./UD-001-x/README.md) | Título | en curso | 2026-10-02 | [código](https://...) |`
 */
export const parseIndex = (markdown: string): IndexRow[] =>
  markdown
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith('|'))
    .map(cells)
    .filter((row) => row.length >= 4 && !/^-+$/.test(row[0]) && row[0] !== 'ID')
    .map(([idCell, title, status, startDate, repoCell = '']) => {
      const id = linkParts(idCell)?.[1] ?? idCell
      return {
        id: id.trim(),
        title: title || id,
        status,
        startDate,
        repoUrl: linkParts(repoCell)?.[2] ?? null,
      }
    })

/** `# Sección 2: Introducción` → `Introducción`; `# Capítulo 6: X` → `X`. */
export const headingTitle = (markdown: string, word: 'Sección' | 'Capítulo'): string | null => {
  const heading = markdown.split(/\r?\n/).find((line) => /^#\s+/.test(line))
  if (!heading) return null
  const text = heading.replace(/^#\s+/, '').trim()
  const prefixed = new RegExp(`^${word}\\s+\\d+\\s*[:.\\-–—]\\s*(.+)$`, 'i').exec(text)
  return prefixed ? prefixed[1].trim() : text
}

/**
 * Encabezado con el formato exacto que genera procesar-capitulo:
 * `# Sección 2: Título` / `# Capítulo 6: Título`. null si el primer `# ` no lo cumple.
 * Lo usa el validador (scripts/validar-contenido.ts).
 */
export const strictHeading = (
  markdown: string,
  word: 'Sección' | 'Capítulo',
): { number: number; title: string } | null => {
  const heading = markdown.split(/\r?\n/).find((line) => /^#\s+/.test(line))
  const match = heading && new RegExp(`^#\\s+${word}\\s+(\\d+):\\s*(\\S.*)$`).exec(heading.trim())
  return match ? { number: Number(match[1]), title: match[2].trim() } : null
}

/** Enlaces `- [8. Título](../modulos/08-x.md)` de un archivo de sección. */
export const parseChapters = (markdown: string): Chapter[] => {
  const chapters: Chapter[] = []
  // El título admite corchetes de un nivel: `[6. [Opcional] Título]`.
  const pattern = /^\s*[-*]\s*\[(\d+)\.\s*((?:[^[\]]|\[[^\]]*\])+)\]\(\.\.\/modulos\/([^)]+?)\.md\)/gm
  for (const match of markdown.matchAll(pattern)) {
    chapters.push({ number: Number(match[1]), title: match[2].trim(), moduleSlug: match[3] })
  }
  return chapters.sort((a, b) => a.number - b.number)
}

export interface RoadmapItem {
  title: string
  /** Nombre corto para la tabla; el largo (title) se ve en el tooltip. */
  shortTitle: string
  author: string
  url: string | null
  category: string
  priority: string
  status: string
  /** ID del curso en esta app (`UD-002-x`) cuando ya se está haciendo: enlaza a su avance. */
  courseId: string
  note: string
}

/** Columnas de `_roadmap.md`, en el orden en que se escriben. Se leen por nombre de encabezado. */
export const ROADMAP_COLUMNS = [
  ['title', 'Curso'],
  ['shortTitle', 'Nombre corto'],
  ['author', 'Autor'],
  ['url', 'URL'],
  ['category', 'Categoría'],
  ['priority', 'Prioridad'],
  ['status', 'Estado'],
  ['courseId', 'Avance'],
  ['note', 'Nota'],
] as const satisfies readonly (readonly [keyof RoadmapItem, string])[]

export const ROADMAP_STATUSES = ['pendiente', 'en curso', 'pausado', 'terminado'] as const
export const ROADMAP_PRIORITIES = ['alta', 'media', 'baja'] as const

const normalizeHeader = (text: string) =>
  text.normalize('NFD').replace(/\p{Mn}/gu, '').trim().toLowerCase()

/**
 * Filas de la tabla de `_roadmap.md` (cursos que quiero hacer o estoy haciendo):
 * `| Curso | Nombre corto | Autor | URL | Categoría | Prioridad | Estado | Avance | Nota |`
 * Las columnas se ubican por su encabezado. La URL puede ir sola o como `[texto](url)`.
 * Solo Curso es obligatorio.
 */
export const parseRoadmap = (markdown: string): RoadmapItem[] => {
  const rows = markdown
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith('|'))
    .map(cells)
  const header = rows[0]
  if (!header) return []
  const index = new Map(header.map((name, i) => [normalizeHeader(name), i]))
  const col = (row: string[], name: string) => row[index.get(normalizeHeader(name)) ?? -1] ?? ''

  return rows
    .slice(1)
    .filter((row) => !row.every((c) => /^:?-*:?$/.test(c)))
    .map((row) => {
      const urlCell = col(row, 'URL')
      const title = col(row, 'Curso')
      const courseCell = col(row, 'Avance')
      return {
        title: linkParts(title)?.[1] ?? title,
        shortTitle: col(row, 'Nombre corto'),
        author: col(row, 'Autor'),
        url: linkParts(urlCell)?.[2] ?? (/^https?:\/\/\S+$/.test(urlCell) ? urlCell : null),
        category: col(row, 'Categoría'),
        priority: col(row, 'Prioridad').toLowerCase(),
        status: col(row, 'Estado').toLowerCase(),
        courseId: linkParts(courseCell)?.[1] ?? courseCell,
        note: col(row, 'Nota'),
      }
    })
    .filter((item) => item.title)
}
