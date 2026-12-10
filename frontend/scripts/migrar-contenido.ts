#!/usr/bin/env node
/**
 * `aula migrar`: lleva el contenido de los .md a la base de datos (fase 1 de doc/as-to-be).
 *
 * Lee la raíz de las notas con los mismos parsers de la app (src/content/parse.ts), con las
 * mismas reglas con que el frontend armaba el catálogo, y lo envía al api-gateway
 * (POST /api/import/catalog). La importación es idempotente: correrla dos veces no duplica nada;
 * la segunda solo informa «sin cambios» (o lo que cambió en los .md desde la anterior).
 *
 * Solo usa módulos de Node (22.18+ ejecuta TypeScript directamente); no necesita npm install.
 *
 *   node app-doc-curso/frontend/scripts/migrar-contenido.ts --dry-run   # muestra qué enviaría
 *   AULA_EMAIL=yo@x.cl AULA_PASSWORD=... node app-doc-curso/frontend/scripts/migrar-contenido.ts
 *
 * Variables:
 *   AULA_API_URL        api-gateway (por defecto http://localhost:3000)
 *   AULA_EMAIL          usuario dueño del contenido importado (cada usuario ve solo lo suyo)
 *   AULA_PASSWORD       se lee del entorno para que no quede en el historial de la terminal
 *   AULA_NOTES_ROOT     raíz de las notas (por defecto, tres carpetas arriba de este script)
 *
 * Los .md no se modifican: el script solo los lee.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  categoryName,
  headingTitle,
  type IndexRow,
  parseChapters,
  parseIndex,
  parseRoadmap,
} from '../src/content/parse.ts'

const NOTES_ROOT = path.resolve(process.env.AULA_NOTES_ROOT ?? path.join(import.meta.dirname, '../../..'))
const API_URL = (process.env.AULA_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
const CATEGORY_DIR = /^\d\d-/

interface Doc {
  slug: string
  title: string
  markdown: string
  originPath: string
}

interface NotebookPayload {
  code: string
  categorySlug: string
  title: string
  status: string
  startDate: string
  repoUrl: string | null
  sections: { slug: string; title: string; chapters: { number: number; title: string; slug: string }[] }[]
  modules: Doc[]
  transcripts: Doc[]
  notes: Doc[]
  readme: Doc | null
}

interface Counts {
  created: number
  updated: number
  unchanged: number
}

type Report = Record<'categories' | 'notebooks' | 'nodes' | 'sources' | 'artifacts' | 'roadmap', Counts> & {
  warnings: string[]
}

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory()
const subdirs = (dir: string) => (isDir(dir) ? readdirSync(dir).filter((d) => isDir(path.join(dir, d))).sort() : [])
const mdFiles = (dir: string) => (isDir(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort() : [])
const rel = (file: string) => path.relative(NOTES_ROOT, file).split(path.sep).join('/')
const read = (file: string) => readFileSync(file, 'utf8')
const firstHeading = (markdown: string): string | null =>
  markdown
    .split(/\r?\n/)
    .find((line) => /^#\s+/.test(line))
    ?.replace(/^#\s+/, '')
    .trim() || null

/** Archivos `.md` de una subcarpeta del curso, con su título. */
const docs = (courseDir: string, folder: string, title: (markdown: string, slug: string) => string): Doc[] =>
  mdFiles(path.join(courseDir, folder)).map((file) => {
    const full = path.join(courseDir, folder, file)
    const markdown = read(full)
    const slug = file.replace(/\.md$/, '')
    return { slug, title: title(markdown, slug).slice(0, 300), markdown, originPath: rel(full) }
  })

/**
 * Catálogo con las mismas reglas que src/content/index.ts:
 * - una categoría aparece si tiene `_index.md` o algún curso con secciones, módulos o notas;
 * - un curso aparece si tiene fila en el índice o contenido (aunque no tenga fila).
 * Las transcripciones y el README se suman a los cursos que aparecen, pero no hacen aparecer uno.
 */
function readCatalog() {
  const categoryDirs = subdirs(NOTES_ROOT).filter((d) => CATEGORY_DIR.test(d))
  const rows = new Map<string, { categorySlug: string; row: IndexRow }>()
  const notebooks = new Map<string, NotebookPayload>()
  const visible = new Set<string>()
  const warnings: string[] = []

  for (const categorySlug of categoryDirs) {
    const index = path.join(NOTES_ROOT, categorySlug, '_index.md')
    if (!existsSync(index)) continue
    visible.add(categorySlug)
    for (const row of parseIndex(read(index))) if (!rows.has(row.id)) rows.set(row.id, { categorySlug, row })
  }

  const notebook = (categorySlug: string, code: string): NotebookPayload => {
    let found = notebooks.get(code)
    if (!found) {
      const row = rows.get(code)?.row
      found = {
        code,
        categorySlug,
        title: row?.title ?? code,
        status: row?.status ?? '',
        startDate: row?.startDate ?? '',
        repoUrl: row?.repoUrl ?? null,
        sections: [],
        modules: [],
        transcripts: [],
        notes: [],
        readme: null,
      }
      notebooks.set(code, found)
      visible.add(categorySlug)
    }
    return found
  }

  for (const [code, { categorySlug }] of rows) notebook(categorySlug, code)

  for (const categorySlug of categoryDirs) {
    for (const code of subdirs(path.join(NOTES_ROOT, categorySlug))) {
      const courseDir = path.join(NOTES_ROOT, categorySlug, code)
      const sections = docs(courseDir, 'secciones', (md, slug) => headingTitle(md, 'Sección') ?? slug)
      const modules = docs(courseDir, 'modulos', (md, slug) => headingTitle(md, 'Capítulo') ?? slug)
      const notes = docs(courseDir, 'notas', (md, slug) => firstHeading(md) ?? slug)
      const transcripts = docs(courseDir, 'transcripciones', (md, slug) => firstHeading(md) ?? slug)
      const hasContent = sections.length + modules.length + notes.length > 0

      const owner = notebooks.get(code)
      if (owner && owner.categorySlug !== categorySlug) {
        // Igual que la app: el contenido se suma al curso de la categoría donde figura en el índice.
        if (hasContent) warnings.push(`${categorySlug}/${code}: el curso figura en ${owner.categorySlug}; se muestra allí.`)
      }
      if (!owner && !hasContent) {
        if (transcripts.length) warnings.push(`${categorySlug}/${code}: solo tiene transcripciones (la app no lo muestra); se omitió.`)
        continue
      }
      const target = owner ?? notebook(categorySlug, code)
      target.sections = sections.map((s) => ({
        slug: s.slug,
        title: s.title,
        chapters: parseChapters(s.markdown).map((c) => ({ number: c.number, title: c.title.slice(0, 300), slug: c.moduleSlug })),
      }))
      target.modules = modules
      target.notes = notes
      target.transcripts = transcripts
      const readme = path.join(courseDir, 'README.md')
      if (existsSync(readme)) {
        const markdown = read(readme)
        target.readme = { slug: 'README', title: (firstHeading(markdown) ?? code).slice(0, 300), markdown, originPath: rel(readme) }
      }
    }
  }

  const categories = [...visible].sort().map((slug, position) => ({ slug, name: categoryName(slug), position }))
  const roadmapFile = path.join(NOTES_ROOT, '_roadmap.md')
  const roadmap = existsSync(roadmapFile)
    ? parseRoadmap(read(roadmapFile)).map((item) => ({ ...item, url: item.url ?? '' }))
    : []
  return { categories, notebooks: [...notebooks.values()], roadmap, warnings }
}

async function login(): Promise<string> {
  const email = process.env.AULA_EMAIL
  const password = process.env.AULA_PASSWORD
  if (!email || !password) throw new Error('Define AULA_EMAIL y AULA_PASSWORD (o usa --dry-run).')
  const response = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!response.ok) throw new Error(`No se pudo iniciar sesión (${response.status}): ${await response.text()}`)
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith('access_token='))
  if (!cookie) throw new Error('El login no devolvió la cookie de sesión.')
  return cookie.split(';')[0]
}

async function send(cookie: string, body: object): Promise<Report> {
  const response = await fetch(`${API_URL}/api/import/catalog`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`La importación falló (${response.status}): ${await response.text()}`)
  return (await response.json()) as Report
}

const KEYS = ['categories', 'notebooks', 'nodes', 'sources', 'artifacts', 'roadmap'] as const
const LABELS: Record<(typeof KEYS)[number], string> = {
  categories: 'Categorías',
  notebooks: 'Cuadernos',
  nodes: 'Nodos (secciones y capítulos)',
  sources: 'Recursos (transcripciones)',
  artifacts: 'Artefactos (síntesis, notas, fichas)',
  roadmap: 'Filas del roadmap',
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const catalog = readCatalog()

  console.log(`Notas: ${NOTES_ROOT}`)
  console.log(`${catalog.categories.length} categoría(s), ${catalog.notebooks.length} curso(s), ${catalog.roadmap.length} fila(s) de roadmap`)
  for (const nb of catalog.notebooks) {
    console.log(
      `  ${nb.categorySlug}/${nb.code}: ${nb.sections.length} secciones, ${nb.modules.length} módulos, ` +
        `${nb.transcripts.length} transcripciones, ${nb.notes.length} notas`,
    )
  }
  for (const warning of catalog.warnings) console.log(`  ⚠ ${warning}`)
  if (dryRun) {
    console.log('\n--dry-run: no se envió nada.')
    return
  }

  const cookie = await login()
  // Una transacción por llamada: categorías, luego un curso por llamada, al final el roadmap
  // (sus filas enlazan cursos que ya tienen que existir).
  const empty = { categories: [], notebooks: [], roadmap: [] }
  const reports = [await send(cookie, { ...empty, categories: catalog.categories })]
  for (const nb of catalog.notebooks) reports.push(await send(cookie, { ...empty, notebooks: [nb] }))
  if (catalog.roadmap.length) reports.push(await send(cookie, { ...empty, roadmap: catalog.roadmap }))

  console.log(`\nImportado en ${API_URL}:`)
  for (const key of KEYS) {
    const total = reports.reduce(
      (acc, r) => ({
        created: acc.created + r[key].created,
        updated: acc.updated + r[key].updated,
        unchanged: acc.unchanged + r[key].unchanged,
      }),
      { created: 0, updated: 0, unchanged: 0 },
    )
    console.log(`  ${LABELS[key]}: ${total.created} nuevos, ${total.updated} actualizados, ${total.unchanged} sin cambios`)
  }
  for (const warning of reports.flatMap((r) => r.warnings)) console.log(`  ⚠ ${warning}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
