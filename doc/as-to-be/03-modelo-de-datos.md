# Modelo de datos (to-be)

> Al día con las migraciones hasta `1798400000000-todos` (revisado el 2026-12-21).

Dos esquemas en la misma base:

- **`auth`**: `users` y `api_tokens`. Desde la fase 1, `users` y el historial de migraciones de auth-service están en `auth` (antes estaban en `public`).
- **`content`**: todo el dominio de cuadernos y materiales. Lo crea `content-service` al arrancar, con su propia tabla `content.migrations`.

La fuente de verdad son las migraciones (`backend/src/auth-service/migrations/` y `backend/src/content-service/migrations/`). Este documento las resume, y las marca así:

- ✅ La tabla ya existe (se indica la fase).
- 🔜 La tabla es de una fase futura: es el diseño objetivo y puede cambiar.

Decisiones que dan forma al modelo:

- **D7:** los nombres de tablas y los valores de enums van en **inglés**, igual que el código. La interfaz muestra etiquetas en español. Los enums están en `backend/src/contracts/content.contracts.ts`, con sus etiquetas en los mapas `*_LABELS`.
- **D8 (fase 2.5):** el cuaderno es el **tema** y el **material** (curso, libro, documentación) es dueño de la estructura, los recursos, los trabajos y los artefactos. Las plantillas de material son datos. Detalle en [09-cuadernos-materiales-y-plantillas.md](09-cuadernos-materiales-y-plantillas.md).
- **D9 (fase 2.6):** el roadmap son materiales de cualquier plantilla con `roadmap_position`, cada uno en un cuaderno real. Un material planificado no tiene código hasta que se empieza (`POST /api/materials/:id/start`). Ver [10-roadmap.md](10-roadmap.md).
- **D13 (fase 6):** el estudio se separa en banco (`questions`, `concepts`), receta (`quiz_blueprints`) y prueba rendida (`quiz_sessions`). El dominio se calcula, no se guarda. Ver [14-pruebas-y-dominio.md](14-pruebas-y-dominio.md).
- **D12 (fase 4):** el PDF de un libro es un recurso con archivo, su texto queda por página en `source_pages` y cada capítulo recibe un recurso hijo. Ver [13-libros-pdf.md](13-libros-pdf.md).
- **D10:** el capítulo es un espacio de trabajo: varias notas por capítulo (D10-a), síntesis y transcripción editables con historial, y archivos y enlaces adjuntos al capítulo o al material, guardados con `@nestjs/storage` (D10-c, D10-d). Ver [11-capitulo-recursos-notas-y-edicion.md](11-capitulo-recursos-notas-y-edicion.md).

## Diagrama entidad-relación

### Vigente: contenido (fases 1 a 4, D10 y D11)

```mermaid
erDiagram
    users ||--o{ api_tokens : "tiene"
    users ||--o{ categories : "es dueño"
    users ||--o{ notebooks : "es dueño"
    users |o--o{ material_templates : "es dueño (null: sistema)"
    categories |o--o{ notebooks : "agrupa"
    notebooks ||--o{ materials : "contiene"
    material_templates ||--o{ materials : "define"
    materials ||--o{ outline_nodes : "estructura"
    outline_nodes |o--o{ outline_nodes : "padre de"
    materials ||--o{ sources : "contiene"
    outline_nodes |o--o{ sources : "recurso de"
    sources |o--o{ sources : "deriva en"
    materials ||--o{ processing_jobs : "encola"
    sources |o--o{ processing_jobs : "se procesa en"
    outline_nodes |o--o{ processing_jobs : "nodo de"
    materials |o--o{ artifacts : "material de"
    notebooks |o--o{ artifacts : "transversal"
    outline_nodes |o--o{ artifacts : "artefacto de"
    sources |o--o{ artifacts : "generado desde"
    processing_jobs |o--o{ artifacts : "produce"
    materials ||--o{ attachments : "material de"
    outline_nodes |o--o{ attachments : "adjunto de"
    files |o--o{ attachments : "se usa en"
    outline_nodes ||--o{ reading_sessions : "se lee en"
    files |o--o{ sources : "PDF de"
    sources ||--o{ source_pages : "páginas de"
    sources ||--o{ source_page_images : "imágenes de"
    files ||--o{ source_page_images : "PNG de"

    users {
        uuid id PK
        varchar email UK "trim + minúsculas"
        varchar name
        varchar password_hash "scrypt"
        timestamptz created_at
    }
    api_tokens {
        uuid id PK
        uuid user_id FK
        varchar name "ej. claude-code"
        varchar key_id UK "el id de aula_id_secreto"
        varchar token_hash UK "nunca el token en claro"
        text_array scopes "content:read, content:write, jobs:process"
        timestamptz created_at
        timestamptz last_used_at
        timestamptz expires_at
    }
    categories {
        uuid id PK
        uuid owner_id "users.id (otro esquema, sin FK)"
        varchar slug "único por dueño"
        varchar name
        int position
        timestamptz created_at
        timestamptz updated_at
    }
    notebooks {
        uuid id PK
        uuid owner_id
        uuid category_id FK
        varchar slug "único por dueño; /cuadernos/:slug"
        varchar title
        text description
        int position
        jsonb metadata
        timestamptz created_at
        timestamptz updated_at
    }
    material_templates {
        uuid id PK
        uuid owner_id "null: plantilla del sistema"
        varchar key "único por dueño; va en la URL"
        varchar name
        text description
        varchar icon
        varchar code_prefix "UD, LB…"
        varchar outline_import "null o udemy"
        jsonb levels "1 a 4 niveles"
        jsonb fields "campos de la ficha"
        int position
        timestamptz created_at
        timestamptz updated_at
    }
    materials {
        uuid id PK
        uuid owner_id "copia del dueño del cuaderno"
        uuid notebook_id FK
        uuid template_id FK
        varchar code "único por dueño; null si es planificado"
        varchar title
        varchar short_title
        text description
        varchar status "planned, in_progress, paused, completed, archived"
        varchar priority "high, medium, low"
        date started_at
        varchar repo_url
        jsonb metadata "campos de la plantilla + textos de la migración"
        int roadmap_position "null si no está en el roadmap"
        int position "orden dentro del cuaderno"
        timestamptz created_at
        timestamptz updated_at
    }
    outline_nodes {
        uuid id PK
        uuid material_id FK
        uuid parent_id FK "null en la raíz"
        varchar kind "clave de un nivel de la plantilla"
        varchar slug "clave natural de la importación"
        int number "número visible: Sección 3"
        varchar title
        int position "orden entre hermanos"
        int page_start "libros"
        int page_end "libros"
        varchar url "documentación"
        timestamptz read_at "null: sin leer (D11-a)"
        timestamptz created_at
        timestamptz updated_at
    }
    sources {
        uuid id PK
        uuid material_id FK
        uuid node_id FK "null: recurso del material entero"
        uuid parent_source_id FK "capítulo extraído del PDF (fase 4)"
        uuid file_id FK "el archivo de un recurso pdf (fase 4)"
        jsonb metadata "pdf: páginas, índice propuesto; hijos: bookRole"
        varchar kind "transcript, markdown, pdf, url, text"
        varchar channel "web, filesystem, migration, crawler"
        varchar title
        text raw_text "crudo, nunca se pisa"
        varchar url
        varchar origin_path "clave natural del canal filesystem"
        char checksum "sha256 del contenido"
        varchar status "pending … discarded"
        text status_reason "motivo del error o del descarte"
        timestamptz fetched_at "snapshot de URL"
        timestamptz created_at
        timestamptz updated_at
    }
    processing_jobs {
        uuid id PK
        uuid material_id FK
        uuid source_id FK
        uuid node_id FK
        varchar task "job_task"
        varchar processor "claude_code, worker_local, worker_api"
        varchar status "queued, claimed, completed, failed, cancelled"
        int priority
        int attempts
        int max_attempts "3 por omisión"
        varchar locked_by "quién lo tomó"
        timestamptz lease_until "JOB_LEASE_SECONDS, 900"
        jsonb payload "parámetros de la tarea"
        text error
        timestamptz created_at
        timestamptz started_at
        timestamptz finished_at
    }
    artifacts {
        uuid id PK
        uuid material_id FK "exactamente uno de los dos"
        uuid notebook_id FK "exactamente uno de los dos"
        uuid node_id FK
        uuid source_id FK
        uuid job_id FK
        varchar kind "artifact_kind"
        varchar slug "notas y artefactos sin nodo"
        varchar title
        text content_md
        jsonb content_json "mapa mental, plan de lectura…"
        int version
        boolean is_current "una versión vigente"
        varchar review_status "draft, approved, discarded"
        varchar generated_by "user, original, migration, claude_code"
        jsonb source_refs "páginas, URLs, minutos citados"
        varchar origin_path "archivo .md de la migración"
        char checksum "detecta cambios al reimportar"
        timestamptz created_at
    }
    files {
        uuid id PK "también el nombre en el disco"
        uuid owner_id
        varchar storage_key UK "xx/file_id, en el volumen files"
        varchar filename "saneado; nunca forma una ruta"
        varchar content_type "detectado por los primeros bytes"
        bigint size_bytes
        char sha256 "null por ahora (D10-c)"
        timestamptz created_at
    }
    source_pages {
        uuid source_id PK "FK sources, cascade"
        int page PK "página del archivo, desde 1"
        varchar label "número impreso (iv, 47); null si el PDF no trae"
        text text "texto extraído por el worker"
    }
    source_page_images {
        uuid id PK
        uuid source_id FK "cascade"
        int page "página del archivo"
        int position "de arriba hacia abajo, desde 1"
        uuid file_id FK "PNG en files, restrict"
        int width
        int height
    }
    reading_sessions {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        uuid node_id FK
        timestamptz started_at "al cargar la página"
        timestamptz last_seen_at
        int active_seconds "pestaña visible y en uso"
        timestamptz finished_at "al pulsar Leído"
    }
    attachments {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        uuid node_id FK "null: adjunto del material"
        varchar kind "file | link"
        uuid file_id FK "solo file"
        varchar url "solo link"
        varchar title
        text description
        int position
        timestamptz created_at
        timestamptz updated_at
    }
```

`owner_id` apunta a `auth.users`, pero está en otro esquema y lo administra otro servicio, así que no hay FK: el aislamiento lo garantiza `content-service`, que filtra todas las consultas por `owner_id`.

### Estudio (fase 6)

Banco de preguntas y pruebas. Las tablas de contenido (`materials`, `outline_nodes`, `processing_jobs`) son las del diagrama anterior.

```mermaid
erDiagram
    materials ||--o{ concepts : "se mide en"
    outline_nodes |o--o{ concepts : "capítulo de"
    processing_jobs |o--o{ concepts : "generó"
    materials ||--o{ questions : "banco de"
    outline_nodes |o--o{ questions : "capítulo de"
    processing_jobs |o--o{ questions : "generó"
    questions ||--o{ question_options : "alternativas"
    questions ||--o{ question_concepts : "evalúa"
    concepts ||--o{ question_concepts : "evaluado por"
    materials ||--o{ quiz_blueprints : "recetas de"
    materials ||--o{ quiz_sessions : "pruebas de"
    quiz_blueprints |o--o{ quiz_sessions : "se rinde en"
    quiz_sessions ||--o{ quiz_session_items : "sortea"
    questions ||--o{ quiz_session_items : "aparece en"

    concepts {
        uuid id PK
        uuid material_id FK
        uuid node_id FK
        uuid job_id FK "el generate_quiz que lo guardó"
        varchar name "único en su capítulo, sin distinguir mayúsculas"
        text description
        jsonb source_refs "páginas impresas, sección"
        varchar review_status "draft, approved, retired"
        int position
        timestamptz created_at
    }
    questions {
        uuid id PK
        uuid material_id FK
        uuid node_id FK
        uuid job_id FK
        varchar type "single_choice, multiple_choice, true_false, open"
        text stem "enunciado"
        smallint difficulty "1 a 3"
        text explanation "se muestra siempre, también al acertar"
        jsonb source_refs
        varchar review_status "draft, approved, retired"
        int version "sube al editar"
        char checksum "sha256 del enunciado normalizado"
        timestamptz created_at
        timestamptz updated_at
    }
    question_options {
        uuid id PK
        uuid question_id FK
        smallint position "única en la pregunta"
        text text
        boolean is_correct
        text feedback "por qué es o no es"
    }
    question_concepts {
        uuid question_id PK "FK questions"
        uuid concept_id PK "FK concepts"
        real weight "mayor que 0, hasta 1"
    }
    quiz_blueprints {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        varchar name
        smallint question_count "1 a 100"
        int time_limit_seconds "null: sin límite"
        uuid_array scope_node_ids "capítulos; sin FK"
        varchar selection_strategy "random, weak_first, unseen_first, spaced"
        jsonb settings "feedbackMode, shuffleOptions, avoidRecent"
        timestamptz created_at
        timestamptz updated_at
    }
    quiz_sessions {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        uuid blueprint_id FK "null: rápida, repetición o receta borrada"
        varchar name "copia del nombre de la receta"
        jsonb config_snapshot "configuración al empezar"
        varchar status "in_progress, submitted, expired, abandoned"
        jsonb warnings "avisos del sorteo"
        timestamptz started_at
        timestamptz deadline_at "null: sin límite"
        timestamptz submitted_at
        smallint question_total
        smallint correct_count
        real score "0 a 1; null hasta cerrar"
    }
    quiz_session_items {
        uuid id PK
        uuid session_id FK
        uuid question_id FK "única en la prueba"
        int question_version "la que se mostró"
        smallint position "única en la prueba"
        uuid_array option_order "orden sorteado"
        uuid_array selected_option_ids "null: sin responder"
        boolean is_correct
        timestamptz answered_at
        int time_spent_ms
    }
```

### Tablero de tareas (D16)

```mermaid
erDiagram
    notebooks |o--o{ todos : "se refiere a"
    materials |o--o{ todos : "se refiere a"
    outline_nodes |o--o{ todos : "se refiere a"

    todos {
        uuid id PK
        uuid owner_id
        varchar title
        text description
        varchar status "backlog, todo, doing, done"
        int position "orden en su columna"
        uuid notebook_id FK "como mucho uno de los tres"
        uuid material_id FK
        uuid node_id FK
        timestamptz completed_at "solo en done"
        timestamptz created_at
        timestamptz updated_at
    }
```

### Fases futuras 🔜

Repaso espaciado (flashcards) y búsqueda semántica (RAG). Cuelgan del material, igual que los artefactos.

> Las tablas `quiz_questions` y `quiz_attempts` del primer borrador no se crearon: las reemplazó el [estudio de la fase 6](#estudio-fase-6). `concept_mastery` tampoco existe: el dominio se calcula al pedirlo ([14](14-pruebas-y-dominio.md#estadística-de-dominio-adelanto-de-la-iteración-3)).

```mermaid
erDiagram
    materials ||--o{ flashcards : "contiene"
    artifacts |o--o{ flashcards : "origen de"
    flashcards ||--o{ review_logs : "se repasa en"
    sources |o--o{ chunks : "se fragmenta en"
    artifacts |o--o{ chunks : "se fragmenta en"

    flashcards {
        uuid id PK
        uuid material_id FK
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
        varchar state "new, learning, review, relearning"
        boolean suspended
    }
    review_logs {
        uuid id PK
        uuid flashcard_id FK
        smallint rating "1 otra vez … 4 fácil"
        timestamptz reviewed_at
        int elapsed_days
    }
    chunks {
        uuid id PK
        uuid material_id FK
        uuid source_id FK
        uuid artifact_id FK
        int position
        text content
        vector embedding "pgvector"
        jsonb location "página, sección, URL, minuto"
    }
```

## Tablas

| Tabla | Esquema | Estado | Migración |
|---|---|---|---|
| `users` | `auth` | ✅ antes de la fase 1 | `1764072000000-create-users` (+ `1796852160296-reindex-users-after-pgvector-image`) |
| `api_tokens` | `auth` | ✅ fase 3 | `1797000000000-create-api-tokens` |
| `categories`, `notebooks`, `outline_nodes`, `sources`, `artifacts` | `content` | ✅ fase 1 | `1796852160295-init-content` (extensión `vector`), `1796857631667-create-content-tables` |
| `processing_jobs` (+ `artifacts.job_id`) | `content` | ✅ fase 2 | `1796864975073-create-processing-jobs` |
| `material_templates`, `materials` | `content` | ✅ fase 2.5 | `1796880000000-notebooks-materials-templates` |
| (índices de `artifacts` para varias notas por capítulo, D10-a) | `content` | ✅ D10, iteración 1 | `1797100000000-chapter-notes` |
| `files`, `attachments` | `content` | ✅ D10, iteración 2 | `1797200000000-files-and-attachments` |
| `reading_sessions` y `outline_nodes.read_at` | `content` | ✅ D11-a | `1797300000000-reading-progress` |
| `source_pages`, `sources.file_id` y `sources.metadata` | `content` | ✅ fase 4, iteración 1 | `1797400000000-book-pdf` |
| (tarea `translate_book_chapter` en `processing_jobs.task` y en la plantilla `book`) | `content` | ✅ fase 4 | `1797500000000-translate-book-chapter` |
| `source_page_images` | `content` | ✅ fase 4 | `1797600000000-book-images` |
| (tareas `generate_guiding_questions` y `propose_book_outline`) | `content` | ✅ fase 4, iteración 2 | `1797700000000-book-study` |
| `concepts`, `questions`, `question_options`, `question_concepts` | `content` | ✅ fase 6, iteración 1 ([14](14-pruebas-y-dominio.md)) | `1797800000000-question-bank` |
| `quiz_blueprints`, `quiz_sessions`, `quiz_session_items` | `content` | ✅ fase 6, iteración 2 ([14](14-pruebas-y-dominio.md)) | `1797900000000-quiz-sessions` |
| (reparación de datos: recursos que las preguntas guía devolvieron a `pending`) | `content` | ✅ | `1798000000000-guiding-questions-keep-source` |
| (reparación de datos: URL de imágenes rotas al volver a leer un PDF) | `content` | ✅ | `1798100000000-relink-book-images` |
| (índices de `artifacts` para varios laboratorios por capítulo, D14) | `content` | ✅ D14, iteración 1 | `1798200000000-labs` |
| (tipos `translation`, `synthesis` y `digest` de `artifacts`, y sus tareas en `processing_jobs`, D15) | `content` | ✅ D15 | `1798300000000-chapter-texts` |
| `todos` | `content` | ✅ D16 ([17](17-tareas.md)) | `1798400000000-todos` |
| (tipo `formatted_text` de `artifacts` y su tarea `format_text`, D15) | `content` | ✅ D15 | `1798500000000-formatted-text` |
| `flashcards`, `review_logs`, `chunks` | `content` | 🔜 | — |

La migración de la fase 2.5 convirtió cada cuaderno en **un cuaderno con un solo material** con el mismo `id`, renombró `notebook_id` a `material_id` en `outline_nodes`, `sources` y `processing_jobs`, y le dio a `artifacts` las dos columnas (`material_id` y `notebook_id`). En `notebooks` quedaron solo los campos del tema.

## Notas del modelo

### `materials.metadata`

Lo específico de cada tipo de material va en `jsonb`. Las claves las define la plantilla (`material_templates.fields`, con tipo `text`, `url`, `number` o `date`), y `content-service` valida tipos y obligatorios y rechaza claves desconocidas. Así no hacen falta tablas por tipo.

Hay tres claves reservadas, que guardan los textos originales de los `.md` para que la app muestre exactamente lo mismo: `statusText` (columna Estado de `_index.md`), `startDateText` (Inicio que no es una fecha) y `roadmap` (la fila del roadmap, con sus textos tal cual).

### `material_templates.levels`

Cada nivel tiene `kind` (`[a-z][a-z0-9_]*`, único en la plantilla), `label`, `plural`, `numbered`, y opcionalmente `sources` (recursos que acepta) y `tasks` (la primera se encola al cargar un recurso). `outline_nodes.kind` guarda la clave del nivel. Las reglas están en [09-cuadernos-materiales-y-plantillas.md](09-cuadernos-materiales-y-plantillas.md).

Las plantillas del sistema (`owner_id` nulo, de solo lectura) son `udemy`, `book`, `docs` y `free`; las inserta la migración de la fase 2.5.

### Versiones de un artefacto (`artifacts`)

Un artefacto no se sobrescribe: cada cambio es una fila nueva con `version + 1` e `is_current = true`, y la anterior pasa a `is_current = false`. Las filas con la misma clave forman su **historial**:

- del capítulo: `(node_id, kind)`; para las notas, `(node_id, slug)` (D10-a);
- del material o del cuaderno: `(material_id | notebook_id, kind, slug)`.

`generated_by` dice quién escribió cada versión, y de eso dependen dos reglas:

| `generated_by` | Quién | Cuándo |
|---|---|---|
| `migration` | `aula migrar`, desde los `.md` | Se importa aprobada. |
| `claude_code` | La cola (fase 3) | Queda en borrador hasta que se revisa. |
| `user` | La persona, en la web | Al editar, al aprobar con edición o al **restaurar** una versión del historial (D10, iteración 3: el contenido de la versión elegida se copia a una versión nueva). |
| `original` | La persona, en la web | Al guardar el texto del capítulo partiendo del **texto original** (D14), o al restaurar una versión que lo era. |

- **Revisión (D10-b):** un borrador informa la versión que va a reemplazar; si es de `user` u `original`, la interfaz lo advierte. Descartar el borrador vuelve vigente la versión anterior no descartada.
- **Importación (D10-b):** si el `.md` cambió pero la versión vigente no es de `migration`, `aula migrar` la conserva y lo avisa, en vez de crear una versión nueva.
- La cola nunca genera `note` (`assertOutputKind`): las notas solo las escribe la persona.

### `files` y `attachments` (D10)

- **`files`** es la referencia a un archivo guardado por el api-gateway en el volumen `files` (`@nestjs/storage`, D10-c). Su `id` es también el nombre en el disco (`storage_key = {2 primeros caracteres}/{id}`), y el nombre original (`filename`) es solo un dato saneado. `content_type` es el detectado por los primeros bytes, o `application/octet-stream`. `pg_dump` no incluye los bytes: `scripts/respaldar.sh` respalda la base y el volumen juntos.
- **`attachments`** es el uso de un archivo o de un enlace en un lugar. Con `node_id`, es del capítulo; con `node_id` nulo, del material entero (iteración 3). `position` da el orden dentro de ese lugar (se cambia con `PUT …/attachments/order`).
- Borrar un capítulo o un material borra sus adjuntos en cascada; `files` queda huérfano y el gateway lo limpia (`content.files.purgeOrphans`) y borra el archivo del disco.
- Un archivo podría usarse en varios lugares (`file_id` no es único en `attachments`), aunque hoy cada subida crea uno nuevo.

### Libros en PDF (`sources.file_id`, `source_pages`, fase 4)

- El PDF de un libro es un recurso `pdf` del material (`node_id` nulo) con `file_id` hacia `files`; hay uno vigente por material (subir otro descarta el anterior, le quita el archivo y lo borra del disco). `files` no se purga mientras un recurso lo use (`ON DELETE RESTRICT` y `purgeOrphans` lo excluye).
- El worker guarda el texto de cada página en `source_pages`, con su número impreso (`label`, de los `PageLabels` del PDF), y en `sources.metadata` el total de páginas, cuántas tienen texto, la estructura que propone el índice (bookmarks) y los avisos. Sin texto en ninguna página, el recurso queda `failed` («requiere OCR»).
- Al confirmar la estructura, los nodos guardan sus páginas **del archivo** en `page_start`/`page_end` (D12-f) y cada capítulo recibe un recurso hijo (`parent_source_id` = el PDF) con su texto armado desde `source_pages`, con una marca `[p. 47]` por página (la etiqueta impresa) para que la síntesis cite páginas.
- El worker también guarda las imágenes de cada página como PNG en `files`, y su lugar en `source_page_images` (página y orden de arriba hacia abajo). El texto del capítulo las marca al final de su página con la URL con que las sirve el gateway, para que la traducción las ponga junto a su figura.

### Lectura (`outline_nodes.read_at` y `reading_sessions`, D11-a)

- `outline_nodes.read_at` es cuándo marcaste el capítulo como leído (null: sin leer). Se escribe con SQL directo para no cambiar `updated_at`, que es de la estructura.
- `reading_sessions` tiene una fila por cada carga de la página del capítulo. `active_seconds` lo informa la interfaz cada minuto y al salir; el servidor no lo deja bajar ni superar el tiempo real desde `started_at` (más 10 s de holgura), y una sesión sin avisos por 6 horas ya no acepta más (`reading-rules.ts`). `finished_at` es la hora en que pulsaste «Leído» en esa visita.
- El tiempo dedicado a un capítulo es la suma de sus sesiones; el de un material, la de todas las suyas (`GET /api/materials/:id/reading`). Borrar un capítulo o un material borra sus sesiones en cascada.

### Banco de preguntas (`concepts`, `questions`, fase 6)

- Solo las preguntas `approved` entran en las pruebas. Las genera `generate_quiz` en `draft`, con `job_id` para borrar los borradores si el trabajo se libera sin terminar.
- `generate_quiz` y `generate_guiding_questions` **no cambian `sources.status`**, porque ese estado es el avance del capítulo.
- Un `generate_quiz` de un capítulo sin recurso procesado no tiene `source_id`: `payload.artifactId` apunta a la versión del texto escrito (D14).
- `format_text`, `translate_text`, `synthesize_text` y `digest_text` (D15) tampoco tienen `source_id`: `payload.from` es `text` o `formatted` (con `artifactId`) u `original` (con `sourceId`).
- En una `translation`, `content_json` guarda qué párrafo calza con cuál; con `segments`, está a medias. Ver [16](16-textos-del-capitulo.md).
- Descartar un borrador lo **borra**, junto con los conceptos en borrador que quedan sin preguntas. Una aprobada no se borra: se **retira** (`retired`) y sus respuestas siguen en la estadística.
- Editar una pregunta sube `version` y recalcula `checksum`. No se agregan ni se quitan alternativas, porque las pruebas guardan sus ids. No queda historial de versiones: una prueba antigua muestra el texto nuevo.

### Pruebas (`quiz_blueprints`, `quiz_sessions`, `quiz_session_items`)

- `config_snapshot` copia la configuración al empezar, así editar o borrar la receta no altera las pruebas hechas. En una repetición, `originBlueprintId` dice de qué receta viene (su `blueprint_id` es nulo).
- El plazo lo fija el servidor (`deadline_at`). Una prueba vencida pasa a `expired` cuando alguien la consulta: no hay un proceso que las cierre.
- Al cerrar, las preguntas sin responder quedan con `is_correct = false`.
- `selected_option_ids`, `option_order` y `scope_node_ids` son arreglos de uuid **sin FK**; los valida `content-service`.
- El dominio, la evolución por semana y la calidad del banco salen de estas tablas al pedir la página. No hay tablas ni vistas para eso.

### `api_tokens`

El token completo es `aula_<key_id>_<secreto>` y se muestra una sola vez al crearlo. auth-service busca por `key_id` y compara el hash del secreto (`token_hash`). Los scopes se comprueban por ruta en el gateway (`api-token-scopes.ts`): `jobs:process` para `/mcp`, `content:read` para GET y `content:write` para el resto.

### Enums

Los enums se guardan como `varchar` con un `CHECK`, no como tipos `ENUM` de Postgres: agregar un valor es reemplazar el `CHECK` en una migración nueva, sin reescribir la tabla.

| Enum | Columna | Valor → etiqueta en la interfaz | En código |
|---|---|---|---|
| `material_status` | `materials.status` | `planned` Planificado · `in_progress` En curso · `paused` Pausado · `completed` Terminado · `archived` Archivado | `MATERIAL_STATUSES` |
| `priority` | `materials.priority` | `high` Alta · `medium` Media · `low` Baja | `PRIORITIES` |
| `source_status` | `sources.status` | `pending` Pendiente de proceso · `processing` Procesando · `processed` Procesado, por revisar · `approved` Aprobado · `failed` Error · `discarded` Descartado | `SOURCE_STATUSES` |
| `source_kind` | `sources.kind` | `transcript` Transcripción · `markdown` · `pdf` · `url` · `text` Texto | `SOURCE_KINDS` |
| `source_channel` | `sources.channel` | `web` · `filesystem` · `migration` Migración · `crawler` | `SOURCE_CHANNELS` |
| `job_status` | `processing_jobs.status` | `queued` En cola · `claimed` Tomado · `completed` Completado · `failed` Fallido · `cancelled` Cancelado | `JOB_STATUSES` |
| `job_processor` | `processing_jobs.processor` | `claude_code` · `worker_local` · `worker_api` | `JOB_PROCESSORS` |
| `job_task` | `processing_jobs.task` | `format_and_summarize`, `extract_pdf_outline` (worker), `extract_pdf_text`, `summarize_book_chapter`, `translate_book_chapter`, `discover_docs`, `capture_doc_page`, `summarize_doc_page`, `generate_study_guide`, `generate_flashcards`, `generate_quiz`, `chunk_and_embed`, `detect_doc_changes`, `generate_guiding_questions`, `propose_book_outline`, `translate_text`, `synthesize_text`, `digest_text`, `format_text`. Las que procesa un agente están en el catálogo de `task-catalog.ts` | `JOB_TASKS` |
| `review_status` | `artifacts.review_status` | `draft` Borrador · `approved` Aprobado · `discarded` Descartado | `REVIEW_STATUSES` |
| `todo_status` | `todos.status` | `backlog` Backlog · `todo` Por hacer · `doing` Haciendo · `done` Hecho | `TODO_STATUSES` (`todo.contracts.ts`) |
| `attachment_kind` | `attachments.kind` | `file` Archivo · `link` Enlace | `ATTACHMENT_KINDS` |
| `artifact_kind` | `artifacts.kind` | `formatted_transcript` Transcripción formateada · `summary` Síntesis · `study_guide` Guía de estudio · `guiding_questions` Preguntas guía · `glossary` Glosario · `mind_map` Mapa mental · `reading_plan` Plan de lectura · `lab` Laboratorio · `note` Nota · `overview` Ficha · `notebook_summary` Resumen del cuaderno · `translation` Traducción · `synthesis` Síntesis a pedido · `digest` Resumen · `formatted_text` Texto formateado | `ARTIFACT_KINDS` |

Los del estudio están en `study.contracts.ts`:

| Enum | Columna | Valor → etiqueta o significado | En código |
|---|---|---|---|
| `bank_status` | `concepts.review_status`, `questions.review_status` | `draft` borrador · `approved` aprobada · `retired` retirada | `BANK_STATUSES` |
| `question_type` | `questions.type` | `single_choice` Selección única · `multiple_choice` Selección múltiple · `true_false` Verdadero o falso · `open` Abierta (todavía no se puede generar) | `QUESTION_TYPES` |
| `selection_strategy` | `quiz_blueprints.selection_strategy` | `random` al azar · `weak_first` puntos débiles primero · `unseen_first` no vistas primero · `spaced` (la base la admite, la API todavía no) | `SELECTION_STRATEGIES`, `AVAILABLE_STRATEGIES` |
| `quiz_session_status` | `quiz_sessions.status` | `in_progress` en curso · `submitted` entregada · `expired` vencida · `abandoned` (sin uso todavía) | `QUIZ_SESSION_STATUSES` |

Ya no son enums:

- **`outline_nodes.kind`**: su `CHECK` solo valida el formato (`^[a-z][a-z0-9_]{0,19}$`); los valores válidos los define la plantilla del material. `NODE_KINDS` queda como referencia de los niveles de las plantillas del sistema.
- **`notebooks.type`**: lo reemplazó la plantilla del material (`materials.template_id`). `NOTEBOOK_TYPES` solo lo usa la migración de la fase 2.5.

### Índices y restricciones importantes

Claves naturales (hacen idempotente la importación de los `.md`):

- `categories (owner_id, slug)` y `notebooks (owner_id, slug)`: **únicos**.
- `materials (owner_id, code)`: **único** cuando `code` no es nulo (un material planificado no tiene código).
- `material_templates (COALESCE(owner_id, '0000…'), key)`: **único**; las plantillas del sistema comparten un mismo espacio de claves.
- `outline_nodes (material_id, kind, slug)`: **único** cuando hay slug.
- `sources (material_id, origin_path)`: **único** cuando `origin_path` no es nulo; reimportar el mismo archivo actualiza en vez de duplicar.

Versiones y trabajos:

- `artifacts (node_id, kind) WHERE is_current AND kind <> 'note'`: **único parcial**, una sola versión vigente de cada tipo por nodo (síntesis, transcripción formateada).
- `artifacts (node_id, slug) WHERE is_current AND kind = 'note'`: **único parcial**, varias notas por capítulo, una vigente por slug (D10-a). `CHK_artifacts_node_note_slug` exige slug en una nota de capítulo.
- `attachments`: `CHK_attachments_target` exige `file_id` en un `file` y `url` en un `link` (nunca los dos). Su `file_id` es `ON DELETE RESTRICT`: un archivo solo se borra cuando ningún adjunto lo usa, y entonces el gateway lo borra del disco. Borrar un capítulo o un material borra sus adjuntos en cascada. `files.storage_key` es único.
- Para los artefactos sin nodo (notas, ficha): `(material_id, kind, slug) WHERE is_current` y, para los del cuaderno, `(notebook_id, kind, slug) WHERE is_current`.
- `CHK_artifacts_owner`: `num_nonnulls(material_id, notebook_id) = 1`; un artefacto es del material o del cuaderno.
- `processing_jobs (source_id) WHERE status IN ('queued', 'claimed')`: **único parcial**, un solo trabajo activo por recurso.
- `CHK_processing_jobs_attempts`: `0 <= attempts <= max_attempts`.

Estudio (fase 6):

- `concepts (material_id, node_id, lower(name))`: **único**, con `NULLS NOT DISTINCT`.
- `questions (material_id, checksum) WHERE review_status <> 'retired'`: **único parcial**, no se repite un enunciado en el material.
- `quiz_sessions (owner_id, blueprint_id) WHERE status = 'in_progress' AND blueprint_id IS NOT NULL`: **único parcial**, una sola prueba en curso por persona y receta.
- `quiz_session_items (session_id, question_id)` y `(session_id, position)`: **únicos**.
- Borrados: un capítulo borra en cascada sus conceptos y preguntas, y una pregunta borrada, sus apariciones en pruebas. Borrar una receta conserva sus pruebas (`SET NULL`).

Consultas frecuentes:

- `processing_jobs (status, processor, priority DESC, created_at)`: tomar el siguiente trabajo (`FOR UPDATE SKIP LOCKED`).
- `processing_jobs (material_id, created_at DESC)`: la cola de un material.
- `outline_nodes (material_id, parent_id, position)`: el orden del árbol.
- `materials (notebook_id, position)` y `materials (owner_id, roadmap_position) WHERE roadmap_position IS NOT NULL`: los materiales de un cuaderno y el roadmap.
- `sources (material_id, checksum)` y `sources (status)`: contenido repetido y recursos pendientes.
- `api_tokens (user_id, created_at)`: la lista de tokens en **Mi cuenta**.
- `todos (owner_id, status, position)`: el tablero de tareas.
- 🔜 `chunks` con índice HNSW sobre `embedding` cuando llegue la fase RAG.

Borrados: borrar un cuaderno borra sus materiales y, en cascada, su estructura, recursos, trabajos y artefactos. Una plantilla en uso no se puede borrar (`ON DELETE RESTRICT`).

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
    approved --> approved : editas o restauras (nueva versión)
```

Cada edición crea una **nueva versión** (`version + 1`, `is_current = true`); la anterior queda como historial (ver «Versiones de un artefacto»).

### Pregunta y concepto (`review_status`, fase 6)

```mermaid
stateDiagram-v2
    state "draft · Borrador" as draft
    state "approved · Aprobada" as approved
    state "retired · Retirada" as retired
    [*] --> draft : generate_quiz
    draft --> approved : apruebas (también aprueba sus conceptos)
    draft --> [*] : descartas (se borra)
    approved --> retired : retirar
    retired --> approved : restaurar
```

`retirar` y `restaurar` son acciones de las preguntas.

### Prueba (`quiz_sessions.status`, fase 6)

```mermaid
stateDiagram-v2
    state "in_progress · En curso" as in_progress
    state "submitted · Entregada" as submitted
    state "expired · Vencida" as expired
    [*] --> in_progress : empezar o repetir
    in_progress --> submitted : entregar
    in_progress --> expired : pasó el plazo y alguien la consulta
    submitted --> [*]
    expired --> [*]
```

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

El **avance** (porcentaje de capítulos con síntesis aprobada, flashcards pendientes de repaso, etc.) no se guarda: lo calcula `content-service` al pedirlo (`ProgressService`, [12](12-visor-de-avance.md)).
