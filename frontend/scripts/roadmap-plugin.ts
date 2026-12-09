/**
 * Plugin de Vite (solo `npm run dev`): mantenedor de `_roadmap.md` desde la app.
 *
 *   POST   /__notas/roadmap  { item }                agrega una fila al final de la tabla
 *   PUT    /__notas/roadmap  { originalTitle, item } reemplaza la fila con ese título
 *   DELETE /__notas/roadmap  { title }               elimina la fila con ese título
 *
 * El título del curso identifica la fila (no se repite). El texto antes y después de la tabla
 * se conserva; la tabla se reescribe completa con las columnas de ROADMAP_COLUMNS.
 *
 * Seguridad: exige mismo origen (Origin = Host) y JSON (un sitio ajeno no puede mandarlo sin
 * preflight CORS, que aquí nunca se aprueba) y una sesión válida, que se comprueba reenviando
 * la cookie al api-gateway (/api/auth/me). Los textos se limpian para no romper la tabla.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import {
  parseRoadmap,
  ROADMAP_COLUMNS,
  ROADMAP_PRIORITIES,
  ROADMAP_STATUSES,
  type RoadmapItem,
} from '../src/content/parse.ts'

export const ROADMAP_ENDPOINT = '/__notas/roadmap'

/** Fila tal como se escribe (sin nulls). */
export type RoadmapRow = { [K in keyof RoadmapItem]: string }

const LIMITS: RoadmapRow = {
  title: '200',
  shortTitle: '60',
  author: '120',
  url: '500',
  category: '60',
  priority: '10',
  status: '20',
  courseId: '120',
  note: '300',
}

const HEADER = `# Roadmap de cursos de Udemy

Cursos que tengo en mente por hacer. La app los muestra en **Udemy › Roadmap**.
`

export class RoadmapError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Texto de una celda: una línea, sin `|` (el parser corta por `|`) y sin espacios de sobra. */
const cell = (value: unknown): string =>
  String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim()

const toRow = (item: RoadmapItem): RoadmapRow => ({ ...item, url: item.url ?? '' })

/** Valida y normaliza una fila recibida. Lanza RoadmapError(400) con el motivo. */
export const validateRoadmapRow = (
  body: unknown,
  known: { categories: string[]; courseIds: string[] },
): RoadmapRow => {
  const raw = (body ?? {}) as Record<string, unknown>
  const row = Object.fromEntries(ROADMAP_COLUMNS.map(([key]) => [key, cell(raw[key])])) as RoadmapRow
  row.priority = row.priority.toLowerCase()
  row.status = row.status.toLowerCase()

  const bad = (message: string) => new RoadmapError(400, message)
  if (!row.title) throw bad('El nombre del curso es obligatorio.')
  for (const [key, label] of ROADMAP_COLUMNS) {
    if (row[key].length > Number(LIMITS[key])) throw bad(`${label} supera ${LIMITS[key]} caracteres.`)
  }
  if (row.url) {
    let parsed: URL
    try {
      parsed = new URL(row.url)
    } catch {
      throw bad('La URL no es válida.')
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw bad('La URL debe empezar con https://')
  }
  if (row.category && !known.categories.includes(row.category)) throw bad(`La categoría «${row.category}» no existe.`)
  if (row.priority && !(ROADMAP_PRIORITIES as readonly string[]).includes(row.priority)) {
    throw bad('La prioridad debe ser alta, media o baja.')
  }
  if (row.status && !(ROADMAP_STATUSES as readonly string[]).includes(row.status)) {
    throw bad(`El estado debe ser: ${ROADMAP_STATUSES.join(', ')}.`)
  }
  if (row.courseId && !known.courseIds.includes(row.courseId)) {
    throw bad(`El curso «${row.courseId}» no existe en la app.`)
  }
  return row
}

/**
 * Clave de una URL para detectar duplicados. En Udemy, `/course/<slug>` identifica el curso sin
 * importar el subdominio (www., empresa.) ni la clase (`/learn/lecture/...`).
 */
const urlKey = (url: string) => {
  const course = /udemy\.com\/course\/([^/?#]+)/i.exec(url)
  if (course) return `udemy:${course[1].toLowerCase()}`
  return url.replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase()
}

const sameUrl = (a: string, b: string) => a !== '' && b !== '' && urlKey(a) === urlKey(b)

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Reemplaza la tabla del archivo (o la agrega al final) conservando el resto del texto. */
export const writeRoadmapTable = (markdown: string | null, rows: RoadmapRow[]): string => {
  const text = markdown ?? HEADER
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const table = [
    `| ${ROADMAP_COLUMNS.map(([, label]) => label).join(' | ')} |`,
    `|${ROADMAP_COLUMNS.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${ROADMAP_COLUMNS.map(([key]) => row[key]).join(' | ')} |`),
  ]
  const start = lines.findIndex((line) => line.trim().startsWith('|'))
  if (start === -1) {
    const body = text.replace(/\s*$/, '')
    return [body, '', ...table, ''].join(nl)
  }
  let end = start
  while (end < lines.length && lines[end].trim().startsWith('|')) end++
  lines.splice(start, end - start, ...table)
  return lines.join(nl)
}

type Change =
  | { action: 'add'; row: RoadmapRow }
  | { action: 'update'; originalTitle: string; row: RoadmapRow }
  | { action: 'delete'; title: string }

/** Aplica un cambio al contenido del archivo y devuelve el nuevo contenido. */
export const applyRoadmapChange = (markdown: string | null, change: Change): string => {
  const rows = parseRoadmap(markdown ?? '').map(toRow)
  const target = change.action === 'add' ? -1 : rows.findIndex((r) =>
    sameTitle(r.title, change.action === 'update' ? change.originalTitle : change.title),
  )
  if (change.action !== 'add' && target === -1) throw new RoadmapError(404, 'Ese curso ya no está en el roadmap.')

  if (change.action === 'delete') {
    rows.splice(target, 1)
    return writeRoadmapTable(markdown, rows)
  }
  const { row } = change
  const duplicate = rows.some((r, i) => i !== target && (sameTitle(r.title, row.title) || sameUrl(r.url, row.url)))
  if (duplicate) throw new RoadmapError(409, 'Ya hay un curso con ese nombre o esa URL en el roadmap.')
  if (change.action === 'add') rows.push(row)
  else rows[target] = row
  return writeRoadmapTable(markdown, rows)
}

const hostOf = (origin: string | undefined): string | null => {
  try {
    return origin ? new URL(origin).host : null
  } catch {
    return null
  }
}

const readBody = (req: IncomingMessage, max = 10_000): Promise<string> =>
  new Promise((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      data += chunk
      if (data.length > max) {
        reject(new Error('Cuerpo demasiado grande'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })

export function roadmapPlugin({ notesRoot, apiUrl }: { notesRoot: string; apiUrl: string }): Plugin {
  const file = path.join(notesRoot, '_roadmap.md')
  const dirs = (root: string, pattern: RegExp) =>
    readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && pattern.test(d.name))
      .map((d) => d.name)
  const known = () => {
    const categories = dirs(notesRoot, /^\d\d-/)
    const courseIds = categories.flatMap((c) => dirs(path.join(notesRoot, c), /^[A-Z]+-\d+-/))
    return { categories, courseIds }
  }

  return {
    name: 'notas-roadmap',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(ROADMAP_ENDPOINT, (req, res) => {
        const send = (status: number, body: object) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        void (async () => {
          try {
            if (!['POST', 'PUT', 'DELETE'].includes(req.method ?? '')) throw new RoadmapError(405, 'Método no permitido')
            if (hostOf(req.headers.origin) !== req.headers.host) throw new RoadmapError(403, 'Origen no permitido')
            if (!req.headers['content-type']?.startsWith('application/json')) throw new RoadmapError(415, 'Se espera JSON')

            // Sesión: el api-gateway decide si la cookie es válida.
            const me = await fetch(`${apiUrl}/api/auth/me`, { headers: { cookie: req.headers.cookie ?? '' } }).catch(
              () => null,
            )
            if (!me) throw new RoadmapError(503, 'No se pudo verificar la sesión (¿está levantado el backend?)')
            if (!me.ok) throw new RoadmapError(401, 'Inicia sesión para editar el roadmap')

            let body: Record<string, unknown>
            try {
              body = JSON.parse(await readBody(req)) as Record<string, unknown>
            } catch {
              throw new RoadmapError(400, 'JSON inválido')
            }

            let change: Change
            if (req.method === 'DELETE') change = { action: 'delete', title: cell(body.title) }
            else {
              const row = validateRoadmapRow(body.item, known())
              change =
                req.method === 'POST'
                  ? { action: 'add', row }
                  : { action: 'update', originalTitle: cell(body.originalTitle), row }
            }

            const current = existsSync(file) ? readFileSync(file, 'utf8') : null
            const next = applyRoadmapChange(current, change)
            // Escritura atómica: si algo falla a medio camino, el archivo original queda intacto.
            const tmp = `${file}.tmp`
            writeFileSync(tmp, next, 'utf8')
            renameSync(tmp, file)
            server.config.logger.info(`[roadmap] ${change.action}`, { timestamp: true })
            send(change.action === 'add' ? 201 : 200, { ok: true })
          } catch (error) {
            if (error instanceof RoadmapError) return send(error.status, { message: error.message })
            server.config.logger.error(`[roadmap] ${String(error)}`)
            send(500, { message: 'No se pudo escribir _roadmap.md' })
          }
        })()
      })
    },
  }
}
