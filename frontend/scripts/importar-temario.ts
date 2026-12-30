#!/usr/bin/env node
/**
 * `aula temario`: carga el temario de un curso de Udemy en la estructura de su material. Hace lo
 * mismo que pegar el temario en la web (`POST /api/materials/:id/outline/import`).
 *
 *   node frontend/scripts/importar-temario.ts --curso UD-003-docker                          # ficha y estructura actual
 *   node frontend/scripts/importar-temario.ts --curso UD-003-docker temario.txt --dry-run    # vista previa
 *   node frontend/scripts/importar-temario.ts --curso UD-003-docker temario.txt              # carga
 *
 * - `--curso` es el código del material o la URL del curso en Udemy (se compara el nombre del
 *   curso, así que sirve la de cualquier dominio: `empresa.udemy.com` o `www.udemy.com`).
 * - El archivo lleva una línea por elemento: `Sección 2: Título` y `8. Título`.
 * - Es idempotente: lo que ya existe (por su número) no se duplica ni se renombra. Si el título
 *   guardado es distinto del de Udemy, se avisa.
 *
 * Variables: AULA_API_URL y AULA_TOKEN, o AULA_EMAIL y AULA_PASSWORD (ver aula-api.ts).
 */
import { readFileSync, statSync } from 'node:fs'
import { API_URL, login } from './aula-api.ts'

interface NodeRow {
  level: number
  number: number | null
  title: string
  children: NodeRow[]
}
interface Outline {
  material: { title: string; status: string; fields: Record<string, string | number> }
  template: { name: string; levels: { label: string; plural: string }[] }
  nodes: NodeRow[]
}
interface Catalog {
  notebooks: {
    materials: { id: string; materialId: string; title: string; fields: { type: string; value: string }[] }[]
    planned: { title: string; url: string | null }[]
  }[]
}
interface ImportResult {
  sections: { created: number; existing: number }
  chapters: { created: number; existing: number }
  parsed: { number: number; title: string; chapters: { number: number; title: string }[] }[]
  warnings: string[]
}

const flatten = (nodes: NodeRow[]): NodeRow[] => nodes.flatMap((n) => [n, ...flatten(n.children)])

/** `https://empresa.udemy.com/course/docker/learn/...` → `docker`. */
const udemySlug = (url: string | null) => /udemy\.com\/course\/([^/?#]+)/i.exec(url ?? '')?.[1].toLowerCase()

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

const USAGE = 'Uso: importar-temario.ts --curso <código | URL de Udemy> [<archivo>] [--dry-run]'

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const courseIndex = args.indexOf('--curso')
  const wanted = courseIndex >= 0 ? args[courseIndex + 1] : undefined
  if (!wanted || wanted.startsWith('--')) fail(`Falta --curso.\n${USAGE}`)
  const file = args.find((a, i) => !a.startsWith('--') && i !== courseIndex + 1)
  if (dryRun && !file) fail(`Falta el archivo con el temario.\n${USAGE}`)
  if (file && !statSync(file, { throwIfNoEntry: false })?.isFile()) fail(`No existe el archivo ${file}.`)

  const session = await login()
  const { notebooks } = await session.request<Catalog>('GET', '/catalog')
  const slug = udemySlug(wanted)
  const matches = notebooks
    .flatMap((n) => n.materials)
    .filter((m) => (slug ? m.fields.some((f) => f.type === 'url' && udemySlug(f.value) === slug) : m.id === wanted))
  if (matches.length > 1) fail(`Varios materiales tienen esa URL: ${matches.map((m) => m.id).join(', ')}. Indica el código.`)
  const material = matches[0]
  if (!material) {
    const planned = slug && notebooks.flatMap((n) => n.planned).find((p) => udemySlug(p.url) === slug)
    fail(
      planned
        ? `«${planned.title}» está planificado en el roadmap y aún no tiene código: usa «Empezar» en la web y repite.`
        : `El material «${wanted}» no existe en ${API_URL}. Créalo en la web («+ Nuevo curso de Udemy») y repite.`,
    )
  }

  const outline = await session.request<Outline>('GET', `/materials/${material.materialId}/outline`)
  const nodes = flatten(outline.nodes)
  const [top, child] = outline.template.levels
  const count = (level: number) => nodes.filter((n) => n.level === level).length
  console.log(`${material.id}: ${outline.material.title} (${outline.template.name})`)
  console.log(`URL: ${outline.material.fields.courseUrl ?? '(sin URL en la ficha)'}`)
  console.log(`Estructura actual: ${top.plural.toLowerCase()} ${count(0)}${child ? `, ${child.plural.toLowerCase()} ${count(1)}` : ''}`)
  if (!file) return

  const result = await session.request<ImportResult>('POST', `/materials/${material.materialId}/outline/import`, {
    text: readFileSync(file, 'utf8'),
    dryRun,
  })
  if (dryRun) {
    console.log('')
    for (const section of result.parsed) {
      const range = section.chapters.length ? `${section.chapters[0].number}-${section.chapters.at(-1)?.number}` : 'vacía'
      console.log(`  ${section.number}. ${section.title}: ${section.chapters.length} (${range})`)
    }
  }

  // El servidor conserva los títulos que ya existen: las diferencias se informan para revisarlas a mano.
  const titles = new Map(nodes.map((n) => [`${n.level}:${n.number}`, n.title]))
  const parsed = result.parsed.flatMap((s) => [
    { key: `0:${s.number}`, label: top.label, ...s },
    ...s.chapters.map((c) => ({ key: `1:${c.number}`, label: child.label, ...c })),
  ])
  for (const item of parsed) {
    const current = titles.get(item.key)
    if (current !== undefined && current !== item.title) {
      console.log(`  ⚠ ${item.label} ${item.number}: se conserva «${current}»; en el temario es «${item.title}».`)
    }
  }
  for (const warning of result.warnings) console.log(`  ⚠ ${warning}`)

  const verb = dryRun ? 'por crear' : 'creados'
  console.log(`\n${top.plural}: ${result.sections.created} ${verb}, ${result.sections.existing} ya existían.`)
  console.log(`${child.plural}: ${result.chapters.created} ${verb}, ${result.chapters.existing} ya existían.`)
  if (dryRun) console.log('--dry-run: no se guardó nada.')
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)))
