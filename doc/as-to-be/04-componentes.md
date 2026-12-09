# C4 nivel 3: componentes (to-be)

## Estructura del backend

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

## api-gateway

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

### API REST (principal)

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

### Herramientas MCP (`/mcp`)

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

## content-service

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

## worker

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

## Frontend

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
