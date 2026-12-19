# El capítulo como espacio de trabajo: archivos, notas y edición (propuesta)

Propuesta del 2026-12-10. **Estado: iteraciones 1, 2 y 3 implementadas (2026-12-10).** D10-a, D10-b, D10-c y D10-d ya están decididas (✅); las marcadas con ❓ siguen abiertas.

## El requerimiento

En cada capítulo procesado de un material (por ejemplo, un curso de Udemy) quiero:

1. **Adjuntar archivos**: el PDF de las diapositivas, el `.zip` con el código de la clase, una imagen.
2. **Escribir mis notas** del capítulo, aparte de la síntesis que generó el agente.
3. **Editar el capítulo**: corregir la síntesis y la transcripción formateada, y cambiar el título.

## Cómo está hoy

| Pieza | Situación actual | Archivo |
|---|---|---|
| Página del capítulo | `ModulePage` muestra solo el Markdown de la síntesis vigente. `Module` (`slug`, `number`, `title`, `markdown`) no trae el id del nodo, así que la página no puede pedir ni guardar nada del capítulo. | `frontend/src/pages/CoursePages.tsx`, `frontend/src/content/index.ts` |
| Síntesis | Artefacto `summary` del nodo. El catálogo entrega el vigente (`is_current`), sea borrador o aprobado. | `content-service/catalog/catalog.service.ts` |
| Editar una síntesis | Solo desde **Revisión**, y solo si es borrador: `ReviewService.approve(id, contentMd)` crea una versión nueva aprobada. Una síntesis ya aprobada no se puede editar desde la web. | `content-service/studio/review.service.ts` |
| Notas | Artefactos `note` **del material** (sin nodo), identificados por slug. Editar crea una versión nueva y borrar descarta la vigente. En la interfaz se llamaban «Recursos»; desde D10-e se llaman «Notas». | `content-service/studio/note.service.ts` |
| Archivos | No existen. ADR-06 decidió guardarlos en un volumen Docker detrás de una interfaz `FileStorage`, con la tabla `files` (solo la referencia). No hay tabla, volumen ni código. | `doc/as-to-be/02-contexto-y-contenedores.md` |
| Título del capítulo | Se edita en **Estructura y transcripciones** (`PATCH` del nodo). | `StructurePage.tsx` |

Restricciones que importan:

- El índice `UQ_artifacts_current_node (node_id, kind) WHERE is_current` permite **un** artefacto vigente de cada tipo por nodo: una síntesis, una transcripción formateada y, si se usa `note`, **una** nota por capítulo.
- El gateway habla con los microservicios por **TCP con mensajes JSON** (`sendRpc`, timeout de 5 s). Un PDF de 30 MB no debe viajar por ahí.
- El gateway acepta JSON de hasta 25 MB (`GATEWAY_JSON_LIMIT`), pero todavía no recibe `multipart/form-data`.

## Propuesta

### Vista general

```mermaid
flowchart LR
    ui["Página del capítulo<br/>(ModulePage)"] -- "GET /api/nodes/:id" --> gw
    ui -- "PUT síntesis / transcripción / nota" --> gw
    ui -- "POST multipart (archivo)" --> gw
    ui -- "GET …/download" --> gw
    gw["api-gateway"] -- "bytes" --> vol[("volumen files<br/>@nestjs/storage")]
    gw -- "TCP: metadatos" --> cs["content-service"]
    cs --> db[("content.files<br/>content.attachments<br/>content.artifacts")]
```

Los bytes **no** pasan por TCP. El gateway guarda el archivo en el volumen (`@nestjs/storage`, D10-c) y le envía a content-service solo los metadatos (nombre, tipo, tamaño, `storage_key`). La descarga hace el camino inverso: content-service confirma que el archivo es del usuario y devuelve su `storage_key`, y el gateway lo lee del volumen y lo envía como *stream*.

### Modelo de datos

```mermaid
erDiagram
    materials ||--o{ attachments : "tiene"
    outline_nodes |o--o{ attachments : "adjunto de"
    files |o--o{ attachments : "archivo de"

    files {
        uuid id PK
        uuid owner_id
        varchar storage_key UK "owner_id/file_id"
        varchar filename "nombre original"
        varchar mime_type
        bigint size_bytes
        char sha256 "null por ahora (D10-c)"
        timestamptz created_at
    }
    attachments {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        uuid node_id FK "null: adjunto del material"
        uuid file_id FK "null si es un enlace"
        varchar kind "file, link"
        varchar title "por omisión, el nombre del archivo"
        varchar url "solo kind = link"
        text description
        int position
        timestamptz created_at
        timestamptz updated_at
    }
```

- **`files`** es la tabla que ya planificaba ADR-06, con dos cambios. La clave es `{owner_id}/{file_id}`, sin el cuaderno ni el material: el archivo se escribe mientras llega la subida, antes de saber a qué material pertenece el capítulo, y así mover un material no obliga a mover archivos. Y `sha256` queda nulo por ahora (ver D10-c).
- **`attachments`** es nueva. Separa *el archivo* (bytes, hash) de *su uso* (en qué capítulo, con qué título y en qué orden). Así, el mismo archivo puede adjuntarse en dos capítulos sin duplicarse, y renombrar el adjunto no toca el archivo.
- **¿Por qué no `sources`?** Un `source` es texto **para procesar**: tiene estado (`pending` → `processed`) y genera trabajos en la cola. Un `.zip` de código no se procesa. Mezclarlos ensuciaría la cola y las máquinas de estado. Si un día quieres que el agente lea un PDF adjunto, el adjunto podrá crear un `source` de tipo `pdf` con el mismo `file_id` (la columna `sources.file_id` ya estaba prevista).
- `CHECK`: `kind = 'file'` exige `file_id`; `kind = 'link'` exige `url`.
- Índice `attachments (material_id, node_id, position)` para listar los de un capítulo en orden.
- Borrar un adjunto borra la fila. El archivo se borra del volumen cuando ningún adjunto lo usa (se comprueba en la misma transacción).

### Notas del capítulo

✅ **D10-a (decidida el 2026-12-10): varias notas por capítulo, cada una con título propio.**

Cada nota es un artefacto `note` con `node_id` = el capítulo, un `slug` propio, `generated_by = 'user'` y `review_status = 'approved'`. Funciona igual que las notas del material (`NoteService`), pero cuelga del capítulo:

- El título es el primer `# ` del Markdown, y el slug sale del título (único dentro del capítulo, con `freeSlugAmong`). El slug no cambia aunque después cambie el título, así no se rompen los enlaces.
- Editar crea una versión nueva; borrar descarta la vigente (queda en el historial).
- Orden: por fecha de creación. ❓ Si hace falta ordenarlas a mano, se agrega `position` más adelante.

**Migración del índice.** Hoy `UQ_artifacts_current_node (node_id, kind) WHERE is_current` permite una sola nota vigente por nodo. Se reemplaza por dos índices:

```sql
-- Síntesis, transcripción formateada…: una vigente por nodo y tipo (igual que hoy, sin las notas).
CREATE UNIQUE INDEX "UQ_artifacts_current_node" ON content.artifacts (node_id, kind)
  WHERE is_current AND node_id IS NOT NULL AND kind <> 'note';
-- Notas del capítulo: una vigente por slug.
CREATE UNIQUE INDEX "UQ_artifacts_current_node_note" ON content.artifacts (node_id, slug)
  WHERE is_current AND node_id IS NOT NULL AND kind = 'note';
-- Y una nota de capítulo siempre tiene slug.
ALTER TABLE content.artifacts ADD CONSTRAINT "CHK_artifacts_node_note_slug"
  CHECK (kind <> 'note' OR node_id IS NULL OR slug IS NOT NULL);
```

Es reversible mientras no haya dos notas vigentes en un mismo nodo.

**Regla para el procesamiento.** `ProcessingService.saveArtifact` versiona por `(material_id, kind, node_id)`: al guardar, marca como no vigentes **todos** los artefactos del nodo con ese `kind`. Si una tarea generara `note`, ocultaría todas las notas del capítulo. Hoy ninguna tarea lo hace (`format_and_summarize` solo produce `formatted_transcript` y `summary`), pero se blinda: `note` queda prohibido como salida de cualquier tarea (`assertOutputKind`), con una prueba. Las notas las escribe solo una persona.

### Editar el capítulo

| Qué | Cómo | Backend |
|---|---|---|
| Síntesis (`summary`) | Botón **Editar** en la página del capítulo, con un editor Markdown y vista previa. Guardar crea una versión nueva (`version + 1`, `generated_by = 'user'`, `approved`) y deja la anterior en el historial. | Nuevo `PUT /api/nodes/:id/artifacts/:kind` (`summary` o `formatted_transcript`). Reutiliza la lógica de versión de `ReviewService.approve`, que se extrae a una función común. |
| Transcripción formateada | Igual, desde una pestaña o bloque plegable «Transcripción». | El mismo endpoint. |
| Transcripción cruda | **Solo lectura** (regla del proyecto: nunca se pisa). Para cambiarla está «Reemplazar» en Estructura, que la vuelve a encolar. | Sin cambios. |
| Título | Edición en el lugar, como en Estructura. | `PATCH` del nodo (ya existe). |
| Historial | Lista de versiones con fecha y autor (`claude_code`, `user`, `migration`), con opción de **restaurar** una (crea una versión nueva con su contenido). | `GET /api/nodes/:id/artifacts/:kind/versions` y `POST …/versions/:version/restore` (iteración 3). Con un borrador pendiente, restaurar responde 409: primero se revisa. |

Regla: si la síntesis vigente es un **borrador** de un trabajo, editarla desde el capítulo equivale a aprobarla con edición, que es lo mismo que haría Revisión. Así no hay dos caminos con reglas distintas.

✅ **D10-b (decidida el 2026-12-10). ¿Reprocesar pisa las ediciones?** Reprocesar genera una síntesis nueva en borrador que, al aprobarse, pasa a ser la vigente. Si la versión que reemplaza la editó una persona (`generated_by = 'user'`), Revisión lo advierte («reemplaza la vN, que editaste a mano»): cada borrador trae `replaces` con la versión y su autor. La versión editada sigue en el historial y se puede restaurar.

La importación de los `.md` (`aula migrar`) sigue la misma idea, pero sin pedir confirmación: si el `.md` cambió y la versión vigente se editó o se procesó en la app (`generated_by` distinto de `migration`), **se conserva la de la app** y el informe lo avisa. Antes, volver a migrar reemplazaba la síntesis editada (regla `importArtifactAction` en `catalog-rules.ts`).

### API

| Método y ruta | Qué hace |
|---|---|
| `GET /api/nodes/:id` | Detalle del capítulo: título, ruta, síntesis y transcripción vigentes (con versión y estado), nota, adjuntos y si tiene recurso crudo. La página lo pide al abrirse, así el catálogo global no crece con cada adjunto. |
| `PUT /api/nodes/:id/artifacts/:kind` | Guarda una versión nueva de `summary` o `formatted_transcript`. |
| `POST /api/nodes/:id/notes` | Crea una nota del capítulo (`{ contentMd }`; el título es el primer `# `). Devuelve su slug. |
| `PUT /api/nodes/:id/notes/:slug` | Versión nueva de la nota (no cambia el slug). |
| `DELETE /api/nodes/:id/notes/:slug` | Descarta la vigente (queda en el historial). |
| `GET /api/nodes/:id/artifacts/:kind/versions` | Historial, de la versión más nueva a la más antigua. |
| `POST /api/nodes/:id/artifacts/:kind/versions/:version/restore` | Restaura: el contenido de esa versión pasa a ser una versión nueva, aprobada. |
| `GET`, `POST /api/materials/:id/attachments` y `POST /api/materials/:id/links` | Archivos y enlaces del material entero (iteración 3). |
| `PUT /api/nodes/:id/attachments/order` y `PUT /api/materials/:id/attachments/order` | Orden nuevo: `{ ids }`, la lista completa; 409 si no coincide con los adjuntos actuales. |
| `POST /api/nodes/:id/attachments` | `multipart/form-data` con `file` (y `title` opcional). 413 si supera el límite, sin guardar nada. |
| `POST /api/nodes/:id/links` | JSON `{ url, title? }`; solo `http://` y `https://`. |
| `PATCH /api/attachments/:id` | Título, descripción, posición. |
| `DELETE /api/attachments/:id` | Quita el adjunto (y el archivo, si nadie más lo usa). |
| `GET /api/attachments/:id/download` | Descarga con `Content-Disposition: attachment` y el nombre original. Los PDF y las imágenes pueden abrirse en línea (`?inline=1`). Admite `Range` (206) e `If-None-Match` (304). |

Mensajes TCP nuevos en `content.contracts.ts`: `content.nodes.detail`, `content.nodes.saveArtifact`, `content.nodes.notes.create|update|delete`, `content.attachments.create|update|delete|resolve`. Las notas del capítulo reutilizan `NoteService` con el alcance como parámetro (material o nodo), no un servicio aparte. Todos llevan `ownerId`, que el gateway toma de la sesión.

Scopes de los tokens de API: las rutas GET usan `content:read` y el resto `content:write`, como ya resuelve `api-token-scopes.ts`, sin cambios.

### Almacenamiento de archivos

- ✅ **D10-c (decidida el 2026-12-10): `@nestjs/storage`**, el paquete oficial de Nest para archivos, en lugar de un `FileStorage` propio. Cumple lo que buscaba ADR-06 (cambiar de volumen a S3 sin tocar los casos de uso) y ya resuelve lo delicado:
  - `uploadToDisk`, un motor de multer que escribe en streaming y no guarda nada si se supera `limits.fileSize` (413);
  - detección del tipo por los primeros bytes (sin confiar en el navegador); lo que no reconoce queda como `application/octet-stream`;
  - `serveFile`: adjunto por omisión, `nosniff`, HTML y SVG siempre como adjunto, `Range` (206) y `ETag`/304;
  - validación de claves (`..`, `\`, caracteres de control) y `InMemoryDisk` para las pruebas;
  - `S3Disk` sin el SDK de AWS, para cuando haga falta.

  Ajustes que trae la decisión:
  1. `files.sha256` queda **nulo** por ahora: `uploadToDisk` no lo calcula y no se necesita para nada imprescindible. Si un día hace falta (duplicados), se calcula en el mismo stream con un motor propio.
  2. Los errores de `@nestjs/storage` (`StorageError`) no son excepciones HTTP: el gateway los traduce (archivo no encontrado → 404).
  3. La interfaz sube con `XMLHttpRequest` para mostrar el progreso (`fetch` no informa el avance de una subida).
  4. Las URL firmadas (`signedUpload`, `signedUrl`) quedan para cuando se use S3.
- **Volumen:** `files` en `docker-compose.yml`, montado **solo en el api-gateway** (`/data/files`). Fuera de Docker: `FILES_DIR` en `.env` (por omisión, `./data/files`, que se agrega al `.gitignore`).
- **Subida:** `multipart/form-data` con `FileInterceptor` de `@nestjs/platform-express` (multer) y el motor `uploadToDisk`, que escribe en el volumen sin guardar el archivo en memoria. Si content-service rechaza el adjunto (por ejemplo, el capítulo no es del usuario), el gateway borra el archivo recién escrito.
- ✅ **D10-d (decidida el 2026-12-10): se acepta cualquier tipo de archivo, hasta 500 MB** (`FILES_MAX_BYTES`, configurable; eran 100 MB y se subió el mismo día). La interfaz pide el límite al servidor (`GET /api/attachments/limits`) y avisa antes de subir. El límite se aplica en multer (`limits.fileSize`), así que un archivo más grande se corta mientras se sube y responde 413. El límite del proxy de Vite y el de un futuro reverse proxy tienen que ser iguales o mayores.
- **Seguridad, más estricta por aceptar cualquier tipo:**
  - En disco, el archivo se llama `{2 primeros caracteres}/{file_id}`, sin extensión. El nombre original solo se guarda como dato (`files.filename`), limpio de rutas (`../`) y caracteres de control.
  - El `mime_type` que manda el navegador no se usa para decidir nada: se guarda como dato.
  - **Descarga siempre como adjunto** (`Content-Disposition: attachment; filename*=UTF-8''…`). El `Content-Type` es el que se detectó por los primeros bytes; lo que no se reconoce (HTML, SVG, ZIP...) queda como `application/octet-stream`. Así, un `.html` o un `.svg` subido no se ejecuta en el origen de la app.
  - Solo los PDF y las imágenes rasterizadas (`png`, `jpg`, `webp`, `gif`), reconocidos por sus primeros bytes y no por la extensión, pueden abrirse en línea (`?inline=1`), con su tipo real. `serveFile` manda igual como adjunto cualquier otro tipo. No se agrega `Content-Security-Policy: sandbox`: estos tipos no ejecutan código en el origen, y el sandbox puede impedir que el visor de PDF del navegador abra el archivo.
  - Siempre `X-Content-Type-Options: nosniff`. La descarga verifica el dueño. Un `.zip` nunca se descomprime en el servidor.
  - No hay antivirus: los archivos son tuyos y solo los descargas tú. Si un día se comparten cuadernos, se revisa.
- **Respaldos:** `pg_dump` (lo que hay en `respaldos/`) **no** incluye el volumen. El procedimiento de respaldo tiene que copiar también el volumen `files` (se documenta en `07-infraestructura.md`).

### Interfaz: la página del capítulo

```
Inicio / Claude Code / Curso … / Sección 2 / Capítulo 2
┌──────────────────────────────────────────────────────────────┐
│ Capítulo 2: Introducción a Claude Code        [✎ Editar] [⋯] │
│ Síntesis · v2 · editada por ti · Aprobada                    │
│ ──────────────────────────────────────────────────────────── │
│ (síntesis en Markdown, como hoy)                             │
│                                                              │
│ ▶ Transcripción formateada                       [✎ Editar] │
└──────────────────────────────────────────────────────────────┘
┌─ Notas (2) ─────────────────────────────────[+ Nueva nota]───┐
│ ▼ Dudas sobre los tokens                 [✎ Editar] [🗑]    │
│   (Markdown de la nota)                                      │
│ ▶ Comandos que quiero probar             [✎ Editar] [🗑]    │
│ (vacío: «Todavía no hay notas de este capítulo»)             │
└──────────────────────────────────────────────────────────────┘
┌─ Archivos y enlaces ─────────────────[+ Subir] [+ Enlace]────┐
│ 📄 Diapositivas.pdf       2,3 MB   [Abrir] [Descargar] [🗑] │
│ 🗜 codigo-clase-02.zip   14,1 MB         [Descargar] [🗑]    │
│ 🔗 Documentación de hooks                  [Abrir ↗] [🗑]    │
│ (también se puede arrastrar archivos aquí)                   │
└──────────────────────────────────────────────────────────────┘
← Anterior                                         Siguiente →
```

- `Module` del catálogo gana `nodeId`. El resto (notas, adjuntos, versiones) llega con `GET /api/nodes/:id` al abrir la página.
- **Pestañas (2026-12-19).** La página apilaba todos los bloques y obligaba a bajar mucho. Ahora la barra de lectura queda siempre arriba y el resto va en pestañas: Texto (en un curso, «Síntesis»), Preguntas guía, PDF, Transcripción, Notas, y Archivos y enlaces. Solo aparecen las que tienen contenido, más Notas y Archivos. La elegida va en la URL (`?vista=preguntas|pdf|transcripcion|notas|archivos`; sin `vista`, el texto). Los paneles ocultos siguen montados, así una edición a medias o la página del PDF no se pierden al cambiar de pestaña. Se prefirieron a un acordeón porque los bloques son largos y se usan de a uno.
- Las notas se ven en su pestaña como acordeón (como las secciones): la más reciente abierta. «+ Nueva nota» y «✎ Editar» abren el editor en el lugar, sin cambiar de página. El editor parte con `# ` para que el título sea lo primero que escribes.
- El editor es un `textarea` con vista previa usando el mismo componente `Markdown`, igual que `NoteFormPage`, para no sumar dependencias.
- En **Estructura y transcripciones**, cada capítulo muestra un contador (📎 2) cuando tiene adjuntos.
- ✅ **D10-e (decidida el 2026-12-10): un mismo vocabulario en el material y en el capítulo.** «Recursos» tenía dos significados (el texto que se procesa, en la cola y en las plantillas, y las notas del material en la ficha del curso) y compartía el ícono 📎 con los adjuntos. Ahora:

  | En la interfaz | Ícono | Qué es | En el código y los datos |
  |---|---|---|---|
  | **Notas** | 📝 | Markdown escrito por la persona, del material o del capítulo. | `note` (sin cambios) |
  | **Archivos y enlaces** | 📎 | Adjuntos del material o del capítulo. | `attachments`, `files` |
  | **Recurso** | — | Solo el texto de entrada que se procesa (transcripción, Markdown o texto). | `sources` |

  Cambió solo el texto de la interfaz: las rutas (`/notas/...`), la API y los datos siguen igual.

### MCP (más adelante)

Una herramienta de lectura, `aula_leer_capitulo`, podría darle al agente tus notas del capítulo junto con la síntesis, para que las guías de estudio y las flashcards incluyan tus apuntes. No es parte de esta entrega.

## Plan por iteraciones

| Iteración | Alcance | Migración |
|---|---|---|
| **1. Notas y edición** ✅ | `nodeId` en el catálogo, `GET /api/nodes/:id`, `PUT …/artifacts/:kind`, notas del capítulo (`…/notes`), `note` prohibido como salida de tareas, la página con «Editar» y «Mis notas». | Sí: índices de `artifacts` (D10-a). |
| **2. Adjuntos** ✅ | Tablas `files` y `attachments`, volumen `files`, `@nestjs/storage` (D10-c), subida con progreso (y arrastrar y soltar) y descarga, enlaces, bloque «Archivos y enlaces». Al borrar un capítulo, material o cuaderno, el gateway borra del disco los archivos que quedaron sin adjunto. | Sí: `FilesAndAttachments1797200000000`. |
| **3. Historial y pulido** ✅ | Historial con vista previa y «Restaurar»; aviso en Revisión y en `aula migrar` sobre las ediciones a mano (D10-b); contador 📎 en Estructura; ordenar adjuntos (▲▼); archivos y enlaces del material en la ficha del curso; `scripts/respaldar.sh` (base y volumen juntos). | No. |

Cada iteración se puede entregar y usar por separado. La 1 no depende del almacenamiento.

## Pruebas

- Reglas puras con Vitest: slug libre de una nota dentro del capítulo, `note` rechazado como salida de una tarea, nombre de archivo saneado, qué tipos se pueden abrir en línea (por sus primeros bytes), `storage_key`, qué hace guardar un artefacto según su estado (borrador → aprobado con edición; aprobado → versión nueva) y cuándo se puede borrar un archivo.
- Servicios con mocks (`vi.fn()`): dueño del nodo y del adjunto (404 si es de otro usuario), versión nueva solo si cambió el `checksum`.
- Frontend: `npm run build` y `npm run lint`, más una prueba manual de la página del capítulo.

## Decisiones

| Id | Pregunta | Estado |
|---|---|---|
| D10-a | ¿Una nota o varias por capítulo? | ✅ Varias, cada una con título propio (2026-12-10). |
| D10-d | ¿Lista de tipos permitidos o cualquier tipo hasta 100 MB? | ✅ Cualquier tipo, hasta 500 MB (eran 100 MB); descarga siempre como adjunto (2026-12-10). |
| D10-b | ¿Advertir al aprobar un reproceso sobre una síntesis editada a mano? | ✅ Sí, en Revisión; y `aula migrar` conserva lo editado o procesado en la app (2026-12-10). |
| D10-c | ¿`@nestjs/storage` o `FileStorage` propio? | ✅ `@nestjs/storage`, con `sha256` nulo por ahora (2026-12-10). |
| D10-e | ¿Unificar «Recursos» (notas del material) con «Mis notas» y «Archivos»? | ✅ «Notas» 📝 y «Archivos y enlaces» 📎 en los dos niveles; «recurso» solo para el texto que se procesa (2026-12-10). |
