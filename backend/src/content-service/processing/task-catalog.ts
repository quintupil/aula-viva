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
    version: 1,
    processor: 'claude_code',
    instructions: `Sintetizas un capítulo (o un tramo) de un libro a partir de su texto. Produces **un artefacto**: la síntesis.

## Reglas generales
${COMMON_RULES}

## Síntesis (\`summary\`)
- El título es \`Capítulo {número}: {título}\` (del nodo del contexto). Sin número, solo el título.
- Normalmente bastan **entre 4 y 8 conceptos clave**.
- Respeta la estructura del autor: el «Desarrollo» sigue el orden de sus apartados, con un \`###\` por apartado importante.
- Si el texto cita figuras, tablas o listados, descríbelos en una línea en vez de omitirlos.
- Los «puntos a recordar» son ideas memorables o accionables, no un índice del capítulo.`,
    outputs: [
      {
        kind: 'summary',
        label: 'Síntesis',
        required: true,
        description: 'Síntesis de estudio del capítulo, en español.',
        format: SUMMARY_FORMAT.replace('# {Título}', '# Capítulo {número}: {Título}'),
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
