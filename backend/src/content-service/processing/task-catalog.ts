/**
 * Catálogo de tareas (fase 3): cómo se procesa cada tarea de la cola. La plantilla de
 * material dice *qué* trabajo se encola en cada nivel (`levels[].tasks`); este catálogo dice
 * *cómo* hacerlo: reglas de redacción, artefactos que se esperan y su formato.
 *
 * `aula_tomar_trabajo` devuelve la plantilla con el trabajo, así la skill `aula-procesar` no
 * guarda reglas propias, y el worker con la API de Claude (fase 6) usará las mismas.
 * Solo las tareas de este catálogo las puede tomar un agente.
 */
import type { JobTask } from '../../contracts/content.contracts.js';
import type { TaskTemplate } from '../../contracts/processing.contracts.js';

const COMMON_RULES = `- **No inventes nada.** Todo lo que escribas tiene que estar en el texto del recurso. Si algo no queda claro, no lo completes de tu cosecha.
- Escribe en **español**, aunque el texto original esté en otro idioma. Los términos técnicos que normalmente no se traducen (nombres de APIs, comandos, palabras clave de código) se dejan como están.
- Prioriza la precisión y la densidad conceptual sobre la extensión.
- Los bloques de código van con su lenguaje (\`\`\`ts, \`\`\`bash...). Copia el código tal como aparece; no lo «mejores».`;

const SUMMARY_FORMAT = `# {Título}

## Conceptos clave
- **{Concepto}**: {definición breve, 1-2 líneas}
- **{Concepto}**: {definición breve, 1-2 líneas}

## Desarrollo
{explicación estructurada de las ideas principales, con subtítulos ### si hace falta}

## Ejemplos / casos prácticos
{ejemplos de código o casos relevantes; omite la sección si no los hubo}

## Puntos a recordar
- {idea memorable o accionable}
- {idea memorable o accionable}`;

const TEMPLATES: TaskTemplate[] = [
  {
    task: 'format_and_summarize',
    label: 'Formatear y sintetizar',
    version: 1,
    processor: 'claude_code',
    instructions: `Procesas la transcripción cruda de una clase (de un curso en video). Produces **dos artefactos**, en este orden: la transcripción formateada y la síntesis. El texto crudo no se toca: se conserva aparte.

## Reglas generales
${COMMON_RULES}

## 1. Transcripción formateada (\`formatted_transcript\`)
Limpieza **moderada**, ni mínima ni una reescritura libre:
- Mantén el contenido y el orden original casi textual. No resumas, no cortes información, no agregues nada que no se haya dicho.
- Conserva el **idioma original** (no traduzcas en este artefacto).
- Corrige la puntuación y separa el texto en párrafos legibles.
- Quita muletillas y repeticiones propias del habla transcrita («o sea», «eh», «bueno, este...», «you know», frases repetidas por error) sin cambiar el significado.
- Empieza con un \`# \` con el título de la clase (inférelo del contenido o usa el del nodo) y agrega \`## \` para las secciones temáticas que surjan del contenido. No fuerces divisiones si es un bloque continuo de un solo tema.
- Si la transcripción trae al inicio un enlace a la clase (\`[Título](https://...)\`), consérvalo debajo del título.

Tiene que poder leerse de corrido para repasar la clase; no es un resumen.

## 2. Síntesis (\`summary\`)
A partir del texto ya formateado, **siempre en español**:
- El título es \`Capítulo {número}: {título}\` (el número y el título del nodo del contexto). Sin número, solo el título.
- Si la transcripción trae un enlace a la clase, cópialo debajo del título con la URL intacta y el texto \`{número}. {título}\`. Si no lo trae, omite esa línea: **nunca inventes una URL**.
- Normalmente bastan **entre 4 y 8 conceptos clave**: calidad sobre cantidad.
- Los «puntos a recordar» son ideas memorables o accionables de la clase, no un resumen genérico de «de qué habló».
- Debe permitir repasar la clase sin releer la transcripción.
- No pongas enlaces de navegación («Volver a la sección»): la app los agrega.`,
    outputs: [
      {
        kind: 'formatted_transcript',
        label: 'Transcripción formateada',
        required: true,
        description: 'La transcripción completa, limpia y en párrafos, en su idioma original.',
        format: `# {Título de la clase}

[{número}. {Título}]({URL de la clase, solo si venía en la transcripción})

## {Tema}
{párrafos casi textuales}`,
      },
      {
        kind: 'summary',
        label: 'Síntesis',
        required: true,
        description: 'Síntesis de estudio en español.',
        format: SUMMARY_FORMAT.replace('# {Título}', '# Capítulo {número}: {Título}\n\n[{número}. {Título}]({URL de la clase, solo si venía en la transcripción})'),
      },
    ],
  },
  {
    task: 'summarize_book_chapter',
    label: 'Sintetizar capítulo de libro',
    version: 2,
    processor: 'claude_code',
    instructions: `Sintetizas un capítulo (o un tramo) de un libro a partir de su texto, extraído del PDF. Produces **un artefacto**: la síntesis.

## Reglas generales
${COMMON_RULES}

## El texto y sus páginas
- El texto trae una marca al empezar cada página: \`[p. 47]\`. Es el número impreso en el libro.
- **Toda afirmación lleva su página**: en los conceptos, en cada paso del argumento, en los ejemplos y en las citas, escribe la página de donde sale, así: \`(p. 47)\`. Si abarca varias, \`(pp. 47–49)\`.
- El texto extraído puede traer encabezados, pies de página o números sueltos repetidos en cada página: ignóralos.
- Si el texto se corta a mitad de una idea (el capítulo sigue en otro tramo), dilo en una línea al final en vez de completarlo.

## Síntesis (\`summary\`)
- El título es \`Capítulo {número}: {título}\` (del nodo del contexto), seguido del rango de páginas impresas entre paréntesis: \`(págs. 47–68)\`.
- **Idea central**: una o dos frases con lo que sostiene el autor en el capítulo.
- Normalmente bastan **entre 4 y 8 conceptos clave**, con la definición en palabras del libro.
- El «argumento paso a paso» sigue el orden del autor.
- Las **citas** son textuales y cortas (una o dos frases), entre comillas, solo si el texto las trae tal cual.
- Las **preguntas para repasar** son de recuperación activa y van **sin respuesta**.
- Si el texto cita figuras, tablas o listados, descríbelos en una línea en vez de omitirlos.
- «Para aplicar» solo si el capítulo permite una acción concreta; si no, omite la sección.`,
    outputs: [
      {
        kind: 'summary',
        label: 'Síntesis',
        required: true,
        description: 'Síntesis de estudio del capítulo, en español, con las páginas citadas.',
        format: `# Capítulo {número}: {Título} (págs. {inicio}–{fin})

## Idea central
{una o dos frases}

## Conceptos clave
- **{Concepto}** (p. {n}): {definición breve en palabras del libro}

## Argumento paso a paso
1. {premisa o paso} (p. {n})

## Ejemplos y casos que usa el autor
- {ejemplo} (p. {n})

## Citas para recordar
> «{cita textual corta}» (p. {n})

## Preguntas para repasar
- {pregunta, sin la respuesta}

## Para aplicar
- {acción concreta, si el capítulo la permite}`,
      },
    ],
  },
  {
    task: 'translate_book_chapter',
    label: 'Traducir capítulo de libro',
    version: 2,
    processor: 'claude_code',
    instructions: `Traduces al **español** un capítulo (o un tramo) de un libro, a partir de su texto extraído del PDF. **No sintetizas, no resumes y no omites contenido**: el resultado es el capítulo completo en español, en el mismo orden. Produces **un artefacto**, la traducción, que se guarda como \`summary\` (es el texto que se estudia en la página del capítulo).

## Cómo traducir
- Traducción **fiel y completa**: cada párrafo del original tiene su párrafo en español. No agregues explicaciones, comentarios ni notas tuyas.
- Español neutro, claro y natural; respeta el tono del autor.
- Los términos técnicos que normalmente se usan en inglés (nombres de APIs, productos, comandos, palabras clave de código, siglas como SQL o JSON) se dejan como están. Si un concepto tiene traducción habitual, úsala y, **la primera vez**, agrega el término original entre paréntesis: «replicación con líder (*leader-based replication*)».
- El código, los comandos, las consultas y las salidas de consola se copian **tal cual**, en bloques con su lenguaje (\`\`\`sql, \`\`\`json...). Solo se traducen los comentarios del código si están en prosa.
- Las citas textuales de otros autores se traducen y se mantienen como cita (\`>\`).
- Las referencias bibliográficas (listas de \`[1] Autor, «Título»…\`) **no se traducen**: se copian como están.

## El texto extraído
- El texto trae una marca al empezar cada página: \`[p. 47]\`. **Consérvala** en su lugar, sola en su línea y en cursiva: \`*[p. 47]*\`. Sirve para ubicar cada parte en el PDF.
- Quita lo que es ruido de la extracción: encabezados y pies de página repetidos, números de página sueltos, guiones de corte de palabra.
- Reconstruye la estructura con Markdown: los títulos de sección del capítulo como \`##\` y \`###\`, las listas como listas y las tablas como tablas.
- Si una figura o diagrama no viene como texto, deja su leyenda traducida en una línea: \`> **Figura 5-2.** …\`.

## Imágenes
- Al final de una página puede haber marcas como \`[imagen 1 de la p. 12: /api/materials/…/book/images/…]\`: son las imágenes de esa página, **de arriba hacia abajo**. No ves la imagen; solo sabes en qué página está y en qué orden.
- Pon **cada imagen justo antes de su leyenda** («Figure 1-2. …»), como imagen de Markdown con la leyenda traducida como texto alternativo, y deja la leyenda debajo:
  \`![Figura 1-2. Esquema relacional simple…](/api/materials/…/book/images/…)\`
  \`> **Figura 1-2.** Esquema relacional simple…\`
- En una página con varias leyendas, la imagen 1 va con la primera leyenda de la página, la 2 con la segunda, y así. Copia la URL **exacta** de la marca; no la inventes ni la cambies.
- Una imagen sin leyenda en su página va donde estaba su marca, con el texto alternativo \`Imagen de la p. N\`.
- La marca \`[imagen …]\` no se copia: se reemplaza por la imagen.

## Textos largos
- Si el trabajo dice que el texto viene en **varias partes**, tradúcelas en orden: guarda la traducción de la parte 1 con aula_guardar_artefacto y cada parte siguiente con \`agregar: true\` (pídela con aula_leer_texto). Completa el trabajo solo después de guardar la última.
- Una parte puede empezar o terminar a mitad de una sección: sigue el hilo sin repetir el título.`,
    outputs: [
      {
        kind: 'summary',
        label: 'Traducción',
        required: true,
        description: 'El capítulo completo traducido al español, con las marcas de página.',
        format: `# {Título del capítulo en español}

*[p. {n}]*

{texto traducido, párrafo por párrafo}

![Figura {n}-{m}. {leyenda traducida}]({URL exacta de la marca [imagen …]})
> **Figura {n}-{m}.** {leyenda traducida}

## {Sección traducida}

{texto traducido}`,
      },
    ],
  },
  {
    task: 'summarize_doc_page',
    label: 'Sintetizar página de documentación',
    version: 1,
    processor: 'claude_code',
    instructions: `Sintetizas una página de documentación técnica. Produces **un artefacto**: la síntesis.

## Reglas generales
${COMMON_RULES}

## Síntesis (\`summary\`)
- El título es el de la página (el del nodo del contexto).
- Normalmente bastan **entre 4 y 8 conceptos clave**: las APIs, opciones o ideas que la página introduce.
- En «Ejemplos / casos prácticos», conserva los fragmentos de código esenciales de la página, sin reescribirlos.
- Señala explícitamente las advertencias, limitaciones o cambios de versión que mencione la página.
- Los «puntos a recordar» son lo que hay que tener presente al usar lo que documenta la página.`,
    outputs: [
      {
        kind: 'summary',
        label: 'Síntesis',
        required: true,
        description: 'Síntesis de estudio de la página, en español.',
        format: SUMMARY_FORMAT,
      },
    ],
  },
];

const BY_TASK = new Map<JobTask, TaskTemplate>(TEMPLATES.map((t) => [t.task, t]));

/** La plantilla de una tarea, o undefined si ningún agente la procesa todavía. */
export const taskTemplate = (task: JobTask): TaskTemplate | undefined => BY_TASK.get(task);

/** Tareas que puede tomar un agente (las del catálogo). */
export const AGENT_TASKS: readonly JobTask[] = TEMPLATES.map((t) => t.task);

export const taskTemplates = (): readonly TaskTemplate[] => TEMPLATES;
