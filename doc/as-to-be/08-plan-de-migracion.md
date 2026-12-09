# Plan de migración por fases

Cada fase termina con la app usable. No se avanza a la siguiente sin cumplir su criterio de terminado.

```mermaid
flowchart LR
    f0["<b>Fase 0</b><br/>Decisiones<br/>y esqueleto"] --> f1["<b>Fase 1</b><br/>Contenido a la BD<br/>(paridad)"]
    f1 --> f2["<b>Fase 2</b><br/>Estructura web +<br/>transcripciones Udemy<br/>+ estados"]
    f2 --> f3["<b>Fase 3</b><br/>MCP + skill<br/>aula-procesar"]
    f3 --> f4["<b>Fase 4</b><br/>Libros PDF"]
    f3 --> f5["<b>Fase 5</b><br/>Documentación<br/>por URL"]
    f4 --> f6["<b>Fase 6</b><br/>Estudio: flashcards,<br/>pruebas, RAG, agente"]
    f5 --> f6
```

| Fase | Entregables | Criterio de terminado |
|---|---|---|
| **0. Decisiones y esqueleto** ✅ | Resolver las decisiones abiertas (abajo). `content-service` vacío con su módulo, contratos y la primera migración. Imagen de Postgres con pgvector. | `docker compose up` levanta los 4 servicios; las pruebas pasan. **Cumplido el 2026-12-09** (ver [resultado de la fase 0](#resultado-de-la-fase-0)). |
| **1. Contenido a la base de datos** | Tablas `categories`, `notebooks`, `outline_nodes`, `sources`, `artifacts`. Comando `aula migrar` que reutiliza `parse.ts`. API de lectura. Frontend leyendo de la API (fuera `import.meta.glob`). Roadmap como cuadernos `planned` (Planificado). Mover `users` del esquema `public` al esquema `auth`. Redirección de las rutas viejas. | La app muestra **exactamente** lo mismo que hoy, pero desde la base de datos. Ejecutar la migración dos veces no duplica nada. |
| **2. Estructura web + Udemy + estados** | Crear y editar cuadernos y su árbol. Importar el temario pegado. Pantalla de carga de transcripciones (pegar o subir `.txt`, `.md`, `.vtt`, `.srt`). `processing_jobs` y estados. Comando `aula importar`. Pantalla de cola. Revisión y aprobación de artefactos. | Puedes armar un curso nuevo de cero en la web, subir sus transcripciones y verlas en estado Pendiente (`pending`). También desde la CLI. |
| **3. MCP + skill** | Tokens de API. Endpoint `/mcp` con las herramientas `aula_*`. Skill `aula-procesar` (las reglas de `curso-transcripciones`, leyendo y escribiendo por MCP). Plantillas en el catálogo de tareas. | `/aula-procesar` en Claude Code deja los capítulos en Procesado (`processed`) con sus dos artefactos en borrador, y la web los muestra. |
| **4. Libros PDF** | Almacén de archivos. Worker con `extract_pdf_outline`. Plantillas de libro. Lector con visor PDF, notas y plan de lectura. | Subes un PDF con índice, se arma la estructura, procesas un capítulo y lo estudias con preguntas guía. |
| **5. Documentación por URL** | Worker con `discover_docs` y `capture_doc_page`. Explorador de páginas. Plantilla de documentación. Detección de cambios. | Desde `https://docs.nestjs.com` armas una ruta, eliges 5 páginas y quedan sintetizadas con su laboratorio. |
| **6. Estudio y agente** | Flashcards con FSRS y repasos. Pruebas e intentos. `chunks` + embeddings + búsqueda. Chat con citas. Worker con la API de Claude para procesar sin Claude Code. | Repaso diario funcionando; el chat responde citando capítulo o página. |

Las fases 4 y 5 son independientes: hazlas en el orden que más te sirva.

## Migración del contenido actual (fase 1)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant CLI as aula migrar
    participant P as content-format (parse.ts)
    participant GW as api-gateway
    participant CS as content-service

    U->>CLI: aula migrar ../ --dry-run
    CLI->>P: recorrer NN-*/_index.md, UD-*/secciones, modulos, notas, _roadmap.md
    P-->>CLI: catálogo en memoria (lo mismo que arma hoy content/index.ts)
    CLI-->>U: reporte: N categorías, M cursos, K capítulos, avisos del validador
    U->>CLI: aula migrar ../
    loop por categoría y curso
        CLI->>GW: upsert categoría y cuaderno (code = UD-*)
        CLI->>GW: upsert estructura (secciones y capítulos)
        CLI->>GW: ingest modulos/NN.md como transcripcion (origin_path)
        CLI->>GW: ingest NN_sintesis.md como artefacto sintesis aprobado (recurso procesado)
        CLI->>GW: notas/*.md como artefactos nota
    end
    CLI->>GW: filas de _roadmap.md como cuadernos planificado
    CLI-->>U: creados / actualizados / sin cambios
```

Reglas de la migración:

| Caso en disco | Resultado en la base de datos |
|---|---|
| Capítulo con transcripción **y** síntesis | Recurso `procesado`; artefactos `formatted_transcript` y `sintesis` en `aprobado` |
| Capítulo con transcripción **sin** síntesis | Recurso `pendiente` + trabajo en cola (así la skill nueva lo procesa) |
| Capítulo listado en la sección pero sin archivo | Nodo creado, sin recursos (aparece "Sin transcripción") |
| Archivo de sección consolidado | No se migra como texto: se valida que su contenido coincida con las síntesis de los capítulos y se descarta (es una vista) |
| Curso sin fila en `_index.md` | Cuaderno con su ID como título (como hoy) |

Hasta terminar la fase 3, **conserva el flujo actual en paralelo**. Puedes seguir usando `curso-transcripciones` sobre archivos y reimportar con `aula importar`, que es idempotente. Cuando la skill nueva funcione, la vieja se retira.

## Decisiones

### Tomadas

| # | Decisión | Resultado | Fecha |
|---|---|---|---|
| D1 | ¿Quién procesa con LLM al principio? | ✅ **Claude Code por MCP** en las fases 3 a 5. El worker con la API de Claude llega en la fase 6. | 2026-12-09 |
| D2 | ¿Microservicio nuevo o módulo dentro de uno existente? | ✅ **`content-service` como microservicio TCP**. El backend se mantiene en microservicios (ADR-01). | 2026-12-09 |
| D3 | ¿Dónde guardar los archivos? | ✅ **Volumen Docker detrás de la interfaz `FileStorage`**, con un `S3Storage` que se podrá enchufar en el futuro sin tocar los casos de uso. | 2026-12-09 |
| D4 | ¿Se agrega un comando para **exportar** la base de datos a archivos `.md`? | ✅ **Sí, opcional y sin prisa** (fase 2 o posterior). La copia exportada es de solo lectura. Ver la explicación abajo. | 2026-12-09 |
| D5 | ¿Multiusuario real? | ✅ **`owner_id` en cada cuaderno desde el inicio**; compartir cuadernos queda para después. | 2026-12-09 |
| D7 | ¿Idioma de los enums? | ✅ **Inglés en código y base de datos**, etiquetas en español en la interfaz (mapas `*_LABELS` de `content.contracts.ts`). | 2026-12-09 |

### Abiertas

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D6 | ¿Proveedor de embeddings (fase 6)? | Voyage AI / modelo local / otro | Se decide en la fase 6. La extensión `vector` ya está habilitada desde la fase 0. |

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

- **`users` sigue en el esquema `public`.** Moverla a `auth` exige trasladar también el historial de migraciones de TypeORM (`public.migrations`); si no, auth-service intentaría crear la tabla de nuevo. Se hace en la fase 1, con su propia migración y una prueba sobre una copia de la base.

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
