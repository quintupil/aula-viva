import type { ComponentProps } from 'react'
import ReactMarkdown from 'react-markdown'
import { Link } from 'react-router'
import remarkGfm from 'remark-gfm'
import { coursePath, findCourse } from '../content'
import { CodeBlock } from './CodeBlock'

/**
 * Traduce los enlaces relativos de las notas a rutas de la app:
 * `../secciones/X.md` y `secciones/X.md` → sección, `../modulos/X.md` → módulo,
 * `../notas/X.md` → nota, `../README.md` → ficha del curso. Devuelve null si no es un enlace interno conocido.
 */
const resolveNoteLink = (href: string, courseId: string): string | null => {
  const clean = href.split('#')[0]
  const found = findCourse(courseId)
  const base = found ? coursePath(found) : `/cursos/${courseId}`
  const section = /^(?:\.\.\/|\.\/)?secciones\/([^/]+)\.md$/.exec(clean)
  if (section) return `${base}/secciones/${section[1]}`
  const module = /^(?:\.\.\/|\.\/)?modulos\/([^/]+)\.md$/.exec(clean)
  if (module) return `${base}/modulos/${module[1]}`
  const note = /^(?:\.\.\/|\.\/)?notas\/([^/]+)\.md$/.exec(clean)
  if (note) return `${base}/notas/${note[1]}`
  if (/^(?:\.\.\/)?README\.md$/.test(clean)) return base
  return null
}

/** Imágenes (p. ej. las figuras de un libro): ancho de la columna, fondo blanco para el modo oscuro. */
function MarkdownImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  if (typeof src !== 'string') return null
  // Sin dirección: la marca «Subiendo imagen…» del editor.
  if (!src) return <em>{alt}</em>
  return (
    <a href={src} target="_blank" rel="noreferrer" className="my-4 block">
      <img src={src} alt={alt ?? ''} loading="lazy" className="mx-auto max-h-[80vh] max-w-full rounded border border-slate-200 bg-white p-2 dark:border-slate-700" />
    </a>
  )
}

export function Markdown({ markdown, courseId }: { markdown: string; courseId: string }) {
  const NoteLink = ({ href = '', children, ...rest }: ComponentProps<'a'>) => {
    const internal = resolveNoteLink(href, courseId)
    if (internal) return <Link to={internal}>{children}</Link>
    if (/^https?:\/\//.test(href)) {
      return (
        <a href={href} target="_blank" rel="noreferrer" {...rest}>
          {children}
        </a>
      )
    }
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    )
  }

  return (
    <article className="prose prose-slate max-w-none dark:prose-invert prose-headings:scroll-mt-20 prose-a:text-indigo-600 dark:prose-a:text-indigo-400 prose-table:text-sm prose-th:bg-slate-100 dark:prose-th:bg-slate-800 prose-th:px-3 prose-td:px-3 prose-code:before:content-none prose-code:after:content-none">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: NoteLink, pre: CodeBlock, img: MarkdownImage }}>
        {markdown}
      </ReactMarkdown>
    </article>
  )
}
