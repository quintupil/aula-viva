# C4 nivel 3: componentes (to-be)

## Lo implementado

Esta sección resume lo que ya está construido: fases 0 a 4 e iteraciones 1 a 3 de la fase 6 (revisado el 2026-12-19). Lo que viene desde [Propuesta original](#propuesta-original) es el **diseño inicial**, y no siempre coincide con lo construido. Los detalles de cada fase están en [08-plan-de-migracion.md](08-plan-de-migracion.md), [13](13-libros-pdf.md) y [14](14-pruebas-y-dominio.md).

### API REST del api-gateway

Todas las rutas llevan el prefijo `/api` y piden sesión, salvo `health`, `ready`, `auth/register` y `auth/login`. El gateway reenvía a cada microservicio por TCP (`sendRpc`, 5 s de timeout) y toma el `ownerId` de la sesión o del token de API. La [colección de Postman](../postman/aula-viva.postman_collection.json) trae todas las rutas listas para probar.

| Grupo | Rutas | Fase | Servicio |
|---|---|---|---|
| Salud | `GET /health`, `GET /ready` | 0 | gateway (`ready` consulta `auth.health` y `content.health`) |
| Sesión | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/password` | 0 y 2 | auth-service |
| Tokens de API | `GET /tokens`, `POST /tokens` (el token se ve una sola vez), `DELETE /tokens/:id`; solo con la cookie | 3 | auth-service `tokens/` |
| Catálogo | `GET /catalog` (categorías, cuadernos con materiales y planificados, plantillas, roadmap), `POST /import/catalog` (`aula migrar`) | 1, 2.5 y 2.6 | content-service `catalog/` |
| Roadmap | `POST /roadmap`, `PUT /roadmap/:id`, `DELETE /roadmap/:id` (el id es el del material) | 1 y 2.6 | `RoadmapService` |
| Tareas | `GET` y `POST /todos`, `POST /todos/bulk` (una por capítulo), `PUT` y `DELETE /todos/:id`, `POST /todos/:id/move` (arrastrar), `POST /todos/bulk/move` y `POST /todos/bulk/delete` (un grupo) | D16 | `TodoService` |
| Categorías | `POST /categories` | 2 | `NotebookService` |
| Cuadernos | `POST /notebooks`, `PATCH /notebooks/:id`, `DELETE /notebooks/:id` | 2.5 | `NotebookService` |
| Materiales | `POST /materials`, `PATCH /materials/:id` (también mueve de cuaderno), `POST /materials/:id/start` (empezar un planificado), `DELETE /materials/:id` | 2.5 y 2.6 | `NotebookService` |
| Plantillas | `GET /material-templates`, `POST /material-templates`, `PATCH /material-templates/:id`, `DELETE /material-templates/:id` | 2.5 | `TemplateService` |
| Estructura | `GET /materials/:id/outline`, `POST /materials/:id/outline/import` (temario de Udemy), `POST /materials/:id/nodes`, `PATCH /nodes/:id`, `DELETE /nodes/:id` | 2 y 2.5 | `OutlineService` |
| Notas | `POST /materials/:id/notes`, `PUT` y `DELETE /materials/:id/notes/:slug`; lo mismo en `/nodes/:id/notes` para un capítulo | 2.6 y D10 | `NoteService` |
| Laboratorios | `POST /materials/:id/labs`, `PUT` y `DELETE /materials/:id/labs/:slug`; lo mismo en `/nodes/:id/labs` para un capítulo | D14 | `NoteService` (`kind: 'lab'`) |
| Capítulo | `GET /nodes/:id`, `GET /nodes/:id/original` (texto original en Markdown, D14), `PUT /nodes/:id/artifacts/:kind` (editar; con `fromOriginal`, reemplaza el texto por el original), `GET …/:kind/versions`, `POST …/:kind/versions/:version/restore` | D10 | `ChapterService` |
| Textos a pedido | `GET /nodes/:id/texts`, `POST /nodes/:id/texts/:kind` (`formatted_text`, `translation`, `synthesis` o `digest`), `GET` y `PUT /nodes/:id/comparison` (original y traducción, párrafo a párrafo) | D15 | `TextService` |
| Lectura y avance | `POST /nodes/:id/reading-sessions`, `POST /reading-sessions/:id/beat`, `PUT` y `DELETE /nodes/:id/read`, `GET /materials/:id/reading`, `GET /progress?tz=` | D11 | `ReadingService`, `ProgressService` |
| Adjuntos | `GET /attachments/limits`; `GET` y `POST /nodes/:id/attachments`, `POST /nodes/:id/links`, `PUT /nodes/:id/attachments/order` (y lo mismo en `/materials/:id/…`); `PATCH` y `DELETE /attachments/:id`, `GET /attachments/:id/download` | D10 | gateway (archivos) y `AttachmentService` (metadatos) |
| Libro en PDF | Bajo `/materials/:id/book`: `GET`, `POST` y `GET …/pdf`, `GET …/images/:imageId`, `POST …/toc`, `…/confirm` (con `replace` para rehacer la estructura), `…/reextract`, `…/rebuild`, `…/study-guide`, `…/guiding-questions`, `…/outline-request` | 4 | `BookService` |
| Banco de preguntas | `GET /materials/:id/questions/bank`, `POST /materials/:id/questions/generate`, `GET /materials/:id/questions/quality`, `GET /review/questions`, `POST /questions/approve`, `POST /questions/discard`, `GET` y `PUT /questions/:id`, `POST /questions/:id/retire`, `POST /questions/:id/restore` | 6 | `QuestionBankService`, `QuestionEditService`, `QuizService` (calidad) |
| Pruebas | `GET /materials/:id/quizzes?tz=` (recetas, historial y estadística), `POST /materials/:id/quiz-blueprints`, `PUT` y `DELETE /quiz-blueprints/:id`, `POST /quiz-sessions`, `GET /quiz-sessions/:id`, `PUT /quiz-sessions/:id/items/:itemId`, `POST …/submit`, `POST …/repeat` | 6 | `QuizService` |
| Recursos | `POST /nodes/:id/transcript` (texto, `.vtt`, `.srt`), `GET /sources/:id`, `POST /sources/:id/reprocess`, `POST /sources/:id/discard` | 2 | `QueueService` |
| Cola | `GET /jobs?status=&materialId=&notebookId=`, `POST /jobs/:id/retry`, `POST /jobs/:id/cancel` | 2 | `QueueService` |
| Revisión | `GET /review?materialId=&notebookId=`, `POST /artifacts/:id/approve` (tal cual o editado), `POST /artifacts/:id/discard` | 2 | `ReviewService` |

### Herramientas MCP

El servidor está en `/mcp`, fuera del prefijo `/api`. Un token de API necesita el scope `jobs:process`. El código está en `api-gateway/mcp/aula-tools.ts`.

| Herramienta | Para qué |
|---|---|
| `aula_listar_pendientes` | Trabajos en cola (`task?`, `material?`, `limit?`). |
| `aula_tomar_trabajo` | Toma uno con lease y entrega contexto, instrucciones, formato y la parte 1 del texto. |
| `aula_leer_texto` | Otra parte de un texto largo (`parte`). |
| `aula_guardar_artefacto` | Guarda un artefacto en borrador; con `agregar: true`, suma una parte. Una traducción por párrafos (`translate_text`) siempre suma, por número. |
| `aula_proponer_estructura` | Solo `propose_book_outline`: el índice de un libro sin bookmarks. |
| `aula_guardar_preguntas` | Solo `generate_quiz`: conceptos y preguntas con feedback. |
| `aula_completar_trabajo` | Cierra el trabajo; exige lo obligatorio de la tarea. |
| `aula_reportar_error` | Libera el trabajo o lo deja fallido. |
| `aula_renovar_lease` | Extiende el lease. |

### Módulos del backend

```text
backend/src/
├── contracts/          patrones de mensaje, DTOs y vistas compartidos
├── api-gateway/        HTTP :3000
│   ├── auth/           cookie, tokens de API y scopes
│   ├── content/        controladores catalog, studio, attachments, book y study; FileJanitor
│   ├── mcp/            herramientas aula_* y su formato Markdown
│   └── health/, rpc/   salud y sendRpc
├── auth-service/       TCP :3001: users/, tokens/
├── content-service/    TCP :3002
│   ├── catalog/        importación, catálogo y roadmap
│   ├── studio/         cuadernos, plantillas, estructura, cola, revisión, notas, capítulo, lectura, adjuntos
│   ├── processing/     tomar, guardar y completar trabajos; catálogo de tareas
│   ├── book/           libros en PDF y mensajes del worker
│   ├── progress/       avance para el roadmap
│   └── study/          banco de preguntas y pruebas
└── worker/             sin puertos: trabajos worker_local (texto e imágenes de los PDF)
```

Las reglas puras de cada módulo están en archivos `*-rules.ts`, con sus pruebas al lado.

### Pantallas del frontend

| Ruta | Pantalla | Fase |
|---|---|---|
| `/login`, `/register` | Inicio de sesión y registro | 0 |
| `/` | Mis cuadernos, por categoría | 2.5 |
| `/cuadernos/nuevo` | Cuaderno nuevo | 2.5 |
| `/cuadernos/:slug` | Ficha del cuaderno: materiales, «+ Agregar material» y su «🗺️ Roadmap» con «▶ Empezar» | 2.5, 2.6 y D11 |
| `/cuadernos/:slug/nuevo?plantilla=` | Material nuevo en ese cuaderno | 2.5 |
| `/plantillas` | Plantillas de material: ver, duplicar, crear, editar, borrar | 2.5 |
| `/roadmap` (`?cuaderno=<id>`, `?vista=lista`) | Roadmap: «Avance» (visor) o «Lista» | 1, 2.6 y D11 |
| `/cursos/:plantilla` | Materiales de una plantilla por categoría | 1 y 2.5 |
| `/cursos/:plantilla/nuevo` | Material nuevo («+ Nuevo curso de Udemy») | 2 y 2.5 |
| `/cursos/:plantilla/:código` | Ficha del material | 1 |
| `/cursos/:plantilla/:código/editar` | Editar, mover de cuaderno o borrar el material | 2 y 2.5 |
| `/cursos/:plantilla/:código/estructura` | Estructura genérica con las etiquetas de la plantilla, temario pegado y carga de textos | 2 y 2.5 |
| `/cursos/:plantilla/:código/libro` | PDF del libro, índice, capítulos y estudio | 4 |
| `/cursos/:plantilla/:código/pruebas` (`?vista=nueva\|recetas\|historial\|dominio\|calidad`) | Armar pruebas y pedir preguntas, recetas, historial, qué reforzar y calidad del banco | 6 y D14 |
| `/cursos/:plantilla/:código/pruebas/:prueba` | Prueba en curso o su resultado | 6 |
| `/cursos/:plantilla/:código/secciones/:sec` | Lectura de una sección | 1 |
| `/cursos/:plantilla/:código/modulos/:mod` (`?vista=`) | Capítulo: barra de lectura y pestañas de texto, repaso (`?vista=repaso`: pedir, configurar y hacer las preguntas del capítulo), preguntas guía, PDF, transcripción, laboratorios, notas y archivos. Un capítulo sin texto se escribe aquí, en blanco o desde su texto original. En la pestaña Texto, `?texto=` elige la traducción, la síntesis, el resumen o la comparación | 1, D10, D11, D14, D15 y 4 |
| `/cursos/:plantilla/:código/notas/nueva`, `/notas/:nota`, `/notas/:nota/editar` | Notas del material | 1 y 2.6 |
| `/cursos/:plantilla/:código/laboratorios/nuevo`, `/laboratorios/:lab`, `/laboratorios/:lab/editar` | Laboratorios del material | D14 |
| `/tareas` (`?vista=tabla`, `?agrupar=no`, `?de=`, `?curso=`, `?cuaderno=`, `?material=`, `?seccion=`, `?capitulo=`) | Tablero de tareas: se arrastran, sueltas o por grupo (material y sección), entre Backlog, Por hacer, Haciendo y Hecho | D16 |
| `/cola` (`?estado=`, `?material=`), `/revision`, `/cuenta` | Cola de trabajos (por defecto, solo los pendientes; `?estado=todos` o un estado para el resto; «↻ Actualizar» vuelve a pedir la lista), revisión de borradores (artefactos y preguntas), contraseña y tokens de API | 2, 3 y 6 |

Redirecciones: `/cursos/:id/*` (sin plantilla, fase 0) y `/cursos/:plantilla/roadmap` (antes de la fase 2.6).

## Propuesta original

Diseño inicial, anterior a la fase 1. Sirve para entender el porqué y lo que falta (fase 5, flashcards, RAG). Diferencias con lo construido:

| Propuesta | Lo construido |
|---|---|
| Interfaz `FileStorage` propia | `@nestjs/storage` (`LocalDisk`; se puede cambiar por `S3Disk`) |
| La CLI vive en el backend (`src/cli/`) | Scripts en `frontend/scripts/`, con los parsers de `parse.ts` |
| El worker escucha con `LISTEN/NOTIFY` y lee la base | Pregunta a content-service por TCP cada `WORKER_POLL_MS`; no se conecta a la base |
| TanStack Query, dnd-kit y `react-pdf` | Catálogo en memoria (`src/content/`) y el visor de PDF del navegador |
| Rutas `/cuadernos/:id/estudio` y `/ajustes/tokens` | `/cursos/:plantilla/:código/pruebas` y `/cuenta` |
| Herramientas `aula_leer_paginas_pdf` y `aula_crear_recursos` | `aula_leer_texto`; los recursos por capítulo los crea content-service al confirmar la estructura |

## Estructura del backend (propuesta)

Sigue siendo **un proyecto Nest con varios puntos de entrada**, como hoy:

```text
backend/src/
├── contracts/
│   ├── auth.contracts.ts          (existe; + verifyToken)
│   └── content.contracts.ts       (nuevo: patrones content.*, DTOs, tipos)
├── api-gateway/                   HTTP :3000
│   ├── auth/                      (existe; + autenticación por Bearer token)
│   ├── notebooks/                 controladores REST de cuadernos y estructura
│   ├── sources/                   recursos y subida multipart
│   ├── artifacts/                 lectura, edición y aprobación
│   ├── jobs/                      cola visible y reintentos
│   ├── study/                     flashcards, repasos, pruebas (fase 6)
│   ├── storage/                   FileStorage (volumen local o S3)
│   └── mcp/                       servidor MCP en /mcp
├── auth-service/                  TCP :3001 (existe; + api_tokens)
├── content-service/               TCP :3002 (nuevo)
│   ├── notebooks/  outline/  sources/  artifacts/  jobs/  study/
│   ├── views/                     sección consolidada, avance
│   └── migrations/
├── worker/                        proceso en segundo plano (nuevo)
│   ├── job-runner.ts              bucle: tomar → ejecutar → completar
│   └── handlers/                  pdf, docs-crawler, chunking, llm (fase 6)
├── cli/                           CLI aula (nuevo)
│   ├── commands/                  importar, migrar, exportar
│   └── content-format/            parse.ts y validador, movidos desde el frontend
└── shared/                        utilidades sin dependencias de Nest
```

## api-gateway (propuesta)

```mermaid
flowchart TB
    spa["SPA"]
    cli["CLI aula"]
    cc["Claude Code"]

    subgraph gw ["api-gateway"]
        guard["<b>Guard global</b><br/>CookieAuth  o  BearerTokenAuth"]
        rest["<b>Controladores REST</b><br/>notebooks · outline · sources<br/>artifacts · jobs · study"]
        upload["<b>UploadController</b><br/>multipart, límite de tamaño,<br/>tipo MIME permitido"]
        mcp["<b>McpController</b><br/>/mcp Streamable HTTP<br/>herramientas aula_*"]
        storage["<b>FileStorage</b><br/>LocalVolumeStorage | S3Storage"]
        cclient["<b>ContentClient</b><br/>ClientProxy TCP<br/>timeout, RPC→HTTP"]
        aclient["<b>AuthClient</b> (existe)"]
    end

    content["content-service"]
    auth["auth-service"]
    files[("archivos")]

    spa --> guard
    cli --> guard
    cc --> guard
    guard --> aclient
    guard --> rest
    guard --> upload
    guard --> mcp
    upload --> storage
    storage --> files
    rest --> cclient
    upload -- "solo metadatos<br/>(file_id, sha256)" --> cclient
    mcp --> cclient
    cclient -- TCP --> content
    aclient -- TCP --> auth

    classDef comp fill:#438dd5,color:#fff,stroke:#2e6295
    classDef ext fill:#999,color:#fff,stroke:#6b6b6b
    class guard,rest,upload,mcp,storage,cclient,aclient comp
    class spa,cli,cc,content,auth,files ext
```

- **Los bytes no viajan por TCP.** El gateway guarda el archivo y le pasa al `content-service` solo la referencia.
- El MCP es otra "cara" de los mismos casos de uso: no tiene lógica propia.

### API REST (propuesta)

| Recurso | Endpoints |
|---|---|
| Categorías | `GET/POST /api/categories`, `PATCH/DELETE /api/categories/:id` |
| Cuadernos | `GET /api/notebooks?type=&status=&category=`, `POST /api/notebooks`, `GET/PATCH/DELETE /api/notebooks/:id`, `GET /api/notebooks/:id/progress` |
| Estructura | `GET /api/notebooks/:id/outline` (árbol), `POST /api/notebooks/:id/outline/import` (pegar el temario de Udemy o el índice de un libro), `POST /api/notebooks/:id/nodes`, `PATCH/DELETE /api/nodes/:id`, `POST /api/nodes/:id/move` |
| Recursos | `POST /api/notebooks/:id/sources` (texto o URL), `POST /api/notebooks/:id/sources/upload` (PDF, `.md`, `.txt`, `.vtt`, `.srt`; uno o varios), `GET /api/sources?status=&notebook=`, `GET /api/sources/:id`, `POST /api/sources/:id/reprocess`, `POST /api/sources/:id/discard` |
| Artefactos | `GET /api/nodes/:id/artifacts`, `GET /api/nodes/:id/view` (sección consolidada), `GET /api/artifacts/:id/versions`, `PATCH /api/artifacts/:id` (editar → nueva versión), `POST /api/artifacts/:id/approve` |
| Trabajos | `GET /api/jobs?status=`, `POST /api/jobs/:id/retry`, `POST /api/jobs/:id/cancel`, `POST /api/notebooks/:id/generate` (`{ kind: flashcards \| quiz \| study_guide }`) |
| Estudio | `GET /api/study/due`, `POST /api/study/reviews`, `GET /api/notebooks/:id/quiz`, `POST /api/quiz/:id/attempts` |
| Tokens | `GET/POST /api/tokens`, `DELETE /api/tokens/:id` (el token se muestra una sola vez) |

### Herramientas MCP (propuesta)

Pensadas para que la skill trabaje con poco contexto y sin conocer el esquema:

| Herramienta | Entrada | Salida |
|---|---|---|
| `aula_listar_pendientes` | `task?`, `notebook?`, `limit?` | Trabajos en cola: id, tarea, cuaderno, ruta del nodo ("Sección 3 › Capítulo 12"). |
| `aula_tomar_trabajo` | `job_id` o `task` (el siguiente) | El trabajo con su lease, el texto crudo, el contexto (cuaderno, nodo, hermanos) y la **plantilla** de salida esperada. |
| `aula_leer_paginas_pdf` | `source_id`, `desde`, `hasta` | Texto extraído por página (para libros largos, por tramos). |
| `aula_guardar_artefacto` | `job_id`, `kind`, `title`, `content_md`, `source_refs?` | Id y versión del artefacto (queda en `borrador`). |
| `aula_proponer_estructura` | `job_id`, `nodos[]` | Crea o actualiza el árbol (PDF y documentación). |
| `aula_crear_recursos` | `job_id`, `recursos[]` | Recursos hijos (un capítulo del PDF, una página de docs), en `pendiente`. |
| `aula_completar_trabajo` | `job_id`, `resumen?` | Cierra el trabajo; el recurso pasa a `procesado`. |
| `aula_reportar_error` | `job_id`, `mensaje` | Libera el trabajo o lo marca `fallido` según los intentos. |
| `aula_renovar_lease` | `job_id` | Extiende el lease en trabajos largos. |
| `aula_buscar` (fase 6) | `notebook`, `consulta` | Fragmentos relevantes con su ubicación, para citar. |

## content-service (propuesta)

```mermaid
flowchart TB
    gw["api-gateway"]
    subgraph cs ["content-service"]
        ctrl["<b>Controladores TCP</b><br/>@MessagePattern content.*"]
        uc["<b>Casos de uso</b><br/>CrearCuaderno · EditarEstructura<br/>IngerirRecurso · TomarTrabajo<br/>GuardarArtefacto · CompletarTrabajo<br/>AprobarArtefacto · Reprocesar"]
        sm["<b>Reglas de estado</b><br/>transiciones válidas de<br/>recurso, trabajo y artefacto"]
        tpl["<b>Catálogo de tareas</b><br/>task → plantilla de salida,<br/>procesador permitido, reintentos"]
        views["<b>Vistas</b><br/>sección consolidada,<br/>avance, cola"]
        repos["<b>Repositorios TypeORM</b>"]
        outbox["<b>Notificador</b><br/>NOTIFY jobs_available"]
    end
    db[("PostgreSQL")]

    gw -- TCP --> ctrl
    ctrl --> uc
    uc --> sm
    uc --> tpl
    uc --> repos
    uc --> outbox
    ctrl --> views
    views --> repos
    repos --> db
    outbox --> db

    classDef comp fill:#438dd5,color:#fff,stroke:#2e6295
    classDef ext fill:#999,color:#fff,stroke:#6b6b6b
    classDef store fill:#2e7d32,color:#fff,stroke:#1b5e20
    class ctrl,uc,sm,tpl,views,repos,outbox comp
    class gw ext
    class db store
```

**`IngerirRecurso`** es la pieza clave: la usan la web, la CLI, la migración y el crawler. En una sola transacción:

1. Calcula el `checksum`. Si ya existe un recurso con ese `origin_path` o contenido, lo actualiza o lo ignora.
2. Crea o actualiza el `source` en `pendiente` (o en `procesado`, si viene marcado como ya sintetizado).
3. Encola el trabajo que corresponde al tipo de recurso y de cuaderno.
4. Emite `NOTIFY`.

El **catálogo de tareas** decide qué trabajo genera cada recurso:

| Cuaderno | Recurso | Primer trabajo | Procesador inicial |
|---|---|---|---|
| `udemy` | `transcripcion` | `format_and_summarize` | `claude_code` |
| cualquiera | `markdown` sin sintetizar | `format_and_summarize` | `claude_code` |
| `libro` | `pdf` | `extract_pdf_outline` → por capítulo `summarize_book_chapter` | `worker_local` → `claude_code` |
| `documentacion` | `url` (raíz) | `discover_docs` → por página `capture_doc_page` → `summarize_doc_page` | `worker_local` → `claude_code` |

## worker (propuesta)

```mermaid
flowchart LR
    db[("cola en Postgres")] -- "LISTEN + SKIP LOCKED" --> runner["<b>JobRunner</b><br/>toma trabajos de processor<br/>worker_local / worker_api"]
    runner --> pdf["<b>PdfHandler</b><br/>pdf.js / unpdf: tabla de contenidos,<br/>texto por página"]
    runner --> crawl["<b>DocsHandler</b><br/>llms.txt → sitemap → nav<br/>HTML → Markdown"]
    runner --> chunk["<b>ChunkHandler</b><br/>fragmenta y calcula embeddings"]
    runner -. "fase 6" .-> llm["<b>LlmHandler</b><br/>API de Claude con las<br/>mismas plantillas que la skill"]
    pdf --> cs["content-service<br/>(casos de uso, vía TCP)"]
    crawl --> cs
    chunk --> cs
    llm -.-> cs
```

El worker **no escribe en las tablas directamente** salvo para tomar el trabajo. Los resultados los guarda llamando al `content-service`, igual que la skill.

## Frontend (propuesta)

```mermaid
flowchart TB
    subgraph spa ["SPA React"]
        router["Router"]
        subgraph pages ["Pantallas"]
            home["<b>Mis cuadernos</b><br/>tarjetas por tipo y estado,<br/>roadmap = planificados"]
            wizard["<b>Nuevo cuaderno</b><br/>asistente según el tipo"]
            nb["<b>Cuaderno</b><br/>pestañas: Contenido · Estructura<br/>Recursos · Estudio · Actividad"]
            udemy["<b>Carga de transcripciones</b><br/>tabla de capítulos con estado,<br/>arrastrar varios archivos"]
            book["<b>Lector de libro</b><br/>visor PDF + notas por capítulo<br/>+ plan de lectura"]
            docs["<b>Explorador de documentación</b><br/>páginas descubiertas,<br/>elegir qué estudiar"]
            review["<b>Revisión</b><br/>crudo vs. generado,<br/>editar y aprobar"]
            queue["<b>Cola</b><br/>trabajos y errores"]
            study["<b>Estudio</b><br/>flashcards, pruebas, chat"]
        end
        subgraph shared ["Componentes"]
            tree["OutlineEditor<br/>(árbol arrastrable)"]
            mdedit["MarkdownEditor / Markdown"]
            badge["StatusBadge por estado"]
            dropzone["Dropzone multiarchivo"]
        end
        data["<b>Capa de datos</b><br/>TanStack Query + cliente /api"]
    end
    gw["api-gateway"]

    router --> pages
    pages --> shared
    pages --> data
    data --> gw
```

Bibliotecas sugeridas:

- **TanStack Query**: caché y sondeo del estado de los trabajos.
- **dnd-kit**: el árbol de la estructura.
- **CodeMirror** o **MDXEditor**: editar Markdown.
- **react-pdf** (pdf.js): visor del libro.

Se reutilizan `Markdown.tsx`, `Layout`, `ui.tsx`, `MultiFilter` y la autenticación actual.

### Rutas propuestas

| Ruta | Pantalla |
|---|---|
| `/` | Mis cuadernos |
| `/cuadernos/nuevo?tipo=udemy\|book\|docs` | Asistente |
| `/cuadernos/:id` | Contenido (lectura por sección o capítulo) |
| `/cuadernos/:id/estructura` | Editor del árbol |
| `/cuadernos/:id/recursos` | Recursos y estados; en Udemy, la carga de transcripciones |
| `/cuadernos/:id/nodos/:nodoId` | Lectura de un nodo: síntesis, transcripción formateada, notas |
| `/cuadernos/:id/revision` | Artefactos en borrador |
| `/cuadernos/:id/estudio` | Flashcards, pruebas, chat |
| `/cola` | Trabajos de todos los cuadernos |
| `/ajustes/tokens` | Tokens para la CLI y Claude Code |

Las rutas actuales `/cursos/:plataforma/:id/...` redirigen a las nuevas usando `notebooks.code`.
