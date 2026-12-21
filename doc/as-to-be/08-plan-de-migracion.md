# Plan de migración por fases

Cada fase termina con la app usable. No se avanza a la siguiente sin cumplir su criterio de terminado.

```mermaid
flowchart LR
    f0["<b>Fase 0</b><br/>Decisiones<br/>y esqueleto"] --> f1["<b>Fase 1</b><br/>Contenido a la BD<br/>(paridad)"]
    f1 --> f2["<b>Fase 2</b><br/>Estructura web +<br/>transcripciones Udemy<br/>+ estados"]
    f2 --> f25["<b>Fase 2.5</b><br/>Cuadernos, materiales<br/>y plantillas"]
    f25 --> f26["<b>Fase 2.6</b><br/>Roadmap de materiales"]
    f26 --> f3["<b>Fase 3</b><br/>MCP + skill<br/>aula-procesar"]
    f3 --> f4["<b>Fase 4</b><br/>Libros PDF"]
    f3 --> f5["<b>Fase 5</b><br/>Documentación<br/>por URL"]
    f4 --> f6["<b>Fase 6</b><br/>Estudio: flashcards,<br/>pruebas, RAG, agente"]
    f5 --> f6
```

| Fase | Entregables | Criterio de terminado |
|---|---|---|
| **0. Decisiones y esqueleto** ✅ | Resolver las decisiones abiertas (abajo). `content-service` vacío con su módulo, contratos y la primera migración. Imagen de Postgres con pgvector. | `docker compose up` levanta los 4 servicios; las pruebas pasan. **Cumplido el 2026-12-09** (ver [resultado de la fase 0](#resultado-de-la-fase-0)). |
| **1. Contenido a la base de datos** ✅ | Tablas `categories`, `notebooks`, `outline_nodes`, `sources`, `artifacts`. Comando `aula migrar` que reutiliza `parse.ts`. API de lectura. Frontend leyendo de la API (fuera `import.meta.glob`). Roadmap como cuadernos `planned` (Planificado). Mover `users` del esquema `public` al esquema `auth`. Redirección de las rutas viejas. | La app muestra **exactamente** lo mismo que hoy, pero desde la base de datos. Ejecutar la migración dos veces no duplica nada. **Cumplido el 2026-12-09** (ver [resultado de la fase 1](#resultado-de-la-fase-1)). |
| **2. Estructura web + Udemy + estados** ✅ | Crear y editar cuadernos y su árbol. Importar el temario pegado. Pantalla de carga de transcripciones (pegar o subir `.txt`, `.md`, `.vtt`, `.srt`). `processing_jobs` y estados. Comando `aula importar`. Pantalla de cola. Revisión y aprobación de artefactos. | Puedes armar un curso nuevo de cero en la web, subir sus transcripciones y verlas en estado Pendiente (`pending`). También desde la CLI. **Cumplido el 2026-12-09** (ver [resultado de la fase 2](#resultado-de-la-fase-2)). |
| **2.5. Cuadernos, materiales y plantillas** ✅ | Decisión [D8](09-cuadernos-materiales-y-plantillas.md): `notebooks` pasa a ser el tema; tablas `materials` y `material_templates` con 4 plantillas del sistema; migración de cada cuaderno a cuaderno + material. API y pantallas de cuadernos, materiales (crear, editar, mover) y plantillas propias. Estructura con las etiquetas de la plantilla. | Un cuaderno con dos materiales de plantillas distintas, uno de ellos de una plantilla propia; cargar transcripciones en ambos sin tocar código. Tus cursos actuales se ven igual que antes. **Cumplido el 2026-12-09** (ver [resultado de la fase 2.5](#resultado-de-la-fase-25)). |
| **2.6. Roadmap de materiales** ✅ | Decisión [D9](10-roadmap.md): cada fila del roadmap es un material de cualquier plantilla en un cuaderno real (sin cuadernos ocultos). «Empezar» le asigna código al material planificado. Roadmap en `/roadmap`, con plantilla y cuaderno; sección «Planificados» en la ficha del cuaderno. | Planificar un libro en el cuaderno AWS, verlo en su ficha y empezarlo desde ahí sin crear otro material. Mover una fila planificada a otro cuaderno. Tu roadmap actual se ve igual, ahora con su cuaderno. **Cumplido el 2026-12-10** (ver [resultado de la fase 2.6](#resultado-de-la-fase-26)). |
| **3. MCP + skill** ✅ | Tokens de API. Endpoint `/mcp` con las herramientas `aula_*`. Skill `aula-procesar` (las reglas de `curso-transcripciones`, leyendo y escribiendo por MCP). Plantillas en el catálogo de tareas. | `/aula-procesar` en Claude Code deja los capítulos en Procesado (`processed`) con sus dos artefactos en borrador, y la web los muestra. **Cumplido el 2026-12-10**: verificada con un cliente MCP y con Claude Code sobre transcripciones reales (ver [resultado de la fase 3](#resultado-de-la-fase-3)). |
| **4. Libros PDF** ✅ | Diseño en [13](13-libros-pdf.md); iteración 1 (subir el PDF, worker, estructura con páginas, capítulos a la cola, visor en el capítulo) cumplida el 2026-12-10; iteración 2 (guía de estudio, preguntas guía, índice propuesto por Claude Code) cumplida el 2026-12-11. La iteración 3 (lector con `react-pdf` y plan de lectura) es opcional. Almacén de archivos (ya existe desde D10-c). Worker con `extract_pdf_outline`. Plantillas de libro. Lector con visor PDF, notas y plan de lectura. | Subes un PDF con índice, se arma la estructura, procesas un capítulo y lo estudias con preguntas guía. **Cumplido el 2026-12-11.** |
| **5. Documentación por URL** (pendiente) | Worker con `discover_docs` y `capture_doc_page`. Explorador de páginas. Plantilla de documentación. Detección de cambios. | Desde `https://docs.nestjs.com` armas una ruta, eliges 5 páginas y quedan sintetizadas con su laboratorio. |
| **6. Estudio y agente** (en curso) | Hecho: banco de preguntas, pruebas y dominio (iteraciones 1 a 3 de [14](14-pruebas-y-dominio.md), cumplidas el 2026-12-11 y el 2026-12-12). Falta: flashcards con FSRS y repasos, `chunks` + embeddings + búsqueda. Chat con citas. Worker con la API de Claude para procesar sin Claude Code. | Repaso diario funcionando; el chat responde citando capítulo o página. |

Las fases 4 y 5 son independientes: hazlas en el orden que más te sirva.

## Migración del contenido actual (fase 1)

Implementada en `frontend/scripts/migrar-contenido.ts` (el `aula migrar` del diseño): un script de Node sin dependencias que reutiliza `parse.ts`, igual que el validador.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant CLI as migrar-contenido.ts
    participant P as parse.ts
    participant GW as api-gateway
    participant CS as content-service

    U->>CLI: --dry-run
    CLI->>P: NN-*/_index.md, secciones, modulos, transcripciones, notas, README, _roadmap.md
    P-->>CLI: catálogo en memoria (mismas reglas que el content/index.ts anterior)
    CLI-->>U: N categorías, M cursos, avisos
    U->>CLI: AULA_EMAIL / AULA_PASSWORD
    CLI->>GW: POST /api/auth/login (cookie de sesión)
    CLI->>GW: POST /api/import/catalog {categorías}
    loop un curso por llamada (una transacción cada una)
        CLI->>GW: POST /api/import/catalog {cuaderno con todo su contenido}
        GW->>CS: content.import.catalog {ownerId de la sesión}
    end
    CLI->>GW: POST /api/import/catalog {roadmap}
    CLI-->>U: nuevos / actualizados / sin cambios
```

Reglas de la migración, según el formato real de las notas:

| Caso en disco | Resultado en la base de datos |
|---|---|
| `secciones/NN-*.md` | Nodo `section`; sus enlaces `- [N. Título](../modulos/x.md)` son nodos `chapter` hijos |
| `modulos/NN-*.md` (síntesis en español) | Artefacto `summary` del capítulo, `approved`, `generated_by = migration` |
| `transcripciones/NN-*.md` con síntesis | Recurso `transcript` en `processed`, enlazado al capítulo; la síntesis apunta a él (`source_id`) |
| `transcripciones/NN-*.md` **sin** síntesis | Recurso `pending`. El trabajo en cola llega en la fase 2, con `processing_jobs` |
| Capítulo enlazado en la sección pero sin archivo | Nodo creado, sin artefacto (como hoy: aparece en la sección, no en los módulos) |
| Módulo o transcripción sin enlace en una sección | Nodo `chapter` sin padre |
| `notas/*.md` / `README.md` | Artefactos `note` / `overview` |
| Curso sin fila en `_index.md` | Cuaderno con su ID como título (como hoy) |
| Curso con solo transcripciones | No se importa (hoy la app no lo muestra); el script avisa |
| Fila de `_roadmap.md` con Avance | Se enlaza al cuaderno de ese curso (`roadmap_position` y la fila en `metadata.roadmap`) |
| Fila de `_roadmap.md` sin Avance | Cuaderno `planned` sin código |

Idempotencia: cada fila se busca por su clave natural (slug de la categoría, código del cuaderno, `kind` + slug del nodo, `origin_path` del recurso, nodo o slug del artefacto) y solo se escribe si cambió. Una síntesis cuyo contenido cambió en disco no se pisa: se crea la versión siguiente y la anterior queda con `is_current = false`. Lo que está en la base y ya no está en los `.md` se conserva.

La fase 3 ya está cerrada: los capítulos se pueden procesar directo en la app con `aula-procesar`. El flujo sobre archivos sigue disponible; si lo usas, vuelve a correr la migración cuando cambien los `.md`.

## Decisiones

### Tomadas

| # | Decisión | Resultado | Fecha |
|---|---|---|---|
| D1 | ¿Quién procesa con LLM al principio? | ✅ **Claude Code por MCP** en las fases 3 a 5. El worker con la API de Claude llega en la fase 6. | 2026-12-09 |
| D2 | ¿Microservicio nuevo o módulo dentro de uno existente? | ✅ **`content-service` como microservicio TCP**. El backend se mantiene en microservicios (ADR-01). | 2026-12-09 |
| D3 | ¿Dónde guardar los archivos? | ✅ **Volumen Docker detrás de la interfaz `FileStorage`**, con un `S3Storage` que se podrá enchufar en el futuro sin tocar los casos de uso. | 2026-12-09 |
| D4 | ¿Se agrega un comando para **exportar** la base de datos a archivos `.md`? | ✅ **Sí, opcional y sin prisa** (fase 2 o posterior). La copia exportada es de solo lectura. Ver la explicación abajo. | 2026-12-09 |
| D5 | ¿Multiusuario real? | ✅ **`owner_id` en cada cuaderno desde el inicio**; compartir cuadernos queda para después. | 2026-12-09 |
| D8 | ¿Un cuaderno es un material o un tema con varios materiales? | ✅ **Tema con varios materiales**, y cada tipo de material es una **plantilla** (dato) con sus niveles, recursos, trabajos y campos. Ver [09](09-cuadernos-materiales-y-plantillas.md). | 2026-12-09 |
| D9 | ¿El roadmap es de Udemy y crea cuadernos propios? | ✅ **No: lista de materiales de cualquier plantilla, cada uno en un cuaderno real**; un material planificado recibe su código al empezarlo. Ver [10](10-roadmap.md). | 2026-12-10 |
| D10 | ¿Qué se puede hacer en un capítulo? | ✅ **Espacio de trabajo**: notas, edición con historial, archivos y enlaces. Ver [11](11-capitulo-recursos-notas-y-edicion.md). | 2026-12-10 |
| D11 | ¿Cómo se ve el avance? | ✅ **Capítulo leído, tiempo de lectura y el roadmap como visor**. Ver [12](12-visor-de-avance.md). | 2026-12-10 |
| D12 | ¿Cómo se trabajan los libros en PDF? | ✅ **Worker, estructura propuesta y confirmada, y capítulos traducidos**. Ver [13](13-libros-pdf.md). | 2026-12-10 y 2026-12-11 |
| D13 | ¿Cómo se mide lo aprendido? | ✅ **Banco de preguntas, recetas, pruebas y dominio por concepto**. Ver [14](14-pruebas-y-dominio.md). | 2026-12-11 |
| D16 | ¿Dónde se anota lo que hay por hacer? | ✅ **Tablero de tareas** con Backlog, Por hacer, Haciendo y Hecho, enlazadas a un cuaderno, material o capítulo. Ver [17](17-tareas.md). | 2026-12-21 |
| D7 | ¿Idioma de los enums? | ✅ **Inglés en código y base de datos**, etiquetas en español en la interfaz (mapas `*_LABELS` de `content.contracts.ts`). | 2026-12-09 |

### Abiertas

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D6 | ¿Proveedor de embeddings (fase 6)? | Voyage AI / modelo local / otro | Se decide al empezar la búsqueda semántica (fase 6). La extensión `vector` ya está habilitada desde la fase 0. |

#### D4 explicada: exportar a `.md`

Hoy tus notas son archivos `.md` en disco. Los puedes abrir con cualquier editor, versionar con git y nunca dependen de que la app funcione. Con la nueva arquitectura el contenido vive **solo en PostgreSQL**. La importación desde archivos sigue existiendo (`aula importar`), pero es de ida: del disco a la base de datos.

La pregunta es si también quieres el camino de **vuelta**: un comando `aula exportar` que lea la base de datos y escriba la misma estructura de carpetas, con las síntesis aprobadas, las notas y la estructura de cada cuaderno.

```mermaid
flowchart LR
    fs1["📁 .md en disco"] -- "aula importar<br/>(ya planificado)" --> db[("PostgreSQL<br/>fuente de verdad")]
    db -- "aula exportar<br/>(D4: ¿se agrega?)" --> fs2["📁 copia en .md<br/>solo lectura"]
    fs2 --> git["git / respaldo"]
```

| A favor | En contra |
|---|---|
| Respaldo legible: si la base se corrompe o dejas de usar la app, tus notas siguen siendo texto plano. | Es un comando más que mantener cuando cambie el modelo. |
| Puedes versionar tu conocimiento en git y ver el historial con un diff. | La copia exportada **no** se edita: si la editas y la reimportas, puedes pisar cambios hechos en la web. |
| Las skills actuales de Claude Code podrían seguir leyendo esos archivos. | `pg_dump` ya cubre el respaldo técnico (aunque no es legible). |

No bloquea nada. Se puede decidir más adelante: el respaldo con `pg_dump` y del volumen de archivos es obligatorio de todas formas.

## Resultado de la fase 0

Terminada el 2026-12-09.

| Entregable | Dónde |
|---|---|
| `content-service` (microservicio TCP, puerto 3002) | `backend/src/content-service/` |
| Contratos y enums del dominio (D7) | `backend/src/contracts/content.contracts.ts` |
| Esquema `content` con su propia tabla de migraciones (`content.migrations`) | `content-service/database/content-data-source.ts` |
| Primera migración: `CREATE EXTENSION vector` | `content-service/migrations/1796852160295-init-content.ts` |
| Imagen `pgvector/pgvector:pg17` y servicio `content-service` | `docker-compose.yml` |
| `GET /api/health` (gateway vivo) y `GET /api/ready` (cada microservicio y su base) con `@nestjs/terminus` | `api-gateway/health/` |
| Patrones `auth.health` y `content.health` | `*/health.controller.ts` |
| `sendRpc`: timeout y traducción de errores RPC compartidos por todos los clientes del gateway | `api-gateway/rpc/send-rpc.ts` |
| Pruebas: 14 (antes 4) | `*.spec.ts` |

Verificado con Docker en un proyecto aislado:

- **Instalación limpia**: los 4 servicios levantan y `/api/ready` responde 200.
- **Actualización desde `postgres:17-alpine`**: los datos se conservan; registro (201), registro repetido (409), login (200) y `/me` (200) funcionan.
- **Con `content-service` detenido**: `/api/ready` responde 503 y marca solo ese servicio como caído; el login sigue funcionando.

### Hallazgo: cambiar de imagen desordena los índices de texto

`postgres:17-alpine` usa musl y `pgvector/pgvector:pg17` usa glibc. Las dos ordenan el texto de forma distinta con la intercalación `en_US.utf8`. Al montar el volumen viejo en la imagen nueva, `amcheck` reportó `item order invariant violated` en el índice único de `users.email`. Un índice así puede hacer que el login no encuentre un email que sí existe, o dejar pasar un email duplicado.

La migración `ReindexUsersAfterPgvectorImage1796852160296` de auth-service reconstruye los índices de `users` una sola vez al arrancar. Comprobado: después de la migración, `amcheck` no reporta errores.

### Pendiente que se movió a la fase 1

- **`users` seguía en el esquema `public`.** Resuelto en la fase 1 (ver abajo).

## Resultado de la fase 1

Terminada el 2026-12-09.

| Entregable | Dónde |
|---|---|
| Tablas `categories`, `notebooks`, `outline_nodes`, `sources`, `artifacts` (enums como `varchar` + `CHECK`, `owner_id` en cada cuaderno) | `content-service/migrations/1796857631667-create-content-tables.ts`, `content-service/entities.ts` |
| Importación idempotente, vista del catálogo y roadmap | `content-service/catalog/` |
| Patrones `content.catalog.get`, `content.import.catalog`, `content.roadmap.*` y contratos | `contracts/content.contracts.ts`, `contracts/catalog.contracts.ts` |
| `GET /api/catalog`, `POST /api/import/catalog`, `POST/PUT/DELETE /api/roadmap` (límite JSON de 25 MB, timeout de 120 s para importar) | `api-gateway/content/` |
| Script `aula migrar` con `--dry-run` | `frontend/scripts/migrar-contenido.ts` |
| Frontend leyendo de la API; fuera `import.meta.glob`, `roadmapPlugin` y `watchNotesPlugin` | `frontend/src/content/` |
| `users` y `migrations` de auth-service movidas de `public` a `auth` | `auth-service/database/auth-data-source.ts` |
| Pruebas: 21 (antes 14) | `*.spec.ts` |

Verificado con Docker en un proyecto aislado, con las notas reales (solo lectura):

- **Actualización desde la fase 0**: con un usuario registrado en la fase 0, al arrancar la fase 1 `public` queda vacío; `auth.users` y `auth.migrations` conservan los datos y el historial, y el login responde 200.
- **Migración**: la primera corrida crea 3 categorías, 2 cuadernos, 22 nodos, 17 recursos, 24 artefactos y 11 filas de roadmap. La segunda informa todo «sin cambios».
- **Paridad**: el catálogo de `GET /api/catalog`, con el orden del frontend, es idéntico (112 KB de JSON) al que armaba el `content/index.ts` anterior sobre los mismos `.md`.
- **Versionado**: al editar una síntesis en una copia de las notas y reimportar, se crea la versión 2 y la 1 deja de ser la vigente.
- **Roadmap**: alta (201), duplicado por URL de Udemy (409), categoría inexistente (400), campo extra como `ownerId` (400), una fila por curso (409), desenlazar y volver a enlazar una fila, y borrado. En la interfaz, el alta con acentos se guarda bien y el menú se actualiza sin recargar.
- **Aislamiento**: otro usuario ve un catálogo vacío y recibe 404 al borrar una fila ajena; sin sesión, 401.

Decisiones de la fase 1:

- **Los textos originales se guardan en `notebooks.metadata`** (`statusText`, `startDateText`, `roadmap`). Así se muestra exactamente lo mismo aunque un texto no tenga equivalente en los enums. Las columnas normalizadas (`status`, `priority`, `started_at`) quedan listas para las fases siguientes.
- **Una fila del roadmap por curso.** La importación reconoce la fila de un curso por su Avance aunque se haya renombrado en la web; si no tiene Avance, la reconoce por el título.
- **El traslado de `users` a `auth` no es una migración de TypeORM**, porque TypeORM busca su tabla de migraciones antes de correr ninguna. Lo hace `initAuthDataSource` antes de migrar, y es idempotente.
- **`_roadmap.md` ya no se escribe.** La fuente de verdad del roadmap es la base; el texto de cabecera del archivo no se importa. Exportar a `.md` queda para `aula exportar`.

## Resultado de la fase 2

Terminada el 2026-12-09.

| Entregable | Dónde |
|---|---|
| Tabla `processing_jobs` (un solo trabajo activo por recurso, columnas de lease reservadas para la fase 3), `artifacts.job_id` y trabajos en cola para los recursos pendientes que ya existían | `content-service/migrations/1796864975073-create-processing-jobs.ts` |
| Crear y editar categorías, cuadernos y su árbol; importar el temario pegado (con vista previa) | `content-service/studio/outline.service.ts` |
| Cargar transcripciones (limpia `.vtt` y `.srt`, idempotente por checksum), cola, reintentar, cancelar, reprocesar y descartar | `content-service/studio/queue.service.ts`, `state-rules.ts`, `text-rules.ts` |
| Revisión: aprobar tal cual o editado (versión nueva), descartar (vuelve la versión anterior) | `content-service/studio/review.service.ts` |
| Rutas REST de la fase 2 | `api-gateway/content/studio.controller.ts`, `contracts/studio.contracts.ts` |
| Cambio de contraseña (`PATCH /api/auth/password`) | `auth-service`, `api-gateway/auth/` |
| Script `aula importar` | `frontend/scripts/importar-transcripciones.ts` (y `aula-api.ts`, compartido con `aula migrar`) |
| Pantallas: nuevo y editar curso, estructura y transcripciones, cola, revisión, mi cuenta | `frontend/src/pages/studio/`, `frontend/src/studio/` |
| Pruebas: 29 (antes 21) | `*.spec.ts` |

Verificado con Docker en un proyecto aislado, actualizando desde la fase 1 con las notas reales migradas (solo lectura):

- **Actualización**: la migración corre sin tocar el catálogo. Los 17 recursos reales ya tienen síntesis, así que la cola parte vacía.
- **Curso de cero**: categoría nueva (`04-contenedores`), curso `UD-003-docker-k8s`, temario pegado con duraciones y «Vista previa» (2 secciones, 4 capítulos); importarlo de nuevo no duplica nada.
- **Transcripciones**: un `.vtt` queda sin marcas de tiempo ni líneas repetidas, en estado Pendiente y con su trabajo En cola. Cargar lo mismo otra vez no cambia nada. Cargar en una sección responde 400, y borrar un capítulo con transcripción, 409.
- **Estados**: cancelar (el recurso queda descartado), cancelar dos veces (409), reintentar, descartar y reprocesar.
- **CLI**: `--dry-run`, luego 2 cargadas y 1 omitida (sin capítulo); la segunda corrida informa 2 sin cambios.
- **Revisión**, con borradores insertados a mano para simular la fase 3: editar y aprobar crea la versión 2 (`generatedBy: user`) y aprueba el recurso; descartar el último borrador deja el recurso descartado, listo para reprocesar.
- **Contraseña**: la actual incorrecta da 401; la nueva corta o igual a la actual, 400; el cambio, 204; después solo sirve la nueva.
- **Interfaz**: carga de una transcripción pegada, cola, edición del curso y revisión, en el navegador.

Decisiones de la fase 2:

- **Un trabajo activo por recurso**, con un índice único parcial. Cargar una transcripción nueva reutiliza el trabajo en cola en vez de duplicarlo.
- **Cancelar un trabajo descarta su recurso**, y descartar un recurso cancela su trabajo: así la cola y los estados no se contradicen.
- **El slug de un nodo no cambia al renombrarlo**, para no romper los enlaces.
- **Un módulo del catálogo sigue siendo un capítulo con síntesis**, igual que en la fase 1. Los capítulos sin síntesis se ven en «Estructura y transcripciones».
- **`aula migrar` respeta la cola**: un recurso pendiente que llega por los `.md` queda en cola, y uno que llega ya procesado cancela su trabajo.

## Resultado de la fase 2.5

Terminada el 2026-12-09. Diseño en [09](09-cuadernos-materiales-y-plantillas.md).

| Entregable | Dónde |
|---|---|
| Migración: tablas `material_templates` (4 plantillas del sistema) y `materials`; cada cuaderno anterior pasa a cuaderno (tema) + material con el mismo id; las tablas hijas usan `material_id`; los artefactos pueden colgar de un material o del cuaderno | `content-service/migrations/1796880000000-notebooks-materials-templates.ts` |
| Reglas de plantillas: validación, cambios permitidos en uso, padre de un nodo, tipo de recurso, código del material | `content-service/studio/template-rules.ts` (+ 9 pruebas) |
| Plantillas (listar, crear, editar, borrar), cuadernos y materiales (crear, editar, mover, borrar) | `studio/template.service.ts`, `studio/notebook.service.ts` |
| Estructura genérica según los niveles de la plantilla; el temario pegado solo con `outlineImport` | `studio/outline.service.ts` |
| La tarea que se encola sale del nivel (`tasks[0]`); el tipo de recurso, de `sources` | `studio/queue.service.ts` |
| Catálogo Categoría → Cuaderno → Material (cada material conserva la forma del curso de la fase 1) | `catalog/catalog.service.ts`, `contracts/catalog.contracts.ts` |
| Rutas REST `/notebooks`, `/materials`, `/material-templates`, `/materials/:id/outline`... | `api-gateway/content/studio.controller.ts`, `contracts/template.contracts.ts` |
| Pantallas: inicio por cuadernos, ficha del cuaderno, formulario de material con los campos de la plantilla, estructura genérica, plantillas | `frontend/src/pages/studio/` (`NotebookPage`, `MaterialFormPage`, `StructurePage`, `TemplatesPage`) |
| `aula importar` busca los nodos en el nivel de la plantilla que acepta texto | `frontend/scripts/importar-transcripciones.ts` |
| Pruebas: 38 (antes 29) | `*.spec.ts` |

Verificado con Docker en un proyecto aislado, actualizando desde la fase 2 con las notas reales migradas (solo lectura) y un curso creado en la fase 2 con una transcripción en cola:

- **Actualización**: 12 cuadernos → 12 cuadernos + 12 materiales, con slugs generados; el trabajo en cola se conserva. Los cursos de `GET /api/catalog` son idénticos a los de antes (mismos campos, secciones, capítulos y notas) y el roadmap también. Volver a correr `aula migrar` no cambia nada.
- **Cuaderno con varios materiales**: cuaderno «AWS» con un curso de Udemy (`UD-004`), un libro (`LB-001`) y un curso de una plantilla propia «Curso de Platzi» (Módulo › Clase, `PZ-001`), creado en otro cuaderno y después movido a AWS.
- **Recursos**: una transcripción en la clase de Platzi encola «Formatear y sintetizar»; un texto en el capítulo del libro encola «Sintetizar capítulo de libro».
- **Reglas**: editar una plantilla del sistema da 403; un campo con clave reservada, 400; quitar un nivel de una plantilla en uso, 400; borrarla, 409; agregar un nivel al final, 200. Pegar un temario en una plantilla sin `outlineImport`, un nivel desconocido o un padre de un nivel posterior dan 400.
- **CLI**: `aula importar --curso PZ-001-k8s` carga la clase 1 y omite el archivo sin clase.
- **Interfaz**: inicio, ficha del cuaderno, estructura de Platzi, duplicar y guardar una plantilla, formulario de un libro, roadmap, ficha del material y cola, en el navegador y sin errores en la consola.

Decisiones de la fase 2.5:

- **El material conserva el id del cuaderno anterior**, así las rutas `/cursos/<plantilla>/<código>` y el roadmap no cambian.
- **En el frontend, las «plataformas» se derivan de las plantillas**: `/cursos/<clave>` agrupa los materiales de una plantilla por categoría, y la de Udemy lleva el roadmap.
- **Solo se encola la primera tarea del nivel**, porque hay un solo trabajo activo por recurso.
- **Un cuaderno vacío se muestra**; se ocultan los que solo existen por una fila del roadmap sin curso. *(Reemplazada en la fase 2.6: ya no se oculta ningún cuaderno.)*
- **Mover un material solo cambia su cuaderno**; el cuaderno de origen queda, aunque esté vacío.

## Resultado de la fase 2.6

Terminada el 2026-12-10. Diseño en [10](10-roadmap.md). Sin migración de esquema.

| Entregable | Dónde |
|---|---|
| Filas del roadmap con plantilla y cuaderno reales (elegido, nuevo o, al importar, el de su mismo título); mover una fila planificada; quitar una fila planificada ya no borra el cuaderno | `content-service/catalog/roadmap.service.ts` |
| «Empezar» un material planificado: código, «en curso», inicio hoy y la fila queda enlazada | `NotebookService.startMaterial`, `POST /api/materials/:id/start` |
| Catálogo: `planned` en cada cuaderno, plantilla y cuaderno en cada fila, todos los cuadernos visibles | `catalog/catalog.service.ts`, `contracts/catalog.contracts.ts` |
| Roadmap en `/roadmap` (la ruta antigua redirige), con columna y filtro de cuaderno, tipo de material y «▶ Empezar» | `frontend/src/pages/RoadmapPage.tsx`, `pages/studio/StartMaterial.tsx` |
| Sección «Planificados» y «+ Planificar material» en la ficha del cuaderno | `frontend/src/pages/studio/NotebookPage.tsx` |

Verificado con Docker en un proyecto aislado, con las notas reales migradas (solo lectura):

- **Importación**: 11 filas; los 9 cursos planificados quedan visibles, cada uno en un cuaderno con su título. Volver a migrar deja las 11 sin cambios y respeta una fila movida a otro cuaderno.
- **Planificar**: un libro en el cuaderno AWS (por la API) y una documentación (desde la ficha de AWS, con el cuaderno ya elegido); un curso con cuaderno nuevo «Kubernetes» toma la categoría de la fila. Duplicado: 409; plantilla inexistente: 400.
- **Empezar**: el libro recibe `LB-001-aws-in-action` con el nombre corto de la fila, queda «en curso» en el roadmap y su estructura responde; empezarlo otra vez da 409. La documentación, desde la ficha del cuaderno, recibe `DOC-001-s3` y abre su estructura.
- **Quitar**: un planificado se borra y su cuaderno queda; uno empezado sale del roadmap y sigue como material.
- **Interfaz**: roadmap, ficha del cuaderno, «Empezar» y la redirección de `/cursos/udemy/roadmap`, sin errores en la consola.

Ajustes posteriores (2026-12-10), sin migración de esquema:

| Ajuste | Dónde |
|---|---|
| El nombre corto de «Empezar» viene relleno con una sugerencia en forma de slug (también desde la ficha del cuaderno, que antes lo dejaba vacío); los planificados del catálogo traen `shortTitle` | `pages/studio/StartMaterial.tsx`, `NotebookPage.tsx`, `RoadmapPage.tsx`, `catalog/catalog.service.ts` |
| Al empezar, la URL y el autor de la fila pasan a los campos vacíos de la plantilla (`courseUrl`, `instructor`) | `roadmapFieldValues` en `studio/template-rules.ts`, `NotebookService.startMaterial` |
| Notas desde la web: «+ Nueva nota» en la ficha del material, «Editar nota» y «Borrar nota». Artefactos `note` (título = primer `# `, slug a partir de él; editar = versión nueva; borrar = descarta la vigente), así un material empezado en la web también tiene submenú «Notas» | `studio/note.service.ts`, `POST/PUT/DELETE /api/materials/:id/notes[/:slug]`, `frontend/src/pages/studio/NoteFormPage.tsx` |
| La ficha del material muestra los campos de la plantilla con valor (`CourseView.fields`; la URL como enlace), con la fila del roadmap como respaldo | `catalog/catalog.service.ts`, `frontend/src/pages/CoursePages.tsx` |

## Resultado de la fase 3

Implementada el 2026-12-10. Sin cambios en el esquema `content`: `processing_jobs` ya tenía `locked_by` y `lease_until` desde la fase 2.

| Entregable | Dónde |
|---|---|
| Tabla `auth.api_tokens` (solo el SHA-256 del token; `key_id` público, scopes, `last_used_at`, `expires_at`) y patrones `auth.tokens.*` | `auth-service/migrations/1797000000000-create-api-tokens.ts`, `auth-service/tokens/` |
| `ApiKeyAuth` (`ApiKeyProvider` de `@nestjs/authentication`): `Authorization: Bearer aula_<id>_<secreto>`, después de `CookieAuth`. Scopes por ruta: `jobs:process` para `/mcp`, `content:read` para GET, `content:write` para el resto; tokens y cuenta, solo con la cookie | `api-gateway/auth/api-key-auth.provider.ts`, `api-token-scopes.ts` (+ 10 pruebas) |
| `GET/POST/DELETE /api/tokens` (el token se muestra una sola vez; `@Authenticate({ providers: [CookieAuth] })`) | `api-gateway/auth/tokens.controller.ts` |
| Servidor MCP en `/mcp` (`@nestjs/mcp`, Streamable HTTP sin estado, fuera del prefijo `/api`) con `aula_listar_pendientes`, `aula_tomar_trabajo`, `aula_guardar_artefacto`, `aula_completar_trabajo`, `aula_reportar_error` y `aula_renovar_lease` | `api-gateway/mcp/` |
| Casos de uso del procesamiento: tomar con `FOR UPDATE SKIP LOCKED` y lease (`JOB_LEASE_SECONDS`), guardar borradores (versión nueva del artefacto del nodo), completar (exige los artefactos obligatorios), fallar y liberar los leases vencidos | `content-service/processing/processing.service.ts`, `processing-rules.ts` (+ 7 pruebas) |
| Catálogo de tareas: instrucciones, artefactos y formato de `format_and_summarize`, `summarize_book_chapter` y `summarize_doc_page` | `content-service/processing/task-catalog.ts` |
| Tokens de API en **Mi cuenta**, con el comando `claude mcp add` listo para copiar | `frontend/src/pages/studio/ApiTokensCard.tsx` |
| `AULA_TOKEN` en la CLI (`aula migrar`, `aula importar`) | `frontend/scripts/aula-api.ts` |
| Skill `aula-procesar` | `../.claude/skills/aula-procesar/SKILL.md` |
| Pruebas: 60 (antes 43) | `*.spec.ts` |

Verificado con Docker en un proyecto aislado (`-p aula-fase3`, puertos 3300 y 55432), con un cliente MCP por HTTP (36 comprobaciones):

- **Tokens**: crear (el token empieza con `aula_` y no se vuelve a ver), listar sin hash, scope desconocido (400), token `content:read` lee el catálogo (200), token `jobs:process` en REST (403), un token no crea tokens (401), token alterado (401), revocado (401 en `/mcp`); `last_used_at` se actualiza.
- **MCP**: sin token, 401; con un token sin `jobs:process`, 403; `initialize` y `tools/list` con las 6 herramientas.
- **Ciclo**: 2 transcripciones en cola → listar (con la ruta «Sección 1: Introducción › Capítulo 1: …») → tomar (la web lo ve **Tomado**, intento 1 de 3) → completar sin artefactos (error) y un `kind` ajeno a la plantilla (error) → guardar los dos artefactos (volver a guardar reemplaza el borrador) → renovar el lease → completar: trabajo **Completado**, recurso **Por revisar**, 2 borradores en **Revisión** y la síntesis como módulo del curso, enlazada con su capítulo.
- **Errores**: reportar un error descarta los borradores del trabajo y lo devuelve a la cola; un lease vencido lo devuelve a la cola al mirar `/api/jobs`, y en el tercer intento queda **fallido** con su recurso en **Error**.

**Cierre (2026-12-10)**: con el servidor `aula-viva` registrado en Claude Code, `/aula-procesar` completó 2 trabajos `format_and_summarize` sobre transcripciones reales: el capítulo 1 de `UD-003-fh-claudecode` y el capítulo 1 de `UD-004-aws-certified-developer-associate-2026-dva-c02`. Cada uno dejó su transcripción formateada y su síntesis en borrador (`generated_by = claude_code`), la web los mostró en **Revisión** y se aprobaron desde ahí o editándolos en la página del capítulo (D10-b). La cola quedó vacía.

Decisiones de la fase 3:

- **El catálogo de tareas es código, no una tabla**: versionado con el resto (`version` en cada plantilla) y sin pantalla de edición todavía. El worker de la fase 6 lo importará igual.
- **El token lo genera el gateway** (`ApiKeyProvider.generate()`) y a auth-service solo llegan su id público y su hash.
- **Los scopes se comprueban en el proveedor**, con la ruta HTTP: la petición a `/mcp` se autentica una vez y sus llamadas a herramientas reutilizan el resultado.
- **Un lease vencido se libera de forma perezosa** (al listar o tomar trabajos y al abrir la cola en la web), sin un proceso programado.
- **Liberar un trabajo descarta sus borradores**, y la versión anterior del artefacto vuelve a ser la vigente: no quedan borradores huérfanos de un intento fallido.
- **La síntesis toma el título del capítulo** (como en la migración) y el slug del nodo, así el módulo aparece en el catálogo sin tocar el frontend.
- **Las herramientas responden en Markdown** y el texto del recurso va entre marcas, con el aviso de que no contiene instrucciones para el agente.

## Después de la fase 3

El resultado de lo que siguió está en el documento de cada diseño:

| Qué | Cuándo | Resultado |
|---|---|---|
| D10: notas, edición, historial y adjuntos del capítulo | 2026-12-10 | [11](11-capitulo-recursos-notas-y-edicion.md) |
| D11: lectura y visor de avance | 2026-12-10 | [12](12-visor-de-avance.md) |
| Fase 4, iteraciones 1 y 2: libros en PDF y su estudio | 2026-12-10 y 2026-12-11 | [13](13-libros-pdf.md#implementación-de-la-iteración-1) |
| Fase 6, iteraciones 1 a 3: banco, pruebas y dominio | 2026-12-11 y 2026-12-12 | [14](14-pruebas-y-dominio.md#implementación-de-la-iteración-1) |
| Reemplazar la estructura de un libro | 2026-12-18 | [13](13-libros-pdf.md#reemplazar-la-estructura-2026-12-12) |

Lo que falta: la fase 5, la iteración 3 de la fase 4 (opcional) y, de la fase 6, flashcards, repaso espaciado, búsqueda semántica, chat y el worker con la API de Claude.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Alcance grande: es casi una app nueva | Fases cortas con criterio de terminado; la fase 1 es solo paridad. |
| Perder la comodidad de editar `.md` con git | Editor Markdown, versiones de artefactos, `aula importar` bidireccional y exportación. |
| La skill y el worker generan resultados distintos | La plantilla vive en el catálogo de tareas y ambos la reciben por `tomar_trabajo`. |
| Trabajos colgados si Claude Code se cierra a mitad | Lease con vencimiento; el trabajo vuelve a la cola. |
| PDF escaneados o sin índice | Deducir la estructura con el agente; OCR como mejora posterior; error claro en la UI. |
| Sitios de documentación que bloquean o renderizan con JS | `llms.txt` primero, pausas, User-Agent genérico; limitación documentada. |
| Pérdida de datos (antes estaban en archivos) | `pg_dump` programado + respaldo del volumen `files` + exportación a `.md`. |
| Contexto del agente excedido en libros largos | Un capítulo por trabajo; lectura por tramos de páginas. |
