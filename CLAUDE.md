# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es

Aplicación web para navegar por los cursos de Udemy cuyas notas están en el directorio padre (`../`, raíz `01-udemy-v1`). Desde la fase 1 de `doc/as-to-be/08-plan-de-migracion.md`, el contenido vive en PostgreSQL (`content-service`, esquema `content`). Los `.md` de las carpetas de categoría (`../NN-nombre/`) y `../_roadmap.md` se cargan con `frontend/scripts/migrar-contenido.ts`, de forma idempotente. El frontend pide el catálogo a la API.

```
Navegador ── React + Vite (:5173) ──/api (proxy)──▶ api-gateway (Nest HTTP, :3000)
                                                        │ TCP (ClientProxy)
                                         ┌──────────────┴──────────────┐
                                         ▼                             ▼
                          auth-service (Nest TCP, :3001)   content-service (Nest TCP, :3002)
                                         └──────────────┬──────────────┘
                                                        ▼
                                     PostgreSQL + pgvector (:5432), esquemas auth y content
.md de los cursos ──(scripts/migrar-contenido.ts, POST /api/import/catalog)──▶ api-gateway
Claude Code (skill aula-procesar) ──/mcp (MCP, token de API)──▶ api-gateway
```

El directorio padre tiene su propio `CLAUDE.md`, con las skills (`publicar-curso`, `procesar-capitulo`, `aula-procesar`) y el hook de validación, que solo se cargan si Claude Code se abre desde la raíz `01-udemy-v1`. Ni esta carpeta ni la raíz son repositorios git.

## Comandos

```bash
# Todo con Docker (requiere ../.env: copia .env.example y completa JWT_SECRET y POSTGRES_PASSWORD)
docker compose up -d --build                     # postgres + auth-service + content-service + api-gateway + worker
docker compose logs -f api-gateway auth-service content-service
curl localhost:3000/api/ready                    # 200 si cada microservicio y su BD responden; 503 si no
docker compose down                              # -v también borra la base de datos
sh scripts/respaldar.sh                          # respaldo de la base y de los archivos adjuntos en respaldos/

# Frontend (frontend/)
npm run dev          # http://localhost:5173; /api se envía a API_URL (por defecto http://localhost:3000)
npm run build        # tsc -b && vite build
npm run lint         # oxlint

# Backend (backend/)
npm run build / npm test / npm run lint          # nest build, Vitest, oxlint --type-aware
npx vitest run src/auth-service/auth.service.spec.ts   # una sola prueba

# Backend sin Docker (solo Postgres en Docker: docker compose up -d postgres)
npm run dev:build    # terminal 1: nest build --watch
npm run dev:auth     # terminal 2
npm run dev:content  # terminal 3
npm run dev:gateway  # terminal 4
npm run dev:worker   # terminal 5 (opcional): lee los PDF de los libros
# Si los contenedores también corren, los puertos 3000, 3001 y 3002 quedan ocupados.

# Cargar o actualizar los .md en la base (desde la raíz 01-udemy-v1; no necesita npm install)
node app-doc-curso/frontend/scripts/migrar-contenido.ts --dry-run
AULA_EMAIL=... AULA_PASSWORD=... node app-doc-curso/frontend/scripts/migrar-contenido.ts   # AULA_API_URL, AULA_NOTES_ROOT

# Validar el formato de las notas (desde la raíz 01-udemy-v1; no necesita npm install)
node app-doc-curso/frontend/scripts/validar-contenido.ts [--resumen | --curso <ID> | --json]
```

El frontend no tiene pruebas. Para comprobarlo, usa `npm run build` (incluye el chequeo de tipos) y `npm run lint`.

## Frontend: el contenido como contrato

- `src/content/index.ts` tiene el catálogo **categoría → cuaderno → material** que entrega `GET /api/catalog` (`categories`, `notebooks`, `templates`, `roadmap`). Un material conserva la forma del curso de la fase 1 (`Course`, con `materialId`, `notebookId` y `platformSlug` = clave de su plantilla). Las `platforms` se derivan de las plantillas para las páginas `/cursos/:plataforma`. `roadmap` es la lista global (D9): materiales de cualquier plantilla, cada uno en su cuaderno; `Notebook.planned` tiene los planificados (sin código). `CatalogGate` (`src/content/CatalogGate.tsx`) lo carga antes de mostrar las páginas privadas, que lo leen de forma síncrona (`findCourse`, `findNotebook`, `findTemplate`, `notebooks`, `platforms`...). `reloadCatalog()` lo vuelve a pedir después de un cambio; los componentes que deben repintarse llaman a `useCatalogVersion()`. El orden (secciones, módulos, notas, cursos) se aplica aquí, igual que antes.
- `scripts/migrar-contenido.ts` (`aula migrar`) lee la raíz de las notas con los parsers de `parse.ts` y las mismas reglas de visibilidad de antes, inicia sesión y envía el contenido a `POST /api/import/catalog` en varias llamadas: categorías, un curso por llamada y al final el roadmap.
- `src/content/parse.ts` interpreta cada archivo:
  - las tablas de `_index.md` y `_roadmap.md`;
  - el encabezado `# Sección N: ...`;
  - los enlaces a capítulos, `- [N. Título](../modulos/x.md)`;
  - el encabezado `# Capítulo N: ...`;
  - el primer `# ` de cada archivo de `notas/`.

  **Si cambia el formato de las notas, hay que ajustar este archivo.** `scripts/validar-contenido.ts` y `scripts/migrar-contenido.ts` reutilizan los mismos parsers, así que lo que aprueba el validador es lo que se importa. Un hook `PostToolUse` de la raíz lo ejecuta en modo `--hook` después de cada edición.
- Una categoría aparece si su carpeta `NN-*` tiene `_index.md` o algún curso con contenido. Un curso con contenido pero sin fila en el índice también aparece, con su ID como título. Un curso con solo transcripciones no se importa (el script avisa).
- El roadmap se edita desde la app con `POST/PUT/DELETE /api/roadmap` (cada fila se identifica por el id de su cuaderno). Ya no se escribe `_roadmap.md`: si lo editas a mano, vuelve a correr la migración.
- `vite.config.ts` solo tiene el proxy de `/api` (a `API_URL`).
- Rutas: los cuadernos están en `/cuadernos/:slug` (`/cuadernos/nuevo`, `/cuadernos/:slug/nuevo?plantilla=` para agregar un material). Todas las de un material cuelgan de `/cursos/:plataforma/:id`, donde la plataforma es la clave de la plantilla (las antiguas sin plataforma redirigen). Las notas están en `/cursos/:plataforma/:id/notas/:slug` (`notas/nueva` y `notas/:slug/editar` abren `NoteFormPage`; en la interfaz se llaman «Notas» 📝, igual que las del capítulo (D10-e); en la interfaz, «recurso» es solo el texto que se procesa: transcripción, Markdown o texto) y el roadmap en `/roadmap` (vista «Avance», `ProgressBoard.tsx`, o «Lista» con `?vista=lista`; `?cuaderno=<id>` abre el formulario con ese cuaderno; `/cursos/:plataforma/roadmap` redirige). `ProtectedRoute` y `GuestRoute` (`src/auth/`) separan las páginas privadas del login y el registro.
- El contenido ya no va en el bundle: la API lo entrega solo con sesión y cada usuario ve lo que importó.
- Fases 2 y 2.5 (edición desde la web): las pantallas están en `src/pages/studio/` y sus llamadas en `src/studio/api.ts`. `NotebookPage` (ficha y alta del cuaderno), `MaterialFormPage` (campos según la plantilla; mover de cuaderno), `StructurePage` (árbol genérico con las etiquetas de los niveles de la plantilla; el temario pegado solo si tiene `outlineImport`), `TemplatesPage` (`/plantillas`), más `/cola`, `/revision` y `/cuenta` (con los tokens de API, `ApiTokensCard.tsx`). Las pantallas de edición usan `Course.materialId` y llaman a `reloadCatalog()` después de cambiar el árbol. La página de un capítulo (`ModulePage`) usa `ChapterWorkspace.tsx` (D10) cuando el módulo trae `nodeId`: edita la síntesis y la transcripción formateada en el lugar, muestra arriba la barra de lectura (`ChapterReading.tsx`: cronómetro de la visita, tiempo dedicado y «✓ Marcar como leído»), las «Notas» del capítulo como acordeón y, en `ChapterAttachments.tsx`, sus archivos y enlaces (la subida usa `XMLHttpRequest` para mostrar el progreso).
- `scripts/importar-transcripciones.ts` (`aula importar`) sube una carpeta de textos a un material (por su código), en el nivel de su plantilla que acepta texto. Comparte el inicio de sesión con `aula migrar` en `scripts/aula-api.ts`, que acepta `AULA_TOKEN` (token de API) en lugar de `AULA_EMAIL` y `AULA_PASSWORD`.

## Backend: NestJS 12 en ESM

**Antes de tocar el backend, lee `backend/AGENTS.md`** (lo importa `backend/CLAUDE.md`). Sus skills de Nest están en `backend/.claude/skills/`. Esa versión de Nest probablemente es más nueva de lo que conoces; consulta https://docs.nestjs.com/llms.txt.

- Es un solo build con varios puntos de entrada y no hay `src/main.ts`:
  - `src/api-gateway/main.ts`: HTTP, `GATEWAY_PORT`;
  - `src/auth-service/main.ts`: microservicio TCP, `AUTH_SERVICE_PORT`;
  - `src/content-service/main.ts`: microservicio TCP, `CONTENT_SERVICE_PORT` (3002);
  - `src/worker/main.ts` (fase 4): contexto de aplicación sin puertos que toma los trabajos `worker_local`.

  El `Dockerfile` construye una imagen por servicio con `ARG APP`.
- `src/contracts/auth.contracts.ts` lo comparten el gateway y auth-service:
  - los patrones de mensaje `auth.register`, `auth.login`, `auth.verify`, `auth.changePassword`, `auth.health` y `auth.tokens.*` (tokens de API, fase 3);
  - el token `AUTH_SERVICE`;
  - `PublicUser`;
  - los DTOs, con class-validator;
  - `RpcErrorPayload`. auth-service lanza `RpcException` con `{ statusCode, message }` y el gateway lo traduce al mismo código HTTP.
- `src/contracts/content.contracts.ts`: patrones `content.*`, el token `CONTENT_SERVICE`, el esquema `content` y los enums del dominio. Sus valores van en inglés (decisión D7) y las etiquetas en español están en los mapas `*_LABELS`. Todo mensaje lleva `ownerId`, que el gateway toma siempre de la sesión.
- `src/contracts/processing.contracts.ts` (fase 3): vistas y DTOs del procesamiento de la cola (`ClaimedJobView`, `TaskTemplate`...).
- `src/contracts/catalog.contracts.ts`: la vista `CatalogView` (misma forma que el catálogo del frontend), los DTOs de importación y `RoadmapItemDto`.
- El gateway llama a los microservicios con `sendRpc` (`src/api-gateway/rpc/send-rpc.ts`): aplica un timeout de 5 s y traduce `RpcErrorPayload` al mismo código HTTP. Un timeout o un error de conexión responde 503.
- Salud: `GET /api/health` indica que el gateway está vivo. `GET /api/ready` (`@nestjs/terminus`) consulta `auth.health` y `content.health`, que a su vez hacen `SELECT 1` en su base de datos.
- Autenticación en el gateway: un guard global de `@nestjs/authentication` exige sesión en todas las rutas, salvo las marcadas con `@Public()`. `CookieAuth` lee el JWT de la cookie httpOnly `access_token` y le pide a auth-service que lo valide (`auth.verify`). Si auth-service no responde, la petición falla con 503, no con 401. Después corre `ApiKeyAuth` (fase 3, `ApiKeyProvider`): `Authorization: Bearer aula_<id>_<secreto>`; auth-service guarda solo el hash (`auth.api_tokens`). Sus scopes se comprueban por ruta en `api-token-scopes.ts`: `jobs:process` para `/mcp`, `content:read` para GET y `content:write` para el resto. `/api/tokens` y la cuenta solo aceptan la cookie (`@Authenticate({ providers: [CookieAuth] })`).
- auth-service usa TypeORM y Postgres con `synchronize: false`, en el esquema `auth` (`search_path=auth`, así las migraciones sin esquema caen ahí). `initAuthDataSource` crea el esquema, traslada `public.migrations` y `public.users` de una base anterior a la fase 1 y luego corre las migraciones (`migrationsRun: false`). Las migraciones se registran a mano en `auth-service.module.ts`. Las contraseñas se hashean con scrypt.
- content-service es dueño del esquema `content` (`schema: 'content'` en TypeORM, con su propia tabla `content.migrations`). TypeORM no crea el esquema, así que `initContentDataSource` (`dataSourceFactory`) lo crea antes de correr las migraciones; por eso usa `migrationsRun: false`. Las migraciones también se registran a mano, en `content-service.module.ts`.
- content-service, `catalog/`: `ImportService` (importación idempotente por claves naturales; un artefacto que cambió se guarda como versión nueva, salvo que la vigente se haya editado o procesado en la app: D10-b, se conserva y se avisa), `CatalogService` (arma `CatalogView`) y `RoadmapService` (fila con Avance = el material con ese código; sin Avance = material `planned` sin código, de cualquier plantilla, en un cuaderno real; ver `doc/as-to-be/10-roadmap.md`). «Empezar» (`NotebookService.startMaterial`, `POST /api/materials/:id/start`) le da su código al planificado y copia la URL y el autor de la fila a los campos vacíos de la plantilla (`roadmapFieldValues`). Cada curso importado es un material de la plantilla `udemy`. Las reglas puras están en `catalog-rules.ts`. Los enums son `varchar` + `CHECK`, y los textos originales de los `.md` se guardan en `materials.metadata` (claves reservadas `statusText`, `startDateText`, `roadmap`; el resto son los campos de la plantilla) para mostrar exactamente lo mismo.
- Modelo D8 (fase 2.5, `doc/as-to-be/09-cuadernos-materiales-y-plantillas.md`): `notebooks` es el tema; `materials` (cuaderno + plantilla + código `<PREFIJO>-NNN-<slug>`) es dueño de `outline_nodes`, `sources` y `processing_jobs` (`material_id`); un artefacto cuelga de un material o del cuaderno (CHECK). `material_templates` guarda las plantillas como datos (`levels` y `fields` en jsonb; `owner_id` null = del sistema, solo lectura). `outline_nodes.kind` es la clave de un nivel (CHECK por regex).
- content-service, `studio/` (fases 2 y 2.5): `NotebookService` (categorías, cuadernos y materiales; mover un material solo cambia su cuaderno), `TemplateService` (plantillas; en uso solo se agregan niveles al final, 403 para las del sistema, 409 al borrar una en uso), `OutlineService` (árbol genérico y temario pegado), reglas puras de plantillas en `template-rules.ts`, `QueueService` (recursos y `processing_jobs`; se encola `tasks[0]` del nivel) `ReviewService` (aprobar o descartar borradores; cada uno trae `replaces`, la versión que reemplaza, para advertir si se editó a mano: D10-b), `NoteService` (notas escritas desde la web: artefactos `note` identificados por slug dentro de su alcance, el material o un capítulo (`NoteScope`); título = primer `# `, editar crea versión nueva, borrar descarta la vigente; `POST/PUT/DELETE /api/materials/:id/notes[/:slug]` y `/api/nodes/:id/notes[/:slug]`) y `ChapterService` (D10, `doc/as-to-be/11-capitulo-recursos-notas-y-edicion.md`: `GET /api/nodes/:id` con síntesis, transcripción formateada y notas del capítulo; `PUT /api/nodes/:id/artifacts/:kind` guarda `summary`, `formatted_transcript` o `guiding_questions` editados como versión nueva aprobada, y si la vigente es un borrador equivale a aprobarlo con edición; `GET …/artifacts/:kind/versions` da el historial y `POST …/versions/:version/restore` restaura (409 con un borrador pendiente); reglas en `chapter-rules.ts`). Un capítulo puede tener varias notas (índice `UQ_artifacts_current_node_note`); el catálogo solo entrega las notas del material, y ninguna tarea de la cola puede generar `note` (`assertOutputKind`). `ReadingService` (D11-a, `doc/as-to-be/12-visor-de-avance.md`: capítulo leído (`outline_nodes.read_at`) y tiempo de lectura (`reading_sessions`, una por carga de la página; los segundos activos los informa la interfaz y `reading-rules.ts` los acota); rutas `POST /api/nodes/:id/reading-sessions`, `POST /api/reading-sessions/:id/beat`, `PUT/DELETE /api/nodes/:id/read` y `GET /api/materials/:id/reading`), `ProgressService` (D11, `progress/`: `GET /api/progress?tz=` arma el avance de cada material empezado para el visor del Roadmap: etapa de cada capítulo, horas, ritmo y días con actividad en la zona del navegador; reglas en `progress-rules.ts`), `AttachmentService` (D10, iteraciones 2 y 3: archivos y enlaces de un capítulo o del material (`AttachmentScope`), con orden (`position`), tablas `files` y `attachments`; quitar el último uso de un archivo devuelve su `storage_key` para que el gateway lo borre del disco; reglas en `attachment-rules.ts`). Las transiciones de estado válidas están en `state-rules.ts` (409 si no se permite) y la limpieza de `.vtt`/`.srt` y el parser del temario en `text-rules.ts`. Hay un solo trabajo activo por recurso (índice único parcial); cancelar un trabajo descarta su recurso. Las rutas REST están en `api-gateway/content/studio.controller.ts` y los DTOs en `contracts/studio.contracts.ts` y `contracts/template.contracts.ts`.
- Archivos adjuntos (D10-c, `doc/as-to-be/11-capitulo-recursos-notas-y-edicion.md`): los guarda y los sirve **solo el gateway** con `@nestjs/storage` (`StorageModule` con un `LocalDisk` en `FILES_DIR`, el volumen `files` en Docker; cambiar a `S3Disk` no toca nada más). `AttachmentsController` sube con `FileInterceptor` + `uploadToDisk` (límite `FILES_MAX_BYTES`, 500 MB, que el frontend lee de `GET /api/attachments/limits`; el tipo se detecta por los primeros bytes; la clave es `xx/{uuid}`, ver `attachment-storage.ts`) y descarga con `serveFile` (adjunto por omisión, `?inline=1` solo para PDF e imágenes, `Range`, `ETag`). content-service guarda los metadatos y decide el dueño; si rechaza una subida, el gateway borra el archivo. Al borrar un capítulo, material o cuaderno, `FileJanitor` pide los archivos huérfanos (`content.files.purgeOrphans`) y los borra del disco. `pg_dump` no respalda el volumen.
- MCP (fase 3): `McpModule` de `@nestjs/mcp` en `api-gateway.module.ts`, Streamable HTTP sin estado en `/mcp` (excluido del prefijo `/api` en `main.ts`). Las herramientas `aula_*` están en `api-gateway/mcp/aula-tools.ts`: no tienen lógica propia, cada una es un mensaje `content.processing.*` con el dueño de la sesión o del token (`@CurrentUser()`), y responden en Markdown (`mcp/format.ts`).
- content-service, `processing/` (fase 3): `ProcessingService` toma un trabajo con `FOR UPDATE SKIP LOCKED` y un lease (`JOB_LEASE_SECONDS`, 900), guarda los artefactos en borrador (`generatedBy: claude_code`, versión nueva del artefacto del nodo; volver a guardar el mismo `kind` en el mismo trabajo lo reemplaza), completa (exige los artefactos obligatorios de la tarea; el recurso pasa a `processed`) o libera el trabajo (descarta sus borradores; a la cola o `failed` según los intentos). `releaseExpiredJobs` libera los leases vencidos al listar, tomar o abrir la cola. El catálogo de tareas (`task-catalog.ts`: instrucciones, artefactos y formato por tarea) es la fuente de las reglas de redacción; `aula_tomar_trabajo` lo entrega con el texto. Reglas puras en `processing-rules.ts`.
- Libros en PDF (fase 4, `doc/as-to-be/13-libros-pdf.md`): content-service, `book/`. `BookService` lleva el PDF del material (un recurso `pdf` con `sources.file_id`; subir otro reemplaza al anterior y devuelve su `storage_key` para borrarlo), encola `extract_pdf_outline` para `worker_local`, guarda lo que el worker extrae (`source_pages`: texto y número impreso por página; `sources.metadata`: páginas, índice propuesto, avisos) y confirma la estructura: nodos por número con `page_start`/`page_end` (páginas del archivo) y un recurso hijo por capítulo (`parent_source_id`) con su texto marcado `[p. 47]`, en cola. Reglas puras en `book-rules.ts`. El worker (`src/worker/`) habla con content-service por TCP (`content.worker.*`, sin dueño: solo dentro de la red de Docker), lee el archivo con el mismo `StorageModule` (en Docker, el volumen `files` con escritura, para las imágenes) y extrae con `unpdf`. Un PDF sin texto falla con «requiere OCR». También extrae las imágenes de cada página (PNG con `sharp`, en el volumen `files`, que el worker monta con escritura; tabla `source_page_images`); el texto del capítulo las marca y la traducción las pone junto a su figura (`GET …/book/images/:imageId`). `…/book/reextract` vuelve a leer el PDF y `…/book/rebuild` rearma y reencola capítulos aunque ya se hayan procesado. Los capítulos de la plantilla `book` se **traducen** (`translate_book_chapter` v3, se guarda como `summary`), no se sintetizan, y la misma tarea entrega sus **preguntas guía** (`guiding_questions`). Iteración 2 (estudio del libro): al confirmar la estructura se encola la **guía de estudio** del material (`generate_study_guide`, artefacto `study_guide` sin nodo, que sale de `studyGuideText`). Los capítulos ya traducidos piden sus preguntas con `generate_guiding_questions`. Para un PDF sin bookmarks, Claude Code propone el índice (`propose_book_outline` + la herramienta `aula_proponer_estructura`, que lo deja en `pdf.metadata.outline` con `outlineBy: 'claude_code'`). Esos textos son recursos hijos del PDF sin nodo, con `sources.metadata.bookRole`. Para los textos largos, `aula_tomar_trabajo` entrega la parte 1 (`splitText`, unos 30 000 caracteres), `aula_leer_texto` las demás y `aula_guardar_artefacto` con `agregar: true` las suma al borrador. Las rutas están en `api-gateway/content/book.controller.ts` (`/api/materials/:id/book`, `…/book/pdf`, `…/book/toc`, `…/book/confirm`, `…/book/study-guide`, `…/book/guiding-questions`, `…/book/outline-request`) y la página en `frontend/src/pages/studio/BookPage.tsx` (`/cursos/:plataforma/:id/libro`); el capítulo muestra el PDF en su página (`ChapterPdf` en `ChapterWorkspace.tsx`).
- Estudio (fase 6, `doc/as-to-be/14-pruebas-y-dominio.md`), iteración 1: el **banco de preguntas**, en content-service, `study/`.
  - **Tablas:** `concepts` (lo que se mide, por capítulo), `questions`, `question_options` (cada alternativa con su feedback) y `question_concepts`. Las preguntas y los conceptos están en `draft`, `approved` o `retired`; solo las aprobadas entrarán en las pruebas.
  - **Generación:** `QuestionBankService.generate` encola `generate_quiz` con el recurso de texto del capítulo y `payload.count`. Esa tarea, igual que `generate_guiding_questions`, **no cambia el estado del recurso** (`keepsSourceStatus` en `processing-rules.ts`), porque ese estado es el avance del capítulo.
  - **Entrega del agente:** `aula_tomar_trabajo` trae el banco del capítulo (conceptos y enunciados que no hay que repetir). El agente entrega con la herramienta `aula_guardar_preguntas` (claves en español). `saveJobQuestions` valida con `question-rules.ts`: si hay errores de forma no guarda nada, y omite las repetidas por checksum del enunciado normalizado. Completar exige al menos una pregunta, y liberar el trabajo borra sus borradores.
  - **Revisión:** descartar borra la pregunta y los conceptos en borrador que quedan sin preguntas; aprobar aprueba sus conceptos.
  - **Rutas:** están en `api-gateway/content/study.controller.ts`: `/api/materials/:id/questions/bank`, `…/questions/generate`, `/api/review/questions` y `/api/questions/approve|discard`.
  - **Frontend:** `QuestionBankBox.tsx` (en la sección de estudio del libro) y `ReviewQuestions.tsx` (en Revisión).
- Estudio, iteración 2: las **pruebas** (`QuizService`, `study/quiz.service.ts`; reglas en `quiz-rules.ts`).
  - **Tablas:** `quiz_blueprints` (recetas: cantidad, `time_limit_seconds`, `scope_node_ids`, `selection_strategy` y `settings` jsonb con `feedbackMode` (`immediate` o `end`), `shuffleOptions` y `avoidRecent`), `quiz_sessions` (copia de la configuración en `config_snapshot`, `deadline_at` y nota; una sola `in_progress` por persona y receta) y `quiz_session_items` (pregunta, versión, `option_order` y respuesta).
  - **Reglas:** el sorteo `random` solo toma preguntas `approved` y deja al final las de las últimas pruebas. Si el banco no alcanza, la prueba empieza igual y avisa. El plazo lo controla el servidor (margen de 3 s): una respuesta tardía es 409, y una prueba vencida se cierra como `expired` cuando alguien la consulta. Se corrige todo o nada. Con `feedbackMode: immediate`, cada pregunta se responde una vez y el resultado se ve al instante. Con `end`, la respuesta se puede cambiar hasta entregar y el resultado (también `correctCount`) se oculta hasta el cierre. «Repetir» crea una prueba nueva con las mismas preguntas. Al entregar, las preguntas sin responder cuentan como incorrectas.
  - **Rutas:** `GET /api/materials/:id/quizzes`, `POST /api/materials/:id/quiz-blueprints`, `PUT/DELETE /api/quiz-blueprints/:id`, `POST /api/quiz-sessions`, `GET /api/quiz-sessions/:id`, `PUT …/items/:itemId`, `POST …/submit` y `POST …/repeat`.
  - **Frontend:** `QuizPages.tsx`, en `/cursos/:plataforma/:id/pruebas` (recetas, prueba nueva e historial) y `…/pruebas/:pruebaId` (la prueba en curso o su resultado, con «Qué repasar»).
- PostgreSQL usa la imagen `pgvector/pgvector:pg17`: la primera migración de content-service ejecuta `CREATE EXTENSION vector`, así que una imagen sin pgvector falla al arrancar.
- Convenciones ESM: los imports relativos terminan en `.js`, se usa `import.meta.dirname` en lugar de `__dirname`, y los mocks se crean con `vi.fn()`. Las pruebas son `*.spec.ts` junto al código. `@nestjs/observe` se quitó a propósito.
- Los servicios leen `../.env` cuando corren fuera de Docker. En Docker, las variables vienen de `docker-compose.yml`; auth-service y content-service no publican puertos y solo se alcanzan dentro de la red de Docker.
