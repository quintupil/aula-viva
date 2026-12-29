#!/usr/bin/env node
/**
 * Valida que las notas de los cursos respeten el formato que la app sabe mostrar.
 * Reutiliza los parsers de la app (src/content/parse.ts): lo que aprueba es lo que la app renderiza.
 *
 * Solo usa módulos de Node; corre sin npm install (Node 22.18+ ejecuta TypeScript directamente).
 *
 *   node app-doc-curso/frontend/scripts/validar-contenido.ts               # todo el catálogo
 *   node app-doc-curso/frontend/scripts/validar-contenido.ts --curso UD-002-sh-claude-code-01
 *   node app-doc-curso/frontend/scripts/validar-contenido.ts --resumen     # + árbol del catálogo
 *   node app-doc-curso/frontend/scripts/validar-contenido.ts --json
 *   ... --hook   # modo hook PostToolUse: lee el JSON de stdin y valida solo el curso del archivo editado
 *
 * Código de salida: 0 sin errores, 1 con errores (las advertencias no fallan).
 * En modo --hook: 0 si no hay nada que reportar, 2 con el reporte en stderr (Claude Code se lo muestra al agente).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  categoryName,
  leadingNumber,
  parseChapters,
  parseIndex,
  strictHeading,
} from '../src/content/parse.ts'

type Level = 'error' | 'aviso' | 'pendiente'

interface Issue {
  level: Level
  file: string // relativo a la raíz de las notas
  message: string
}

interface CourseSummary {
  id: string
  category: string
  inIndex: boolean
  sections: { slug: string; title: string; chapters: number }[]
  modules: number
  pendingTranscripts: string[]
}

// VALIDAR_NOTES_ROOT permite probar el validador contra una copia de prueba.
const NOTES_ROOT = path.resolve(process.env.VALIDAR_NOTES_ROOT ?? path.join(import.meta.dirname, '../../..'))
const CATEGORY_DIR = /^\d\d-[^/\\]+$/
const COURSE_DIR = /^[A-Z]+-\d{3}-.+$/

const read = (file: string) => readFileSync(file, 'utf8')
const rel = (file: string) => path.relative(NOTES_ROOT, file).split(path.sep).join('/')
const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory()
const mdFiles = (dir: string) =>
  isDir(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort() : []
const slugOf = (file: string) => file.replace(/\.md$/, '')
const dirs = (dir: string, pattern: RegExp) =>
  readdirSync(dir).filter((d) => pattern.test(d) && isDir(path.join(dir, d))).sort()

function validateCourse(categoryDir: string, courseId: string, inIndex: boolean) {
  const issues: Issue[] = []
  const courseDir = path.join(NOTES_ROOT, categoryDir, courseId)
  const add = (level: Level, file: string, message: string) =>
    issues.push({ level, file: rel(file), message })

  if (!inIndex) {
    add('error', path.join(NOTES_ROOT, categoryDir, '_index.md'),
      `El curso ${courseId} no tiene fila en el _index.md de su categoría: la app no mostrará título, estado ni fecha.`)
  }

  const sectionsDir = path.join(courseDir, 'secciones')
  const modulesDir = path.join(courseDir, 'modulos')
  const moduleSlugs = new Set(mdFiles(modulesDir).map(slugOf))
  const sectionSlugs = new Set(mdFiles(sectionsDir).map(slugOf))
  const linkedModules = new Set<string>()
  const sections: CourseSummary['sections'] = []

  // --- Secciones ---
  for (const file of mdFiles(sectionsDir)) {
    const full = path.join(sectionsDir, file)
    const markdown = read(full)
    const heading = strictHeading(markdown, 'Sección')
    if (!heading) {
      add('error', full, 'Falta el encabezado "# Sección N: Título" (la app mostrará el nombre del archivo).')
    } else if (heading.number !== leadingNumber(file)) {
      add('aviso', full, `El encabezado dice "Sección ${heading.number}", pero el archivo empieza con ${leadingNumber(file)}.`)
    }
    const chapters = parseChapters(markdown)
    const seen = new Set<number>()
    for (const chapter of chapters) {
      linkedModules.add(chapter.moduleSlug)
      if (!moduleSlugs.has(chapter.moduleSlug)) {
        // Capítulo del temario aún sin síntesis: la app lo muestra en gris. Si es una errata, también aparece aquí.
        add('pendiente', full, `Capítulo ${chapter.number} sin síntesis todavía (modulos/${chapter.moduleSlug}.md no existe).`)
      }
      if (seen.has(chapter.number)) add('aviso', full, `El capítulo ${chapter.number} aparece más de una vez.`)
      seen.add(chapter.number)
    }
    // Líneas de lista que parecen enlaces a módulos pero no cumplen "- [N. Título](../modulos/x.md)".
    const malformed = markdown
      .split(/\r?\n/)
      .filter((line) => /^\s*[-*]\s*\[/.test(line) && line.includes('modulos/'))
      .filter((line) => !/^\s*[-*]\s*\[\d+\.\s*(?:[^[\]]|\[[^\]]*\])+\]\(\.\.\/modulos\/[^)]+\.md\)/.test(line))
    for (const line of malformed) {
      add('error', full, `Enlace con formato distinto de "- [N. Título](../modulos/x.md)": ${line.trim()}`)
    }
    sections.push({ slug: slugOf(file), title: heading?.title ?? slugOf(file), chapters: chapters.length })
  }

  // --- Módulos ---
  const numbers = new Map<number, string>()
  for (const file of mdFiles(modulesDir)) {
    const full = path.join(modulesDir, file)
    const markdown = read(full)
    const slug = slugOf(file)
    const heading = strictHeading(markdown, 'Capítulo')
    if (!heading) {
      add('error', full, 'Falta el encabezado "# Capítulo N: Título".')
    } else if (heading.number !== leadingNumber(file)) {
      add('aviso', full, `El encabezado dice "Capítulo ${heading.number}", pero el archivo empieza con ${leadingNumber(file)}.`)
    }
    const number = leadingNumber(file)
    if (numbers.has(number)) add('aviso', full, `Hay dos módulos con el número ${number}: ${numbers.get(number)} y ${file}.`)
    numbers.set(number, file)

    if (!linkedModules.has(slug)) {
      add('aviso', full, 'No está enlazado en ningún archivo de secciones/: no aparecerá en la lista de su sección.')
    }
    const firstLine = markdown.split(/\r?\n/).find((line) => line.trim() !== '') ?? ''
    if (!/^\[<- Volver a la sección\]\(\.\.\/secciones\/[^)]+\.md\)\s*$/.test(firstLine.trim())) {
      add('aviso', full, 'La primera línea debería ser "[<- Volver a la sección](../secciones/NN-*.md)".')
    }
    // Enlaces relativos a otras notas que no existen.
    for (const match of markdown.matchAll(/\]\(\.\.\/(secciones|modulos)\/([^)#]+)\.md(?:#[^)]*)?\)/g)) {
      const [, kind, target] = match
      const exists = kind === 'secciones' ? sectionSlugs.has(target) : moduleSlugs.has(target)
      if (!exists) add('error', full, `Enlace roto: ../${kind}/${target}.md no existe.`)
    }
  }

  // --- README: bloque "## Índice de secciones" ---
  const readme = path.join(courseDir, 'README.md')
  if (!existsSync(readme)) {
    add('aviso', readme, 'El curso no tiene README.md.')
  } else if (sectionSlugs.size > 0) {
    const text = read(readme)
    if (!/^## Índice de secciones\s*$/m.test(text)) {
      add('aviso', readme, 'Falta el bloque "## Índice de secciones".')
    } else {
      for (const slug of sectionSlugs) {
        if (!text.includes(`(secciones/${slug}.md)`)) {
          add('aviso', readme, `El "Índice de secciones" no enlaza secciones/${slug}.md.`)
        }
      }
    }
  }

  // --- Transcripciones sin síntesis (trabajo pendiente, no es un error) ---
  const pendingTranscripts = mdFiles(path.join(courseDir, 'transcripciones'))
    .filter((file) => ![...moduleSlugs].some((m) => leadingNumber(m) === leadingNumber(file)))
  for (const file of pendingTranscripts) {
    add('pendiente', path.join(courseDir, 'transcripciones', file), 'Transcripción sin síntesis en modulos/.')
  }

  const summary: CourseSummary = {
    id: courseId,
    category: categoryDir,
    inIndex,
    sections,
    modules: moduleSlugs.size,
    pendingTranscripts,
  }
  return { issues, summary }
}

function validate(onlyCourse?: string) {
  const issues: Issue[] = []
  const courses: CourseSummary[] = []
  const categories: string[] = []

  for (const categoryDir of dirs(NOTES_ROOT, CATEGORY_DIR)) {
    const indexFile = path.join(NOTES_ROOT, categoryDir, '_index.md')
    const courseDirs = dirs(path.join(NOTES_ROOT, categoryDir), COURSE_DIR)
    const rows = existsSync(indexFile) ? parseIndex(read(indexFile)) : []
    const indexed = new Set(rows.map((r) => r.id))

    if (!onlyCourse) {
      categories.push(categoryDir)
      if (!existsSync(indexFile)) {
        issues.push({
          level: courseDirs.length ? 'error' : 'aviso',
          file: rel(indexFile),
          message: `La categoría ${categoryDir} no tiene _index.md: la app no la mostrará${courseDirs.length ? ' completa' : ''}.`,
        })
      }
      for (const row of rows) {
        if (!courseDirs.includes(row.id)) {
          issues.push({ level: 'aviso', file: rel(indexFile), message: `La fila ${row.id} no tiene carpeta de curso.` })
        }
      }
    }

    for (const courseId of courseDirs) {
      if (onlyCourse && courseId !== onlyCourse) continue
      const result = validateCourse(categoryDir, courseId, indexed.has(courseId))
      issues.push(...result.issues)
      courses.push(result.summary)
    }
  }
  return { issues, courses, categories }
}

function printReport(issues: Issue[], out: (line: string) => void) {
  const order: Level[] = ['error', 'aviso', 'pendiente']
  const label: Record<Level, string> = { error: 'ERROR', aviso: 'AVISO', pendiente: 'PENDIENTE' }
  for (const level of order) {
    for (const issue of issues.filter((i) => i.level === level)) {
      out(`[${label[level]}] ${issue.file}: ${issue.message}`)
    }
  }
}

function printSummary(result: ReturnType<typeof validate>) {
  for (const category of result.categories) {
    const courses = result.courses.filter((c) => c.category === category)
    console.log(`${categoryName(category)} (${category}) — ${courses.length} curso(s)`)
    for (const c of courses) {
      console.log(`  ${c.id}: ${c.sections.length} sección(es), ${c.modules} capítulo(s)` +
        (c.pendingTranscripts.length ? `, ${c.pendingTranscripts.length} transcripción(es) pendiente(s)` : ''))
      for (const s of c.sections) console.log(`    · ${s.slug}: ${s.title} (${s.chapters} capítulos)`)
    }
  }
  console.log('')
}

/** Curso al que pertenece un archivo de las notas, o null si no es contenido que lee la app. */
function courseOfFile(filePath: string): { course?: string; category: string } | null {
  const relative = path.relative(NOTES_ROOT, path.resolve(filePath)).split(path.sep)
  if (relative[0] === '..' || !CATEGORY_DIR.test(relative[0] ?? '')) return null
  if (relative.length === 2 && relative[1] === '_index.md') return { category: relative[0] }
  if (relative.length >= 3 && COURSE_DIR.test(relative[1])) {
    const [, course, sub] = relative
    const relevant = sub === 'README.md' || ['secciones', 'modulos'].includes(sub)
    return relevant && filePath.endsWith('.md') ? { course, category: relative[0] } : null
  }
  return null
}

function runHook() {
  let input: { tool_input?: { file_path?: string } } = {}
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  } catch {
    process.exit(0) // entrada inesperada: el hook no debe estorbar
  }
  const filePath = input.tool_input?.file_path
  const target = filePath ? courseOfFile(filePath) : null
  if (!target) process.exit(0)

  const result = validate(target.course)
  // Solo errores y avisos (los "pendiente" no hacen falta a cada edición).
  const relevant = result.issues.filter((i) => i.level !== 'pendiente')
  if (relevant.length === 0) process.exit(0)

  const lines: string[] = []
  lines.push(`validar-contenido: ${target.course ?? target.category} tiene problemas de formato para la app web:`)
  printReport(relevant, (line) => lines.push(line))
  lines.push('Corrígelos si los causó esta edición (formato en app-doc-curso/.claude/skills/publicar-curso/SKILL.md).')
  process.stderr.write(lines.join('\n') + '\n')
  process.exit(2)
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--hook')) return runHook()

  const courseFlag = args.indexOf('--curso')
  const onlyCourse = courseFlag >= 0 ? args[courseFlag + 1] : undefined
  const result = validate(onlyCourse)

  if (onlyCourse && result.courses.length === 0) {
    console.error(`No existe el curso ${onlyCourse} en ninguna categoría.`)
    process.exit(1)
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    if (args.includes('--resumen')) printSummary(result)
    printReport(result.issues, (line) => console.log(line))
    const count = (level: Level) => result.issues.filter((i) => i.level === level).length
    console.log(`\n${count('error')} error(es), ${count('aviso')} aviso(s), ${count('pendiente')} pendiente(s).`)
  }
  process.exit(result.issues.some((i) => i.level === 'error') ? 1 : 0)
}

main()
