#!/usr/bin/env node
/**
 * `aula importar`: sube las transcripciones de una carpeta a los capítulos de un curso.
 * Cada archivo queda como transcripción **pendiente**, con su trabajo en la cola (fase 2).
 *
 *   node app-doc-curso/frontend/scripts/importar-transcripciones.ts --curso UD-003-docker ./descargas --dry-run
 *   AULA_EMAIL=... AULA_PASSWORD=... node app-doc-curso/frontend/scripts/importar-transcripciones.ts --curso UD-003-docker ./descargas
 *
 * - Acepta `.txt`, `.md`, `.vtt` y `.srt`. Los subtítulos se limpian en el servidor.
 * - El número del capítulo sale del inicio del nombre: `09-docker-run.vtt`, `9. Docker run.srt`.
 *   El capítulo tiene que existir en la estructura del curso (créala en la web o pegando el temario).
 * - Es idempotente: un archivo con el mismo texto que ya está cargado no cambia nada.
 *
 * Variables: AULA_API_URL, AULA_EMAIL, AULA_PASSWORD (ver aula-api.ts).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { API_URL, login } from './aula-api.ts'

const EXTENSIONS = new Set(['.txt', '.md', '.vtt', '.srt'])

interface Chapter {
  id: string
  number: number | null
  title: string
  source: { status: string } | null
}
interface Outline {
  sections: { chapters: Chapter[] }[]
  looseChapters: Chapter[]
}
interface Catalog {
  platforms: { categories: { courses: { id: string; notebookId: string }[] }[] }[]
}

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
  const course = catalog.platforms
    .flatMap((p) => p.categories.flatMap((c) => c.courses))
    .find((c) => c.id === courseId)
  if (!course) usage(`El curso «${courseId}» no existe en ${API_URL}.`)
  const outline = await session.request<Outline>('GET', `/notebooks/${course.notebookId}/outline`)
  const chapters = new Map(
    [...outline.sections.flatMap((s) => s.chapters), ...outline.looseChapters].map((c) => [c.number, c]),
  )

  console.log(`Curso ${courseId}: ${chapters.size} capítulo(s) en la estructura; ${files.length} archivo(s) en ${dir}`)
  const counts = { uploaded: 0, unchanged: 0, skipped: 0 }
  for (const file of files) {
    const number = /^(\d+)/.exec(file)?.[1]
    const chapter = number === undefined ? undefined : chapters.get(Number(number))
    if (!chapter) {
      console.log(`  ⚠ ${file}: ${number === undefined ? 'el nombre no empieza con el número del capítulo' : `no hay capítulo ${Number(number)}`}; se omite.`)
      counts.skipped++
      continue
    }
    const label = `${file} → ${chapter.number}. ${chapter.title}`
    if (dryRun) {
      console.log(`  ${label}${chapter.source ? ` (reemplaza la transcripción ${chapter.source.status})` : ''}`)
      continue
    }
    const text = readFileSync(path.join(dir, file), 'utf8')
    const result = await session.request<{ changed: boolean; status: string }>('POST', `/nodes/${chapter.id}/transcript`, {
      text,
      filename: file,
    })
    console.log(`  ${label}: ${result.changed ? `cargada (${result.status})` : 'sin cambios'}`)
    counts[result.changed ? 'uploaded' : 'unchanged']++
  }
  if (dryRun) console.log('\n--dry-run: no se subió nada.')
  else console.log(`\n${counts.uploaded} cargada(s), ${counts.unchanged} sin cambios, ${counts.skipped} omitida(s).`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
