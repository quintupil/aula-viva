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
import type { TranslationTarget } from '../studio/translation-rules.js';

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

const GUIDING_QUESTIONS_RULES = `- Son para leerlas **antes** del capítulo: orientan la lectura, no la evalúan. Escríbelas en **español**.
- Entre **5 y 8** preguntas, en el orden del capítulo, sobre sus ideas principales (no sobre detalles sueltos ni datos de memoria).
- Abiertas: «¿Por qué…?», «¿Qué diferencia hay entre…?», «¿Qué problema resuelve…?». Nada que se responda con sí o no.
- **Sin respuesta.** Cada pregunta termina con las páginas impresas donde se responde: \`(pp. 47–52)\` o \`(p. 47)\`, tomadas de las marcas \`[p. N]\` del texto.
- Solo preguntas que el capítulo responde: **no inventes** temas que el texto no trata.
- Al final, una línea con lo que conviene tener a mano o saber antes (un concepto de otro capítulo, una herramienta), solo si el texto lo deja claro.`;

const GUIDING_QUESTIONS_FORMAT = `# Preguntas guía: Capítulo {número}: {Título en español}

1. {pregunta abierta} (pp. {inicio}–{fin})
2. {pregunta abierta} (p. {n})

**Antes de empezar**: {lo que conviene saber o tener a mano; omite la línea si no aplica}`;

const GUIDING_QUESTIONS_OUTPUT = {
  kind: 'guiding_questions',
  label: 'Preguntas guía',
  required: true,
  description: 'Entre 5 y 8 preguntas abiertas en español para leer antes del capítulo, sin respuesta y con las páginas donde se responden.',
  format: GUIDING_QUESTIONS_FORMAT,
} as const;

/** `translate_text`: el idioma de destino depende del texto (`translationTarget`). */
export function translateTextTemplate(target: TranslationTarget): TaskTemplate {
  const lang = target === 'en' ? 'inglés' : 'español';
  const style = target === 'en' ? 'inglés claro y natural' : 'español neutro, claro y natural';
  const terms =
    target === 'en'
      ? `- Los términos técnicos van en su forma habitual en inglés. Si el texto trae el original entre paréntesis («replicación con líder (*leader-based replication*)»), escribe solo el término en inglés (*leader-based replication*), sin repetirlo.`
      : `- Los términos técnicos que se usan en inglés (APIs, productos, comandos, siglas) se dejan igual. Si un concepto tiene traducción habitual, úsala y, **la primera vez**, agrega el original entre paréntesis: «replicación con líder (*leader-based replication*)».`;
  return {
    task: 'translate_text',
    label: 'Traducir el texto',
    version: 2,
    processor: 'claude_code',
    instructions: `Traduces al **${lang}** el texto de un capítulo, **párrafo por párrafo**. La persona lo va a leer al lado del original, así que cada párrafo tiene que calzar con el suyo. **No sintetizas, no resumes y no omites nada.** Produces **un artefacto**: la traducción.

## Las marcas
- Cada bloque por traducir (un párrafo, un título, una lista, una tabla) viene después de su marca: \`[¶12]\`.
- Devuelve **cada bloque con su misma marca**, sola en la línea de arriba. No cambies los números, no juntes dos bloques bajo una marca y no te saltes ninguna.
- Lo que viene **sin marca** (código, imágenes, páginas sueltas como \`[p. 47]\`) no lo devuelvas: el sistema lo copia en su lugar. Úsalo solo como contexto.
- No escribas nada antes de la primera marca ni comentarios tuyos: iría a parar a la traducción.

## Cómo traducir
- Fiel y completo, en ${style}; respeta el tono del autor. No agregues explicaciones.
- Conserva el Markdown del bloque: \`###\` sigue siendo \`###\`, una lista sigue siendo lista con los mismos puntos, y la negrita, la cursiva y los enlaces quedan en su lugar.
- Si una marca de página o una imagen viene **dentro** de un párrafo («…the queue [p. 136] works…»), consérvala ahí, con la URL exacta.
${terms}
- Las referencias bibliográficas se copian como están, con su marca.
- Si un bloque ya está en ${lang}, devuélvelo igual.

## Textos largos
- Si viene en **varias partes**, traduce y guarda cada una antes de pedir la siguiente. Da lo mismo usar \`agregar\` o no: los párrafos se suman por su número, y volver a enviar uno lo reemplaza.
- Cada respuesta dice qué párrafos faltan. Al completar el trabajo, el sistema comprueba que estén todos.`,
    outputs: [
      {
        kind: 'translation',
        label: 'Traducción',
        required: true,
        description: `Cada bloque del texto en ${lang}, con su marca.`,
        format: `[¶1]
# {Título en ${lang}}

[¶3]
{párrafo 3 en ${lang}}

[¶4]
### {Subtítulo en ${lang}}`,
      },
    ],
  };
}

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
    version: 3,
    processor: 'claude_code',
    instructions: `Traduces al **español** un capítulo (o un tramo) de un libro, a partir de su texto extraído del PDF. **No sintetizas, no resumes y no omites contenido**: el resultado es el capítulo completo en español, en el mismo orden. Produces **dos artefactos**: la traducción, que se guarda como \`summary\` (es el texto que se estudia en la página del capítulo), y las preguntas guía del capítulo (\`guiding_questions\`).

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
- Una parte puede empezar o terminar a mitad de una sección: sigue el hilo sin repetir el título.

## Preguntas guía (\`guiding_questions\`)
Guárdalas **después de traducir la última parte**, cuando ya leíste el capítulo completo: abarcan todo el capítulo.
${GUIDING_QUESTIONS_RULES}`,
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
      GUIDING_QUESTIONS_OUTPUT,
    ],
  },
  {
    task: 'generate_guiding_questions',
    label: 'Generar preguntas guía',
    version: 1,
    processor: 'claude_code',
    instructions: `Preparas las **preguntas guía** de un capítulo de libro: las que se leen antes de empezar el capítulo, para leerlo con un propósito. El texto es el del capítulo, extraído del PDF y en su idioma original. Produces **un artefacto**: las preguntas guía.

## El texto
- Trae una marca al empezar cada página: \`[p. 47]\`. Es el número impreso en el libro; úsalo para las páginas de cada pregunta.
- Las marcas \`[imagen …]\` y los encabezados o pies de página repetidos no importan aquí.
- Si el texto viene en **varias partes**, léelas todas con aula_leer_texto **antes** de escribir, y guarda las preguntas una sola vez, al final (sin \`agregar\`).

## Preguntas guía (\`guiding_questions\`)
${GUIDING_QUESTIONS_RULES}`,
    outputs: [GUIDING_QUESTIONS_OUTPUT],
  },
  {
    task: 'generate_study_guide',
    label: 'Generar guía de estudio',
    version: 1,
    processor: 'claude_code',
    instructions: `Preparas la **guía de estudio** de un libro, para leerla **antes** de empezarlo (la inspección de SQ3R): de qué trata, qué sostiene, para quién es y cómo está organizado. Produces **un artefacto**: la guía de estudio.

## El texto
No es el libro completo. Trae tres cosas:
1. **La estructura**: partes y capítulos con sus páginas impresas.
2. **Las páginas antes del primer capítulo**: portada, créditos, índice, prefacio, introducción… con la marca \`[p. xi]\` al empezar cada una.
3. **El comienzo de cada capítulo**: su primera página, a veces cortada (\`[…]\`).

## Reglas
${COMMON_RULES}
- Saca la ficha, la tesis y el público **del prefacio o la introducción**, con la página: \`(p. xi)\`. Si el texto no dice algo (el autor, el público), escribe «No lo indica» en vez de suponerlo.
- El **mapa de la obra** sigue la estructura tal cual: cada parte con sus capítulos, sus páginas impresas y **una línea** de lo que trata cada capítulo según su comienzo o lo que dice el prefacio. Si no hay de dónde sacarlo, deja solo el título; no adivines por el título.
- «Cómo leerlo» recoge lo que el autor recomienda (por dónde empezar, qué capítulos son independientes, qué se puede saltar). Si no recomienda nada, omite la sección.
- Las preguntas para antes de empezar son 3 a 5, sobre el libro completo, **sin respuesta**.
- Los títulos de partes y capítulos van **en español**, con el original entre paréntesis si el libro está en otro idioma: «Datos replicados (*Replication*)».`,
    outputs: [
      {
        kind: 'study_guide',
        label: 'Guía de estudio',
        required: true,
        description: 'Ficha, tesis central, mapa de la obra y preguntas para antes de empezar, en español.',
        format: `# Guía de estudio: {Título del libro}

## Ficha
- **Autor**: {nombre, o «No lo indica»}
- **Tema**: {una línea}
- **Para quién es**: {público al que se dirige} (p. {n})
- **Qué hace falta saber antes**: {requisitos que menciona el autor, o «No lo indica»}

## Tesis central
{dos o tres frases: lo que sostiene o promete el libro} (p. {n})

## Por qué leerlo
- {lo que el autor dice que vas a poder hacer o entender} (p. {n})

## Mapa de la obra
### Parte {n}: {Título en español} ({Título original})
- **Capítulo {n}: {Título en español}** (págs. {inicio}–{fin}): {de qué trata, una línea}

## Cómo leerlo
- {recomendación del autor} (p. {n})

## Preguntas para antes de empezar
1. {pregunta sobre el libro completo, sin respuesta}`,
      },
    ],
  },
  {
    task: 'propose_book_outline',
    label: 'Proponer el índice del libro',
    version: 1,
    processor: 'claude_code',
    instructions: `El PDF de un libro no trae índice (bookmarks). Tu trabajo es **proponer su estructura** (partes y capítulos, con la página donde empieza cada capítulo) a partir del texto de sus páginas. **No guardas artefactos**: entregas la propuesta con **aula_proponer_estructura** y después completas el trabajo. La persona la revisa y la confirma en la web.

## El texto
- Cada página empieza con una marca con su número **del archivo** y, si el PDF lo trae, el **impreso**: \`[archivo 23 · p. 7]\`.
- Primero vienen las primeras páginas enteras (ahí suele estar el índice impreso: «Contents», «Índice», «Table of Contents»).
- Después, el **comienzo** de cada página siguiente: sirve para ver en qué página del archivo empieza de verdad cada capítulo («CHAPTER 3», «Capítulo 3», un título grande).

## Cómo armar la propuesta
- Usa el índice impreso para saber qué capítulos hay y en qué orden. Luego ubica la página **del archivo** donde empieza cada uno: búscala en los comienzos de página. Si el PDF trae números impresos, la marca te da la equivalencia; si no, calcula el desfase con un capítulo que encuentres y aplícalo al resto.
- \`pagina_inicio\` es **siempre la página del archivo**, nunca la impresa.
- Los capítulos se numeran como en el libro. Si el libro los agrupa en partes, ponlos dentro de su parte; lo que no está en ninguna parte (prólogo, apéndices) va en \`capitulos\` sueltos, numerado después del último capítulo.
- Deja fuera la portada, los créditos, el índice, los agradecimientos, la bibliografía y el índice alfabético. El prefacio o la introducción entran solo si tienen contenido de estudio.
- Títulos tal como aparecen en el libro, en su idioma.
- Si algo no queda claro (no encuentras dónde empieza un capítulo, el índice está incompleto), dilo en \`avisos\`: no lo inventes. Si no hay índice ni títulos reconocibles, usa aula_reportar_error.`,
    outputs: [],
  },
  translateTextTemplate('es'),
  {
    task: 'format_text',
    label: 'Formatear el texto',
    version: 1,
    processor: 'claude_code',
    instructions: `Dejas **legible** el texto de un capítulo, casi siempre la transcripción de una clase: el mismo contenido, bien puntuado y en párrafos. **No sintetizas, no resumes y no traduces.** Produces **un artefacto**: el texto formateado.

## Qué corriges
- **Puntuación y mayúsculas**, y las palabras que la transcripción cortó.
- **Párrafos**: une las líneas partidas a mitad de una frase (los subtítulos vienen así) y separa el texto en párrafos legibles, uno por idea.
- **Muletillas y repeticiones** del habla transcrita («o sea», «eh», «bueno, este...», «you know», «so» al empezar cada frase, frases repetidas por error): quítalas **sin cambiar el significado** de lo que se dijo.

## Qué no cambia
- El **idioma original**, el orden y las palabras de quien habla: es una limpieza, no una reescritura. Ante la duda, deja la frase como está.
- **Todo el contenido**: no cortes explicaciones, ejemplos, advertencias ni datos, y **no agregues nada** que no esté en el texto.
- Un nombre o un término que parezca mal transcrito se corrige solo si el propio texto deja claro cuál es; si no, se deja igual.
- El código, los comandos, los enlaces, las imágenes (con su URL **exacta**) y las marcas de página (\`[p. 47]\`) quedan tal cual, en su lugar.

## Forma
- Empieza con el título del texto (\`# \`); si no trae, usa el del nodo. Si debajo hay un enlace a la clase, consérvalo; **nunca inventes una URL**.
- Conserva los subtítulos que ya tenga. Agrega \`## \` solo cuando el tema cambia con claridad; un texto corto de un solo tema no los necesita.
- Si el texto viene en **varias partes**, el título va solo en la primera. Si una parte corta una frase por la mitad, no la completes tú: sigue en la siguiente.`,
    outputs: [
      {
        kind: 'formatted_text',
        label: 'Texto formateado',
        required: true,
        description: 'El texto completo, puntuado, en párrafos y sin muletillas, en su idioma original.',
        format: `# {Título del texto}

{párrafos casi textuales}

## {Tema, solo si cambia con claridad}

{párrafos casi textuales}`,
      },
    ],
  },
  {
    task: 'synthesize_text',
    label: 'Sintetizar el texto',
    version: 1,
    processor: 'claude_code',
    instructions: `Haces la **síntesis de estudio** del texto de un capítulo: reorganiza sus ideas para repasarlo sin releerlo. Produces **un artefacto**. (El resumen corto es otra tarea.)

## Reglas
${COMMON_RULES}
- Si el texto viene en **varias partes**, léelas todas con aula_leer_texto **antes** de escribir, y guarda una sola vez.
- El título es \`Capítulo {número}: {título en español}\` (del nodo del contexto). Sin número, solo el título.
- Si el texto trae marcas de página (\`[p. 47]\`), cita la página en cada concepto, paso y ejemplo: \`(p. 47)\`. Si no las trae, no pongas páginas.
- Normalmente bastan **entre 4 y 8 conceptos clave**. El desarrollo sigue el orden del autor.
- Una figura importante se puede incluir con su imagen: copia la URL **exacta** del texto.`,
    outputs: [{ kind: 'synthesis', label: 'Síntesis', required: true, description: 'Síntesis de estudio en español.', format: SUMMARY_FORMAT.replace('# {Título}', '# Capítulo {número}: {Título}') }],
  },
  {
    task: 'digest_text',
    label: 'Resumir el texto',
    version: 1,
    processor: 'claude_code',
    instructions: `Haces un **resumen corto** del texto de un capítulo: lo que alguien tiene que saber si lo lee en dos minutos. Produces **un artefacto**. (La síntesis por conceptos es otra tarea.)

## Reglas
${COMMON_RULES}
- Si el texto viene en **varias partes**, léelas todas con aula_leer_texto **antes** de escribir, y guarda una sola vez.
- Prosa corrida, **entre 150 y 400 palabras**, en 2 a 5 párrafos: de qué trata, qué sostiene y a qué conclusión llega, en el orden del texto.
- Cierra con 3 a 5 ideas para recordar, de una línea.
- Sin código, sin imágenes y sin «en este capítulo el autor explica…»: di la idea directamente.`,
    outputs: [
      {
        kind: 'digest',
        label: 'Resumen',
        required: true,
        description: 'Resumen corto en prosa, en español.',
        format: `# Resumen: {Título del capítulo en español}

{2 a 5 párrafos}

**Para recordar**
- {idea, una línea}`,
      },
    ],
  },
  {
    task: 'generate_quiz',
    label: 'Generar preguntas de prueba',
    version: 2,
    processor: 'claude_code',
    instructions: `Preparas **preguntas de prueba con alternativas** de un capítulo, para el banco de preguntas del material. El sistema las corrige solo: cada alternativa dice si es correcta y trae su **feedback**. Primero defines los **conceptos** del capítulo (lo que se mide) y después las preguntas, cada una ligada a uno o más conceptos. **No guardas artefactos**: entregas todo con **aula_guardar_preguntas** y después completas el trabajo. Quedan en borrador para revisarlas en la web.

## El texto
- Es el texto del capítulo, en su idioma original, o el que escribió la persona que estudia (un libro trae la marca \`[p. 47]\` al empezar cada página: es el número impreso). Las marcas \`[imagen …]\` y los encabezados o pies de página repetidos no importan aquí.
- Si viene en **varias partes**, léelas todas con aula_leer_texto **antes** de escribir: las preguntas abarcan el capítulo completo.
- Más abajo vienen **cuántas preguntas se piden** y lo que **ya tiene el banco** de este capítulo: sus conceptos y sus enunciados.

## Reglas
${COMMON_RULES}
- Todo en **español**: conceptos, enunciados, alternativas, feedback y explicación. Un término técnico con traducción habitual lleva el original entre paréntesis la primera vez: «linearizabilidad (*linearizability*)».

## Conceptos
- Entre **4 y 10** por capítulo: las ideas que alguien que estudió el capítulo tiene que dominar. Ni tan finos que sean un dato suelto, ni tan gruesos que sean el capítulo entero.
- **Reutiliza** los conceptos que ya existen (escribe su nombre tal cual en las preguntas) y en \`conceptos\` declara solo los nuevos.
- Cada concepto nuevo lleva una descripción de una o dos frases y sus páginas en \`referencias\`.

## Preguntas
- Haz la **cantidad pedida**. Repártelas entre los conceptos, priorizando los que tienen menos preguntas.
- **No repitas** un enunciado del banco ni preguntes lo mismo con otras palabras.
- Evalúan **comprensión**: por qué, qué pasa si, cuál es la diferencia, qué opción conviene en un caso. Evita los datos de memoria (fechas, nombres propios, cifras sueltas) salvo que sean centrales.
- Tipos: \`single_choice\` (3 a 6 alternativas, **una** correcta), \`multiple_choice\` (3 a 6, al menos una correcta y una incorrecta; dilo en el enunciado: «Selecciona todas las que…») y \`true_false\` (exactamente «Verdadero» y «Falso»). Prefiere \`single_choice\`.
- \`dificultad\`: 1 (recordar una idea explicada), 2 (aplicarla o distinguir entre ideas), 3 (razonar un caso que el texto no plantea igual, pero que se responde con él). Mezcla las tres.
- Los **distractores** son errores plausibles que comete quien leyó a medias, nunca opciones absurdas. Sin «todas las anteriores» ni «ninguna de las anteriores». La correcta no puede ser siempre la más larga ni estar siempre en el mismo lugar.
- **Feedback de cada alternativa**: en una incorrecta, por qué no lo es y cuál es la idea correcta (no basta con «Incorrecto»); en la correcta, por qué lo es.
- **Explicación** de la pregunta: el complemento que se muestra al responder, acierte o no. Agrega un matiz, una consecuencia o un ejemplo del texto; no repite el feedback.
- **Referencias**: las páginas donde repasar (\`"324–326"\`, tomadas de las marcas \`[p. N]\`) y, si ayuda, la sección. Sin marcas de página (una clase en video), usa la sección.
- Solo lo que el texto respalda: **no inventes** datos, casos ni afirmaciones.

## Cómo entregarlas
- Llama a **aula_guardar_preguntas** con \`conceptos\` (solo los nuevos) y \`preguntas\`. Si responde con errores, no se guardó nada: corrige y vuelve a llamar.
- Puedes entregar en varias llamadas (cada una suma preguntas). Para rehacer todo lo de este trabajo, usa \`reemplazar: true\`.
- Las preguntas que ya estaban en el banco se omiten y la respuesta lo dice. Cuando estén todas, completa el trabajo.`,
    outputs: [],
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
