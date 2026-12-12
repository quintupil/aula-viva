import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Lo que admite un texto corto: énfasis, código, tachado y saltos de línea. */
const ALLOWED = ['p', 'em', 'strong', 'code', 'del', 'br']

/**
 * Markdown de una línea o un párrafo corto (el enunciado de una pregunta, una alternativa, un
 * feedback): `*cursiva*`, `**negrita**` y `` `código` ``, sin títulos, listas, enlaces ni
 * imágenes (se muestran como texto). Cada párrafo es un `span`, así se puede usar dentro de
 * un `p`, un `li` o un `label`.
 */
export function InlineMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      allowedElements={ALLOWED}
      unwrapDisallowed
      components={{
        // El primer párrafo sigue en la línea (junto a un ✓ o una etiqueta); los demás van debajo.
        p: ({ children }) => <span className="[&:not(:first-child)]:mt-2 [&:not(:first-child)]:block">{children}</span>,
        code: ({ children }) => <code className="rounded bg-slate-100 px-1 font-mono text-[0.9em] dark:bg-slate-800">{children}</code>,
      }}
    >
      {text}
    </ReactMarkdown>
  )
}
