# 13. Libros en PDF (fase 4)

Propuesta del 2026-12-10. **Estado: decisiones D12-a a D12-f aprobadas el 2026-12-10 (la recomendación de cada una); iteración 1 cumplida el 2026-12-10 (ver [Implementación](#implementación-de-la-iteración-1)); iteración 2 cumplida el 2026-12-11, con las decisiones D12-g a D12-i (ver [Iteración 2](#iteración-2-estudio-del-libro-2026-12-11)). Con eso se cumple el criterio de la fase.**

Retoma el diseño general del libro de [04](04-componentes.md), [05 § 5](05-flujos.md#5-libro-en-pdf) y [06 § Libro](06-tipos-de-cuaderno.md#-libro-en-pdf), y lo baja a lo que ya existe hoy.

## Qué se pide

Criterio de la fase en [08](08-plan-de-migracion.md): *subes un PDF con índice, se arma la estructura, procesas un capítulo y lo estudias con preguntas guía.*

## Qué existe hoy

| Pieza | Estado |
|---|---|
| Plantilla del sistema `book` | ✅ Niveles «Parte» → «Capítulo»; el capítulo acepta recursos `text`, `markdown` y `pdf` y su tarea es `summarize_book_chapter`. |
| Almacén de archivos | ✅ D10-c: el gateway guarda y sirve archivos (`@nestjs/storage`, volumen `files`, hasta 500 MB) con `?inline=1` para PDF. |
| Páginas en la estructura | ✅ `outline_nodes.page_start` y `page_end` existen desde la fase 1, sin uso. |
| Recurso hijo | ✅ `sources.parent_source_id` existe, sin uso. |
| Tarea `summarize_book_chapter` | 🟡 En el catálogo, pero sin páginas: no pide citarlas. |
| `extract_pdf_outline`, `extract_pdf_text`, `generate_study_guide` | ❌ Solo están en el enum `JOB_TASKS`. |
| Worker | ❌ No existe. Hoy todo trabajo es de `claude_code` por MCP. |
| Lector y lectura | ✅ Página del capítulo con cronómetro, «Leído», notas y adjuntos (D10, D11-a); sirve igual para un libro. |
| Biblioteca PDF | ❌ Ni en el backend ni en el frontend. |

## Flujo propuesto

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA
    participant GW as api-gateway
    participant CS as content-service
    participant W as worker
    participant CC as Claude Code (MCP)

    U->>SPA: Material «Libro» → sube el PDF
    GW->>GW: guarda el archivo (D10-c)
    GW->>CS: recurso pdf del material (file_id) + trabajo extract_pdf_outline (worker)
    W->>CS: toma el trabajo
    W->>W: lee el archivo: índice (bookmarks), etiquetas de página y texto por página
    W->>CS: guarda el texto por página y propone la estructura
    U->>SPA: revisa la propuesta (partes, capítulos, páginas) y la ajusta
    SPA->>CS: confirmar → nodos con page_start/page_end<br/>+ un recurso hijo por capítulo (texto de sus páginas)
    CS->>CS: encola summarize_book_chapter por capítulo
    CC->>CS: procesa como un capítulo de curso, citando páginas
    U->>SPA: lee el capítulo con el PDF en esa página, preguntas guía y síntesis
```

## Decisiones

✅ **D12-a. ¿Quién extrae el índice y el texto del PDF?** Es trabajo de CPU sobre archivos que pueden pesar cientos de MB.

| Opción | A favor | En contra |
|---|---|---|
| 1. El gateway, al subir | Ya tiene el archivo; sin contenedor nuevo. | Bloquea el proceso que atiende todo el HTTP; un PDF grande lo frena. |
| 2. **Un `worker` nuevo** (Nest standalone) | Lo que pedía la arquitectura ([02](02-contexto-y-contenedores.md)); toma trabajos `worker_local` de la misma cola, con lease; lo reutilizan las fases 5 (crawler) y 6 (embeddings y API de Claude). | Un contenedor más; necesita el volumen `files` (solo lectura). |
| 3. Claude Code por MCP | Sin código de extracción. | Claude Code no lee binarios por MCP; igual hay que extraer el texto en algún lado. |

Recomendación: **2**, con `unpdf` (pdf.js para Node) para el índice (`getOutline`), las etiquetas de página (`getPageLabels`) y el texto por página. El worker llama a content-service por TCP como el gateway y no tiene HTTP.

✅ **D12-b. ¿Dónde vive el texto extraído?**

| Opción | Qué implica |
|---|---|
| 1. Solo recursos hijos por capítulo | El texto de las páginas de cada capítulo en un `sources` hijo (`parent_source_id`). Simple, pero si corriges el rango de páginas hay que volver a leer el PDF. |
| 2. **Tabla `source_pages`** (`source_id`, `page`, `label`, `text`) **+ recursos hijos** | El texto por página queda una vez; confirmar o corregir la estructura arma los hijos desde la tabla, sin volver al PDF. La misma tabla sirve para buscar y citar en la fase 6 (`chunks`). |

Recomendación: **2**. El texto de cada hijo lleva marcas de página (`[p. 47]`) para que la síntesis cite.

✅ **D12-c. ¿La estructura se aplica sola o se confirma?**

Recomendación: **se propone y se confirma**, como el temario pegado: una pantalla con el árbol propuesto (parte, capítulo, página inicial y final), donde se puede renombrar, quitar (prólogo, índice, bibliografía) y corregir páginas antes de crear los nodos. Volver a confirmar no duplica: se combina por número, igual que `importOutline`.

✅ **D12-d. ¿Y si el PDF no trae índice?**

| Opción | Qué implica |
|---|---|
| 1. **Pegar el índice** con páginas | Una variante del temario pegado: `Parte 1: …`, `3. Título ....... 45`. Funciona con cualquier PDF, sin LLM. |
| 2. Claude Code lo deduce | Trabajo `extract_pdf_outline` para `claude_code` con el texto de las primeras páginas y una herramienta nueva `aula_proponer_estructura`. |

Recomendación: **1 en la iteración 1 y 2 después**. Un PDF escaneado (sin texto) queda en `failed` con el motivo «sin texto: requiere OCR»; el OCR queda fuera de la fase.

✅ **D12-e. ¿Con qué se muestra el PDF?**

| Opción | A favor | En contra |
|---|---|---|
| 1. **Visor del navegador** (`<iframe>` con `?inline=1#page=N`) | Cero dependencias; el gateway ya sirve el PDF con `Range`. | No se puede leer qué página miras ni seleccionar texto para una nota. |
| 2. `react-pdf` (pdf.js) | Página actual, selección de texto → nota con página, avance por páginas. | Dependencia pesada; más trabajo. |

Recomendación: **1 en la iteración 1**, **2 en la iteración 3** si la lectura con notas por página se usa.

✅ **D12-f. ¿Número de página impreso o del archivo?** Un libro numera desde el capítulo 1 (con romanos antes) y el PDF desde la portada.

Recomendación: guardar **el índice del archivo** en `page_start`/`page_end` (es lo que abre el visor) y **la etiqueta impresa** en `source_pages.label`. La síntesis cita la etiqueta (`p. 47`), que es la que figura en el libro.

## Cambios en el modelo

- `sources.file_id` (uuid, FK `files`, null): el PDF de un recurso `pdf`.
- `source_pages` (`source_id` FK cascade, `page` int, `label` varchar null, `text` text; PK `source_id, page`).
- `processing_jobs.processor` ya admite `worker_local` (CHECK desde la fase 2): el worker toma solo esos trabajos y Claude Code, los suyos.
- `summarize_book_chapter` v2: pide citar páginas (`(p. 47)`) en conceptos y citas, con la plantilla de síntesis de libro de [06](06-tipos-de-cuaderno.md#plantilla-de-síntesis-de-capítulo-de-libro).

## Iteraciones

| Iteración | Qué entrega | ¿Cambia la base? |
|---|---|---|
| 1. PDF con índice | Subir el PDF a un material «Libro»; worker con `extract_pdf_outline` (índice, etiquetas y texto por página); pantalla de propuesta y confirmación; nodos con páginas y un recurso hijo por capítulo, en cola; `summarize_book_chapter` v2 con páginas; el capítulo muestra el PDF en su página. Pegar el índice cuando no hay bookmarks. | Sí: `sources.file_id`, `source_pages`. |
| 2. Estudio del libro | `generate_study_guide` (ficha, tesis, mapa de la obra) para el material y `guiding_questions` por capítulo **antes** de leer; Claude Code deduce el índice sin bookmarks (`aula_proponer_estructura`). | No. |
| 3. Lector | `react-pdf`: página actual, «agregar a mis notas» con la página seleccionada, avance por páginas y plan de lectura (`reading_plan`). | Puede: avance por página. |

El criterio de la fase se cumple con las iteraciones 1 y 2.

## Implementación de la iteración 1

| Pieza | Dónde |
|---|---|
| Modelo | Migración `1797400000000-book-pdf`: `sources.file_id`, `sources.metadata`, `source_pages`. |
| Reglas puras | `content-service/book/book-rules.ts`: estructura desde los bookmarks (primer nivel con hijos = parte; los capítulos se numeran de corrido y cada uno termina donde empieza el siguiente), índice pegado (`3. Título ..... 45`, partes con número romano o arábigo, página impresa → página del archivo por la etiqueta o por el desfase; si un capítulo sin número choca con otro, se numeran todos de corrido), validación y texto del capítulo con `[p. N]`. |
| content-service | `BookService` (`book/`): subir o reemplazar el PDF (encola `extract_pdf_outline` para `worker_local`), vista del libro, índice pegado, confirmar (nodos por número, recurso hijo por capítulo, cola con `tasks[0]` del nivel; un capítulo ya procesado conserva su texto y se avisa) y los mensajes del worker (`content.worker.claim` con `SKIP LOCKED` y lease, `savePages` en lotes que renuevan el lease, `completePdf`, `fail`). |
| Worker | `src/worker/` (contexto de aplicación Nest, sin puertos): pregunta a content-service cada `WORKER_POLL_MS` (5 s), lee el archivo con el mismo `StorageModule` que el gateway (en Docker, el volumen `files`; desde que extrae imágenes, con escritura) y extrae con `unpdf`: bookmarks con la página resuelta, `getPageLabels` y el texto de 50 en 50 páginas. Una página con menos de 20 caracteres cuenta como sin texto. |
| Gateway | `BookController`: `GET /api/materials/:id/book`, `POST …/book/pdf` (solo PDF por sus primeros bytes; 415 si no), `GET …/book/pdf?inline=1` (con `Range`), `POST …/book/toc`, `POST …/book/confirm`. `GET /api/nodes/:id` trae `pdf: { page, pageEnd }`. |
| Tarea | `summarize_book_chapter` v2: cita `(p. N)` en conceptos, pasos, ejemplos y citas, con la plantilla de síntesis de libro. |
| Frontend | `BookPage` (`/cursos/:plataforma/:id/libro`, enlazada desde el material y desde «Estructura» si la plantilla acepta PDF): subida con avance, espera a la lectura (consulta cada 3 s), propuesta del índice o índice pegado (con desfase si el PDF no trae números), editor de títulos y páginas, confirmar. En el capítulo, `ChapterPdf` abre el PDF en un `iframe` en su primera página (`#page=N`, D12-e), solo al abrir su pestaña (al principio era una tarjeta que se desplegaba; ver [11](11-capitulo-recursos-notas-y-edicion.md)). |

Probado de punta a punta con un usuario desechable y PDFs generados: con índice y etiquetas (propuesta de 2 partes, 4 capítulos y etiquetas `i, ii, 1…`), sin índice (aviso; índice pegado con desfase), escaneado («requiere OCR», sin reintentos), reemplazo (el anterior se borra del disco), confirmar dos veces (la segunda no cambia textos ni encola), rangos inválidos (400), sin sesión (401) y borrar el cuaderno (los PDF se borran del disco).

### Traducir en vez de sintetizar (2026-12-10)

Los capítulos de un libro se **traducen** al español en vez de sintetizarse: la tarea `translate_book_chapter` entrega el capítulo completo, sin resumir, con las marcas `*[p. N]*`, el código tal cual y las referencias sin traducir. Se guarda como `summary` (es el texto que se estudia en la página del capítulo). La migración `1797500000000-translate-book-chapter` la agrega al CHECK de `processing_jobs.task`, la pone en la plantilla del sistema `book` y pasó a traducción los `summarize_book_chapter` que seguían en cola. `summarize_book_chapter` sigue disponible para plantillas propias.

Un capítulo puede pasar de 150 000 caracteres, más de lo que cabe en una respuesta de una herramienta MCP o en un solo guardado. Por eso `aula_tomar_trabajo` entrega el texto en partes de unos 30 000 caracteres (`splitText`, que corta antes de una marca de página o en un párrafo), `aula_leer_texto` da las siguientes y `aula_guardar_artefacto` con `agregar: true` suma cada parte al borrador. Leer y guardar renuevan el lease.

### Imágenes del PDF (2026-12-10)

El worker también saca las imágenes de cada página (`inspectPages` + `extractImages` de `unpdf`), descarta los íconos chicos (`keepImage`: menos de 500 × 120 px), las ordena de arriba hacia abajo y las guarda como PNG reducido a 1600 px de ancho (`sharp`, paleta) en el almacén de archivos, con su clave `xx/{uuid}`. Por eso el volumen `files` ya no se monta en solo lectura en el worker. content-service registra cada una en `files` (dueño = el del material) y en `content.source_page_images` (página, orden, ancho y alto; migración `1797600000000-book-images`); `purgeOrphans` no borra un archivo que use una imagen.

- **Texto del capítulo**: al final de cada página, `chapterText` agrega `[imagen N de la p. 47: /api/materials/<id>/book/images/<imageId>]`. `translate_book_chapter` v2 pone cada imagen como `![Figura X-Y. leyenda](URL)` justo antes de su leyenda (la imagen N con la leyenda N de la página); sin leyenda, con «Imagen de la p. N».
- **Servirlas**: `GET /api/materials/:id/book/images/:imageId` (content-service comprueba el dueño; `serveFile` en línea). El Markdown de la app las muestra al ancho de la columna, con fondo blanco y enlace a la imagen completa.
- **Volver a leer el PDF**: `POST …/book/reextract` (botón «Volver a leer el PDF») encola otro `extract_pdf_outline`; al tomarlo, `claim` borra las imágenes de la lectura anterior y le pasa al worker sus claves (`staleStorageKeys`) para borrarlas del disco. Desde el 2026-12-12, una imagen en la misma página y posición conserva su id (`previousImageIds`), así las URL que ya están en los textos y las traducciones siguen funcionando; la migración `1798100000000-relink-book-images` reparó las que se habían roto. La estructura no cambia. Reemplazar el PDF también borra sus imágenes.
- **Rearmar y reprocesar**: `POST …/book/rebuild {chapters?}` (tarjeta en la página del libro) vuelve a armar el texto de los capítulos indicados, o de todos, **aunque ya se hayan procesado**, y los pone en cola; lo generado se conserva hasta que llegue la versión nueva. Confirmar la estructura, en cambio, sigue sin tocar un capítulo procesado.
- En LB-001 salieron 106 imágenes (18,6 MB) de 613 páginas. Las imágenes vectoriales (dibujadas con trazos, no como mapa de bits) no se extraen.

Pendiente o conocido:

- La última página de un capítulo puede traer la imagen de apertura del siguiente (en LB-001, el mapa ilustrado de la p. 26 cae en el Capítulo 1).
- Un capítulo sin síntesis no tiene página propia (como en un curso), así que el PDF del capítulo se ve recién cuando se procesa.
- Un capítulo suelto (sin parte, como un prólogo) se guarda, pero el catálogo de la fase 1 solo muestra los capítulos dentro de una sección.
- ~~En la página del capítulo, la traducción aparece bajo el título «Síntesis».~~ Resuelto el 2026-12-19: en un libro la pestaña se llama «Texto».

### Reemplazar la estructura (2026-12-12)

Si el índice del PDF trae un nivel de más (en LB-002, los capítulos quedaron como partes y sus secciones como 154 capítulos), confirmar otro índice no basta: los nodos se combinan por número y los que sobran se conservan. Por eso `POST …/book/confirm` acepta `replace: true` (la casilla «Reemplazar la estructura actual» en la página del libro):

- En una sola transacción borra todos los nodos del material, sus textos y sus trabajos en cola, y crea los nuevos desde `source_pages`. No hay que subir ni volver a leer el PDF.
- Responde 409, sin cambiar nada, si algún nodo tiene algo que no se puede rearmar: un trabajo tomado, artefactos o notas, adjuntos, avance de lectura, preguntas o conceptos, o un recurso procesado o cargado a mano.
- La guía de estudio se rearma y se encola aunque ya exista, porque sale de la estructura.

## Iteración 2: estudio del libro (2026-12-11)

Decisiones (aprobadas el 2026-12-11, la recomendación de cada una):

- ✅ **D12-g. Preguntas guía dentro de la traducción.** `translate_book_chapter` v3 produce dos artefactos obligatorios: la traducción (`summary`) y las preguntas guía (`guiding_questions`), que Claude Code escribe al terminar la última parte, con el capítulo completo leído. Así hay una sola pasada por el texto. Los capítulos que ya se tradujeron las piden con la tarea aparte `generate_guiding_questions`.
- ✅ **D12-h. La guía de estudio se encola al confirmar.** Sale de un recurso de texto armado desde la estructura (`studyGuideText`): partes y capítulos con sus páginas impresas, las páginas antes del primer capítulo (las últimas 40: prefacio, introducción) y el comienzo de la primera página de cada capítulo. No es el libro entero: la guía se lee **antes** de empezar.
- ✅ **D12-i. Claude Code propone el índice** (D12-d, opción 2) con la herramienta `aula_proponer_estructura`. La propuesta se guarda donde el worker deja la de los bookmarks y se revisa y confirma igual.

| Pieza | Dónde |
|---|---|
| Modelo | Migración `1797700000000-book-study`: agrega `generate_guiding_questions` y `propose_book_outline` al CHECK de `processing_jobs.task`. Sin tablas nuevas. La guía de estudio y el pedido del índice son recursos `text` hijos del PDF, sin nodo, con `sources.metadata.bookRole` (`study_guide` o `outline_request`). La guía es un artefacto `study_guide` del material (sin nodo). |
| Reglas puras | `book-rules.ts`: `studyGuideText`, `outlineRequestText` (las primeras 30 páginas enteras y los primeros 120 caracteres de cada una de las demás, con la marca `[archivo 23 · p. 7]`), `outlineFromProposal` (cierra los rangos con `withClosedRanges` y valida) y `isNoOutlineWarning`. |
| Tareas | `task-catalog.ts`: `translate_book_chapter` v3, `generate_guiding_questions` v1, `generate_study_guide` v1 (ficha, tesis central, por qué leerlo, mapa de la obra, cómo leerlo y preguntas para antes de empezar, todo con páginas) y `propose_book_outline` v1, sin artefactos: `aula_completar_trabajo` exige haber llamado antes a `aula_proponer_estructura`. |
| content-service | `BookService`: al confirmar se encola la guía si cambió la estructura (un texto ya procesado se conserva, como en un capítulo); `studyGuide` la rearma y la encola aunque exista (409 si ya está en la cola); `guidingQuestions` encola las de los capítulos procesados (desde el 2026-12-11 el recurso conserva su estado, `keepsSourceStatus`: antes volvía a `pending` y el capítulo traducido se veía «sin traducir»; la migración `1798000000000-guiding-questions-keep-source` reparó los que quedaron así; se salta un capítulo con un trabajo activo o sin procesar); `requestOutline`. La vista del libro trae `proposalBy`, `outlineRequest`, `studyGuide` y el resumen de `guidingQuestions`. `ProcessingService.proposeOutline` guarda la propuesta en `pdf.metadata.outline` con `outlineBy: 'claude_code'`, junto con sus avisos (prefijo «Claude Code: »), y quita el aviso de «sin índice». Volver a leer el PDF conserva esa propuesta si el PDF sigue sin bookmarks. |
| Gateway | `POST /api/materials/:id/book/study-guide`, `…/book/guiding-questions {chapters?}`, `…/book/outline-request`. La herramienta MCP `aula_proponer_estructura` (`job_id`, `partes`, `capitulos` con `pagina_inicio` del archivo, `avisos`) responde con los rangos calculados. |
| Frontend | `BookPage`: «🤖 Pedir el índice a Claude Code» con su estado, la propuesta marcada por origen y la tarjeta «4. Estudio del libro» (estado de la guía, Generar o Regenerar, y «Generar las que faltan» para las preguntas guía). Mientras Claude Code tiene un trabajo del libro, la página pregunta cada 10 s. En la ficha del material, `BookStudyGuide` muestra la guía plegada. En el capítulo, `ChapterWorkspace` muestra las preguntas guía arriba, antes del PDF y de la traducción, y se pueden editar con historial (`guiding_questions` es un `ChapterEditableKind`). |

Probado de punta a punta en un stack aislado de Docker, con un PDF de 13 páginas sin bookmarks y Claude Code simulado por MCP:

- el pedido del índice (un segundo pedido da 409);
- los errores de `aula_proponer_estructura`: página fuera del PDF, números repetidos, guardar un artefacto o completar antes de proponer;
- la propuesta con y sin partes, y el aviso de «sin índice» que desaparece;
- confirmar: 3 capítulos y la guía en la cola, y la segunda vez no se encola nada;
- la guía en borrador y en Revisión;
- la traducción v3, que no se completa sin preguntas guía;
- las preguntas de un capítulo ya aprobado: se encolan, se procesan y se aprueban editándolas en el capítulo, y la traducción aprobada se conserva;
- regenerar la guía (la segunda vez da 409);
- volver a leer el PDF (la propuesta de Claude Code se conserva);
- sin sesión, 401.

Pendiente: un plan de lectura (`reading_plan`) y el lector con `react-pdf` quedan para la iteración 3, que es opcional.

## Riesgos

- **PDF enormes**: el worker lee página a página y guarda en lotes; un trabajo largo renueva su lease.
- **Índices raros**: bookmarks que apuntan a destinos con nombre en lugar de páginas (`getDestination`), o niveles de más (secciones dentro de capítulos). La propuesta toma los dos primeros niveles y avisa del resto.
- **Derechos**: el PDF y su texto se quedan en tu instancia; no salen salvo el texto de un capítulo cuando Claude Code lo procesa por MCP.
