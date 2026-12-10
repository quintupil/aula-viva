# Modelo de datos (to-be)

Dos esquemas en la misma base:

- **`auth`**: lo que ya existe (`users`) más los tokens de API. Desde la fase 1, `users` y el historial de migraciones de auth-service están en `auth` (antes estaban en `public`).
- **`content`**: todo el dominio de cuadernos. Existe desde la fase 0 (lo crea `content-service` al arrancar).

> **Decisión D9 (fase 2.6):** el roadmap son materiales de cualquier plantilla con `roadmap_position`, cada uno en un cuaderno real; uno planificado no tiene código hasta que se empieza (`POST /api/materials/:id/start`). Ver [10-roadmap.md](10-roadmap.md).
>
> **Decisión D8 (fase 2.5):** el cuaderno pasa a ser el tema y aparecen `materials` y `material_templates`. Lo que este documento dice del cuaderno (tipo, código, estado, estructura, recursos) pasa al **material**. El modelo vigente está en [09-cuadernos-materiales-y-plantillas.md](09-cuadernos-materiales-y-plantillas.md).

**Decisión D7:** los nombres de tablas y los valores de enums van en **inglés**, igual que el código. La interfaz muestra etiquetas en español. En los demás documentos, los estados se nombran por su etiqueta ("Pendiente", "Planificado"); aquí está la correspondencia con el valor real. Los enums ya definidos están en `backend/src/contracts/content.contracts.ts`, con sus etiquetas en los mapas `*_LABELS`.

## Diagrama entidad-relación

```mermaid
erDiagram
    users ||--o{ api_tokens : "tiene"
    users ||--o{ categories : "es dueño"
    users ||--o{ notebooks : "es dueño"
    categories |o--o{ notebooks : "agrupa"
    notebooks ||--o{ outline_nodes : "estructura"
    outline_nodes |o--o{ outline_nodes : "padre de"
    notebooks ||--o{ sources : "contiene"
    outline_nodes |o--o{ sources : "recurso de"
    files |o--o{ sources : "archivo de"
    sources |o--o{ sources : "deriva en"
    notebooks ||--o{ processing_jobs : "encola"
    sources |o--o{ processing_jobs : "se procesa en"
    notebooks ||--o{ artifacts : "contiene"
    outline_nodes |o--o{ artifacts : "material de"
    sources |o--o{ artifacts : "generado desde"
    processing_jobs |o--o{ artifacts : "produce"
    artifacts |o--o{ flashcards : "origen de"
    notebooks ||--o{ flashcards : "contiene"
    flashcards ||--o{ review_logs : "se repasa en"
    notebooks ||--o{ quiz_questions : "contiene"
    quiz_questions ||--o{ quiz_attempts : "se responde en"
    sources |o--o{ chunks : "se fragmenta en"
    artifacts |o--o{ chunks : "se fragmenta en"

    users {
        uuid id PK
        varchar email UK
        varchar name
        varchar password_hash
        timestamptz created_at
    }
    api_tokens {
        uuid id PK
        uuid user_id FK
        varchar name "ej. claude-code, cli"
        varchar token_hash UK "nunca el token en claro"
        text_array scopes "content:read, jobs:process…"
        timestamptz last_used_at
        timestamptz expires_at
    }
    categories {
        uuid id PK
        uuid owner_id FK
        varchar slug
        varchar name
        int position
    }
    notebooks {
        uuid id PK
        uuid owner_id FK
        uuid category_id FK
        varchar code UK "ej. UD-002-sh-claude-code-01"
        notebook_type type "udemy, book, docs, free"
        varchar title
        varchar short_title
        text description
        notebook_status status "planned, in_progress, paused, completed, archived"
        priority priority "high, medium, low"
        date started_at
        varchar repo_url
        jsonb metadata "específico del tipo"
        int roadmap_position "null si no está en el roadmap"
        timestamptz created_at
        timestamptz updated_at
    }
    outline_nodes {
        uuid id PK
        uuid notebook_id FK
        uuid parent_id FK "null en la raíz"
        node_kind kind "section, chapter, part, topic, page"
        int number "número visible: Sección 3"
        varchar title
        int position "orden entre hermanos"
        int page_start "libros"
        int page_end "libros"
        varchar url "documentación"
    }
    files {
        uuid id PK
        varchar storage_key UK
        varchar filename
        varchar mime_type
        bigint size_bytes
        char sha256
        timestamptz created_at
    }
    sources {
        uuid id PK
        uuid notebook_id FK
        uuid node_id FK "null: recurso del cuaderno entero"
        uuid parent_source_id FK "ej. capítulo extraído del PDF"
        uuid file_id FK
        source_kind kind "transcript, markdown, pdf, url, text"
        source_channel channel "web, filesystem, migration, crawler"
        varchar title
        text raw_text "crudo, nunca se pisa"
        varchar url
        varchar origin_path "clave natural del canal filesystem"
        char checksum "sha256 del contenido"
        source_status status "pending, processing, processed, approved, failed, discarded"
        text status_reason "motivo del error o del descarte"
        timestamptz fetched_at "snapshot de URL"
        timestamptz created_at
        timestamptz updated_at
    }
    processing_jobs {
        uuid id PK
        uuid notebook_id FK
        uuid source_id FK
        job_task task
        job_processor processor "claude_code, worker_api, worker_local"
        job_status status "queued, claimed, completed, failed, cancelled"
        int priority
        int attempts
        int max_attempts
        varchar locked_by "quién lo tomó"
        timestamptz lease_until
        jsonb payload "parámetros de la tarea"
        text error
        timestamptz created_at
        timestamptz started_at
        timestamptz finished_at
    }
    artifacts {
        uuid id PK
        uuid notebook_id FK
        uuid node_id FK
        uuid source_id FK
        uuid job_id FK
        artifact_kind kind
        varchar title
        text content_md
        jsonb content_json "mapa mental, plan de lectura…"
        int version
        boolean is_current "una versión vigente por nodo y tipo"
        review_status review_status "draft, approved, discarded"
        varchar generated_by "human, claude-code, id del modelo"
        jsonb source_refs "páginas, URLs, minutos citados"
        timestamptz created_at
    }
    flashcards {
        uuid id PK
        uuid notebook_id FK
        uuid node_id FK
        uuid artifact_id FK
        text front
        text back
        jsonb source_refs
        timestamptz due "FSRS"
        real stability "FSRS"
        real difficulty "FSRS"
        int reps
        int lapses
        card_state state "new, learning, review, relearning"
        boolean suspended
    }
    review_logs {
        uuid id PK
        uuid flashcard_id FK
        smallint rating "1 otra vez … 4 fácil"
        timestamptz reviewed_at
        int elapsed_days
    }
    quiz_questions {
        uuid id PK
        uuid notebook_id FK
        uuid node_id FK
        question_type type "multiple_choice, true_false, open"
        text prompt
        jsonb options
        jsonb answer
        text explanation
        jsonb source_refs
    }
    quiz_attempts {
        uuid id PK
        uuid question_id FK
        jsonb response
        boolean correct
        timestamptz answered_at
    }
    chunks {
        uuid id PK
        uuid notebook_id FK
        uuid source_id FK
        uuid artifact_id FK
        int position
        text content
        vector embedding "pgvector"
        jsonb location "página, sección, URL, minuto"
    }
```

## Notas del modelo

### `notebooks.metadata` por tipo

Lo específico de cada tipo va en `jsonb`, validado con un DTO por tipo en el `content-service`. Así no hacen falta tablas por tipo:

| Tipo | Campos de `metadata` |
|---|---|
| `udemy` | `courseUrl`, `instructor`, `totalHours`, `language`, `certificateUrl` |
| `book` | `author`, `publisher`, `year`, `isbn`, `totalPages`, `edition`, `readingGoal` (para qué lo leo) |
| `docs` | `baseUrl`, `llmsTxtUrl`, `sitemapUrl`, `docVersion`, `includePatterns`, `excludePatterns` |
| `free` | sin campos fijos |

Desde la fase 1, además, `metadata` guarda los textos originales de los `.md` para que la app muestre exactamente lo mismo: `statusText` (columna Estado de `_index.md`), `startDateText` (Inicio que no es una fecha) y `roadmap` (la fila del roadmap, con sus textos tal cual).

### Enums principales

| Enum | Valor → etiqueta en la interfaz | En código |
|---|---|---|
| `notebook_type` | `udemy` Curso de Udemy · `book` Libro · `docs` Documentación oficial · `free` Cuaderno libre | ✅ `NOTEBOOK_TYPES` |
| `notebook_status` | `planned` Planificado · `in_progress` En curso · `paused` Pausado · `completed` Terminado · `archived` Archivado | ✅ `NOTEBOOK_STATUSES` |
| `source_status` | `pending` Pendiente de proceso · `processing` Procesando · `processed` Procesado, por revisar · `approved` Aprobado · `failed` Error · `discarded` Descartado | ✅ `SOURCE_STATUSES` |
| `job_status` | `queued` En cola · `claimed` Tomado · `completed` Completado · `failed` Fallido · `cancelled` Cancelado | ✅ `JOB_STATUSES` |
| `job_processor` | `claude_code` · `worker_local` · `worker_api` | ✅ `JOB_PROCESSORS` |
| `review_status` | `draft` Borrador · `approved` Aprobado · `discarded` Descartado | ✅ `REVIEW_STATUSES` |
| `priority` | `high` Alta · `medium` Media · `low` Baja | ✅ `PRIORITIES` |
| `node_kind` | `section` Sección · `chapter` Capítulo · `part` Parte · `topic` Tema · `page` Página | ✅ `NODE_KINDS` |
| `source_kind` | `transcript` Transcripción · `markdown` · `pdf` · `url` · `text` Texto | ✅ `SOURCE_KINDS` |
| `source_channel` | `web` · `filesystem` · `migration` Migración · `crawler` | ✅ `SOURCE_CHANNELS` |
| `job_task` | `format_and_summarize` (lo que hace hoy la skill), `extract_pdf_outline`, `extract_pdf_text`, `summarize_book_chapter`, `discover_docs`, `capture_doc_page`, `summarize_doc_page`, `generate_study_guide`, `generate_flashcards`, `generate_quiz`, `chunk_and_embed`, `detect_doc_changes` | fase 2 en adelante |
| `artifact_kind` | `formatted_transcript` Transcripción formateada · `summary` Síntesis · `study_guide` Guía de estudio · `guiding_questions` Preguntas guía · `glossary` Glosario · `mind_map` Mapa mental · `reading_plan` Plan de lectura · `lab` Laboratorio · `note` Nota · `overview` Ficha del cuaderno · `notebook_summary` Resumen del cuaderno | ✅ `ARTIFACT_KINDS` (en la fase 1 se usan `summary`, `note` y `overview`) |

### Índices y restricciones importantes

- `sources (notebook_id, origin_path)` **único** cuando `origin_path` no es nulo: reimportar el mismo archivo actualiza en vez de duplicar.
- `sources (notebook_id, checksum)` índice: detectar contenido idéntico subido dos veces.
- `artifacts (node_id, kind) WHERE is_current` **único parcial**: una sola versión vigente de cada tipo por nodo. Para los artefactos sin nodo (notas, ficha), lo mismo con `(notebook_id, kind, slug)`.
- `notebooks (owner_id, code)` y `categories (owner_id, slug)` **únicos**, y `outline_nodes (notebook_id, kind, slug)` **único** cuando hay slug: son las claves naturales de la importación.
- Los enums se guardan como `varchar` con un `CHECK`, no como tipos `ENUM` de Postgres: agregar un valor es reemplazar el `CHECK`, sin reescribir la tabla.
- `processing_jobs (status, processor, priority, created_at)`: para tomar el siguiente trabajo rápido.
- `outline_nodes (notebook_id, parent_id, position)`: el orden del árbol.
- `chunks` con índice HNSW sobre `embedding` cuando llegue la fase RAG.
- Todas las consultas del `content-service` filtran por `owner_id` (aislamiento por usuario).

## Máquinas de estado

### Recurso (`sources.status`)

El estado que pediste: lo recién cargado queda **pendiente** de proceso.

```mermaid
stateDiagram-v2
    state "pending · Pendiente" as pending
    state "processing · Procesando" as processing
    state "processed · Por revisar" as processed
    state "approved · Aprobado" as approved
    state "failed · Error" as failed
    state "discarded · Descartado" as discarded
    [*] --> pending : se carga (web, CLI, crawler)
    [*] --> processed : migración de contenido ya sintetizado
    pending --> processing : un procesador toma el trabajo
    processing --> processed : artefactos guardados
    processing --> failed : falla o se agotan los reintentos
    processing --> pending : vence el lease (procesador caído)
    failed --> pending : reintentar
    processed --> pending : reprocesar (nueva versión)
    processed --> approved : revisas y apruebas los artefactos
    approved --> pending : reprocesar
    pending --> discarded : no se procesará
    failed --> discarded
    discarded --> [*]
    approved --> [*]
```

| Valor | Etiqueta en la UI | Significado |
|---|---|---|
| `pending` | Pendiente de proceso | Cargado, con un trabajo en cola. |
| `processing` | Procesando | Un procesador lo tomó; `lease_until` indica hasta cuándo. |
| `processed` | Procesado, por revisar | Hay artefactos en `draft` (borrador). |
| `approved` | Aprobado | Revisaste el resultado. Es lo que alimenta flashcards y pruebas. |
| `failed` | Error | `status_reason` explica por qué. Se puede reintentar. |
| `discarded` | Descartado | Se conserva, pero no se procesa. |

El estado del recurso es la vista simple para la interfaz. El detalle de cada intento vive en `processing_jobs`.

### Trabajo (`processing_jobs.status`)

```mermaid
stateDiagram-v2
    state "queued · En cola" as queued
    state "claimed · Tomado" as claimed
    state "completed · Completado" as completed
    state "failed · Fallido" as failed
    state "cancelled · Cancelado" as cancelled
    [*] --> queued
    queued --> claimed : aula_tomar_trabajo (SKIP LOCKED + lease)
    claimed --> completed : aula_completar_trabajo
    claimed --> queued : falla y quedan intentos / vence el lease
    claimed --> failed : falla y attempts = max_attempts
    queued --> cancelled
    failed --> queued : reintento manual
    completed --> [*]
    cancelled --> [*]
```

### Artefacto (`artifacts.review_status`)

```mermaid
stateDiagram-v2
    state "draft · Borrador" as draft
    state "approved · Aprobado" as approved
    state "discarded · Descartado" as discarded
    [*] --> draft : lo genera el agente
    [*] --> approved : lo escribes tú o viene de la migración
    draft --> approved : apruebas, con o sin edición
    draft --> discarded
    approved --> approved : editas (nueva versión)
```

Cada edición crea una **nueva versión** (`version + 1`, `is_current = true`); la anterior queda como historial.

### Material (`materials.status`; antes `notebooks.status`)

Desde la fase 2.5 el estado es del material. `planned → in_progress` es «Empezar» (fase 2.6): el material recibe su código en ese momento.

```mermaid
stateDiagram-v2
    state "planned · Planificado" as planned
    state "in_progress · En curso" as in_progress
    state "paused · Pausado" as paused
    state "completed · Terminado" as completed
    state "archived · Archivado" as archived
    [*] --> planned : lo agregas al roadmap
    [*] --> in_progress : lo creas para empezar ya
    planned --> in_progress : Empezar (recibe su código)
    in_progress --> paused
    paused --> in_progress
    in_progress --> completed
    completed --> archived
    planned --> archived
```

El **avance** (porcentaje de capítulos con síntesis aprobada, flashcards pendientes de repaso, etc.) no se guarda: se calcula en una vista.
