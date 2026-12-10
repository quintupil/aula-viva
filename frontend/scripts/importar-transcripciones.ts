#!/usr/bin/env node
/**
 * `aula importar`: sube los textos de una carpeta a los nodos de un material (los capítulos de
 * un curso, las páginas de una documentación...). Cada archivo queda **pendiente**, con la tarea
 * de su plantilla en la cola.
 *
 *   node app-doc-curso/frontend/scripts/importar-transcripciones.ts --curso UD-003-docker ./descargas --dry-run
 *   AULA_EMAIL=... AULA_PASSWORD=... node app-doc-curso/frontend/scripts/importar-transcripciones.ts --curso UD-003-docker ./descargas
 *
 * - Acepta `.txt`, `.md`, `.vtt` y `.srt`. Los subtítulos se limpian en el servidor.
 * - El número del nodo sale del inicio del nombre: `09-docker-run.vtt`, `9. Docker run.srt`. Se
 *   busca en el nivel de la plantilla que acepta texto (el capítulo en un curso de Udemy). El nodo
 *   tiene que existir en la estructura (créala en la web o pegando el temario).
 * - `--curso` es el código del material (`UD-003-docker`, `LB-001-ddd`...).
 * - Es idempotente: un archivo con el mismo texto que ya está cargado no cambia nada.
 *
 * Variables: AULA_API_URL, AULA_EMAIL, AULA_PASSWORD (ver aula-api.ts).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { API_URL, login } from './aula-api.ts'

const EXTENSIONS = new Set(['.txt', '.md', '.vtt', '.srt'])

const TEXT_KINDS = ['transcript', 'markdown', 'text']

interface NodeRow {
  id: string
  level: number
  number: number | null
  title: string
  source: { status: string } | null
  children: NodeRow[]
}
interface Outline {
  template: { levels: { label: string; plural: string; sources?: string[] }[] }
  nodes: NodeRow[]
}
interface Catalog {
  notebooks: { materials: { id: string; materialId: string }[] }[]
}

const flatten = (nodes: NodeRow[]): NodeRow[] => nodes.flatMap((n) => [n, ...flatten(n.children)])

function usage(message?: string): never {
  if (message) console.error(message)
  console.error('Uso: importar-transcripciones.ts --curso <ID> <carpeta> [--dry-run]')
  process.exit(1)
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const courseIndex = args.indexOf('--curso')
  const courseId = courseIndex >= 0 ? args[courseIndex + 1] : undefined
  const folder = args.filter((a, i) => !a.startsWith('--') && i !== courseIndex + 1)[0]
  if (!courseId) usage('Falta --curso <ID>.')
  if (!folder) usage('Falta la carpeta con las transcripciones.')
  const dir = path.resolve(folder)
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) usage(`No existe la carpeta ${dir}.`)

  const files = readdirSync(dir)
    .filter((f) => EXTENSIONS.has(path.extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  if (files.length === 0) usage(`No hay archivos .txt, .md, .vtt ni .srt en ${dir}.`)

  // Aun con --dry-run hace falta la sesión: se consulta la estructura del curso para el mapeo.
  const session = await login()
  const catalog = await session.request<Catalog>('GET', '/catalog')
  const course = catalog.notebooks.flatMap((n) => n.materials).find((c) => c.id === courseId)
  if (!course) usage(`El material «${courseId}» no existe en ${API_URL}.`)
  const outline = await session.request<Outline>('GET', `/materials/${course.materialId}/outline`)
  const levelIdx = outline.template.levels.findIndex((l) => l.sources?.some((k) => TEXT_KINDS.includes(k)))
  if (levelIdx < 0) usage(`La plantilla de «${courseId}» no tiene un nivel que acepte texto.`)
  const level = outline.template.levels[levelIdx]
  const chapters = new Map(flatten(outline.nodes).filter((n) => n.level === levelIdx).map((c) => [c.number, c]))
  const label = level.label.toLowerCase()

  console.log(`${courseId}: ${chapters.size} ${level.plural.toLowerCase()} en la estructura; ${files.length} archivo(s) en ${dir}`)
  const counts = { uploaded: 0, unchanged: 0, skipped: 0 }
  for (const file of files) {
    const number = /^(\d+)/.exec(file)?.[1]
    const chapter = number === undefined ? undefined : chapters.get(Number(number))
    if (!chapter) {
      console.log(`  ⚠ ${file}: ${number === undefined ? `el nombre no empieza con el número del ${label}` : `no hay ${label} ${Number(number)}`}; se omite.`)
      counts.skipped++
      continue
    }
    const line = `${file} → ${chapter.number}. ${chapter.title}`
    if (dryRun) {
      console.log(`  ${line}${chapter.source ? ` (reemplaza el texto ${chapter.source.status})` : ''}`)
      continue
    }
    const text = readFileSync(path.join(dir, file), 'utf8')
    const result = await session.request<{ changed: boolean; status: string }>('POST', `/nodes/${chapter.id}/transcript`, {
      text,
      filename: file,
    })
    console.log(`  ${line}: ${result.changed ? `cargado (${result.status})` : 'sin cambios'}`)
    counts[result.changed ? 'uploaded' : 'unchanged']++
  }
  if (dryRun) console.log('\n--dry-run: no se subió nada.')
  else console.log(`\n${counts.uploaded} cargado(s), ${counts.unchanged} sin cambios, ${counts.skipped} omitido(s).`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
