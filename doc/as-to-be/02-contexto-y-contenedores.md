# C4 nivel 1 y 2: contexto y contenedores (to-be)

> **Qué está construido (2026-12-19):** todos los contenedores del nivel 2. Faltan las dos conexiones del worker hacia fuera: los sitios de documentación (fase 5) y la API de Claude (fase 6). La exportación a `.md` (D4) tampoco existe todavía.

## Nivel 1 — Contexto

```mermaid
flowchart TB
    user["👤 <b>Estudiante</b><br/>[Persona]<br/>Arma cuadernos, sube material,<br/>revisa y estudia"]
    cc["🤖 <b>Claude Code + skill aula-procesar</b><br/>[Sistema externo]<br/>Procesa trabajos pendientes vía MCP"]
    claude["🧠 <b>API de Claude</b><br/>[Sistema externo, fase posterior]<br/>Procesamiento automático y chat"]
    docs["🌐 <b>Sitios de documentación</b><br/>[Sistema externo]<br/>llms.txt, sitemap.xml, HTML"]
    fs[("📁 <b>Notas en disco</b><br/>[Sistema de archivos]<br/>.md, transcripciones, PDF")]

    subgraph sys [" "]
        app["<b>aula-viva</b><br/>[Sistema de software]<br/>Cuadernos de estudio con<br/>recursos, estados y agente"]
    end

    user -- "Usa la web" --> app
    user -- "aula importar …<br/>[CLI]" --> app
    cc -- "Toma trabajos y guarda<br/>artefactos [MCP / HTTPS]" --> app
    app -- "Genera síntesis,<br/>flashcards, respuestas" --> claude
    app -- "Descubre y descarga<br/>páginas" --> docs
    app -- "CLI lee e importa;<br/>exportación opcional" --> fs

    classDef person fill:#08427b,color:#fff,stroke:#052e56
    classDef system fill:#1168bd,color:#fff,stroke:#0b4884
    classDef external fill:#999,color:#fff,stroke:#6b6b6b
    class user person
    class app system
    class cc,claude,docs,fs external
    style sys fill:none,stroke:none
```

## Nivel 2 — Contenedores

```mermaid
flowchart TB
    user["👤 Estudiante"]
    cc["🤖 Claude Code<br/>skill aula-procesar"]
    cli["⌨️ <b>CLI aula</b><br/>[scripts de Node en frontend/scripts]<br/>importar · migrar"]

    subgraph browser ["Navegador"]
        spa["<b>SPA React</b><br/>[React 19]<br/>Cuadernos, editor de estructura,<br/>carga de recursos, revisión, estudio"]
    end

    subgraph backend ["Backend NestJS 12 (un proyecto, varios puntos de entrada)"]
        gw["<b>api-gateway</b><br/>[HTTP :3000]<br/>REST /api, subida de archivos,<br/>endpoint MCP /mcp"]
        auth["<b>auth-service</b><br/>[TCP :3001]<br/>Usuarios, sesiones, tokens de API"]
        content["<b>content-service</b><br/>[TCP :3002]<br/>Cuadernos, estructura, recursos,<br/>artefactos, cola de trabajos"]
        worker["<b>worker</b><br/>[proceso en segundo plano]<br/>Extrae PDF, descubre y descarga docs,<br/>fragmenta; luego LLM vía API"]
    end

    subgraph data ["Datos"]
        db[("<b>PostgreSQL 17 + pgvector</b><br/>esquemas auth y content")]
        files[("<b>Almacén de archivos</b><br/>[volumen Docker o MinIO/S3]<br/>PDF y adjuntos")]
    end

    ext["🌐 Sitios de documentación"]
    api["🧠 API de Claude"]

    user --> spa
    spa -- "/api  [JSON, cookie]" --> gw
    cli -- "/api  [JSON, token]" --> gw
    cc -- "/mcp  [MCP, token]" --> gw
    gw -- "TCP" --> auth
    gw -- "TCP" --> content
    gw -- "guarda archivos" --> files
    auth -- "SQL" --> db
    content -- "SQL" --> db
    worker -- "TCP: toma trabajos<br/>y entrega resultados" --> content
    worker -- "lee PDF,<br/>escribe imágenes" --> files
    worker -. "HTTP, fase 5" .-> ext
    worker -. "fase posterior" .-> api

    classDef person fill:#08427b,color:#fff,stroke:#052e56
    classDef container fill:#1168bd,color:#fff,stroke:#0b4884
    classDef new fill:#5a9bd8,color:#fff,stroke:#0b4884,stroke-dasharray:4 2
    classDef external fill:#999,color:#fff,stroke:#6b6b6b
    classDef store fill:#2e7d32,color:#fff,stroke:#1b5e20
    class user person
    class spa,gw,auth container
    class content,worker,cli new
    class cc,ext,api external
    class db,files store
```

Con borde punteado, los contenedores que no existían en la fase 0.

| Contenedor | Cambio | Responsabilidad |
|---|---|---|
| SPA React | **Cambia mucho** | Deja de usar `import.meta.glob`: todo viene de la API. Pantallas nuevas para crear cuadernos, editar la estructura, cargar recursos, revisar artefactos y estudiar. |
| api-gateway | **Crece** | Rutas REST nuevas, subida *multipart* (escribe al almacén y manda solo metadatos por TCP), endpoint MCP y autenticación por **token de API** además de la cookie. |
| auth-service | **Crece poco** | Tabla `api_tokens` y los patrones `auth.tokens.*` para la CLI y Claude Code. |
| content-service | **Nuevo** | Dueño del dominio de contenido: casos de uso, reglas de estado, cola de trabajos, vistas calculadas (sección consolidada, avance). |
| worker | **Nuevo** | Trabajos largos que no conviene hacer dentro de una petición HTTP: extraer texto y tabla de contenidos del PDF, rastrear documentación, generar fragmentos y embeddings. Más adelante, llamar a la API de Claude. |
| CLI `aula` | **Nueva** | Canal filesystem: importa `.md`, transcripciones y PDF, y migra el contenido actual. Habla con la API, no con la base de datos. |
| Plugin roadmap de Vite | **Se elimina** | El roadmap pasa a ser cuadernos `planificado`. |
| PostgreSQL | **Cambia la imagen** | `pgvector/pgvector:pg17` para tener el tipo `vector` desde el inicio, aunque la búsqueda semántica llegue después. |
| Almacén de archivos | **Nuevo** | Volumen Docker detrás de una interfaz `FileStorage`. Si un día se despliega en la nube, se cambia por S3 o MinIO sin tocar los casos de uso. |

## Decisiones de arquitectura (ADR resumidos)

| ADR | Estado |
|---|---|
| ADR-01 `content-service` como microservicio | ✅ Aceptado (D2, 2026-12-09) |
| ADR-02 Cola de trabajos en Postgres | ✅ Implementado (fase 2; lease y `SKIP LOCKED` en la fase 3) |
| ADR-03 La skill accede por MCP | ✅ Aceptado (D1, 2026-12-09) |
| ADR-04 Dos procesadores para la misma cola | ✅ Aceptado (D1, 2026-12-09) |
| ADR-05 Postgres como fuente de verdad | ✅ Aceptado (requerimiento original + D4, 2026-12-09) |
| ADR-06 Archivos en volumen Docker detrás de `FileStorage` | ✅ Implementado con `@nestjs/storage` (D3 y D10-c, 2026-12-10) |

### ADR-01 — Un `content-service` separado y no ampliar `auth-service`

- **Contexto**: el backend ya separa el gateway (HTTP) de un microservicio TCP, y se quiere mantener la arquitectura de microservicios.
- **Decisión**: crear `content-service` como microservicio TCP con el mismo patrón: contratos en `src/contracts/content.contracts.ts`, `@MessagePattern` y `RpcException` traducida por el gateway. Cada microservicio es dueño de su esquema (`auth`, `content`) y ninguno lee las tablas del otro. El `owner_id` se recibe del gateway, que ya autenticó al usuario.
- **Consecuencia**: es coherente con lo existente y el dominio de usuarios queda aislado. El costo es un salto TCP más por petición. Abre la puerta a separar más servicios en el futuro (por ejemplo `study-service` para flashcards y pruebas) si el dominio crece.

### ADR-02 — Cola de trabajos propia en Postgres (sin Redis)

- **Decisión**: tabla `processing_jobs`. Para tomar un trabajo se usa `SELECT … FOR UPDATE SKIP LOCKED` con un *lease* (`lease_until`). Un trabajo que queda colgado vuelve a la cola al vencer el lease. El diseño preveía despertar al worker con `LISTEN/NOTIFY`; en la implementación, el worker pregunta a content-service por TCP cada `WORKER_POLL_MS` (5 s) y no se conecta a la base.
- **Por qué no BullMQ ni pg-boss**: la misma cola la consume un agente externo (Claude Code por MCP), y la interfaz necesita mostrar los estados. Una tabla propia es visible, consultable y no agrega infraestructura.

### ADR-03 — La skill de Claude accede por MCP, nunca por SQL directo

- **Decisión**: el gateway expone un servidor MCP (Streamable HTTP en `/mcp`, autenticado con un token de API) con herramientas de alto nivel: `listar_pendientes`, `tomar_trabajo`, `guardar_artefacto`, `completar_trabajo`, etc.
- **Por qué**: si la skill escribiera SQL se saltaría las reglas de estado y quedaría acoplada al esquema. Con MCP, la skill solo sabe cómo sintetizar, y la API sabe dónde se guarda y qué estado sigue.
- **Bonus**: el mismo MCP sirve desde Claude Desktop o desde cualquier cliente compatible.

### ADR-04 — Dos procesadores para la misma cola

- **Fase inicial**: los trabajos con LLM los toma **Claude Code** cuando ejecutas la skill. Usa tu suscripción, revisas en vivo y no hace falta una clave de API.
- **Fase posterior**: el **worker** toma los mismos trabajos y llama a la API de Claude, para procesar automáticamente con un botón en la web y para el chat.
- El campo `processor` del trabajo decide quién puede tomarlo.

### ADR-05 — PostgreSQL es la fuente de verdad; el filesystem es un canal

- **Decisión**: después de la migración, los `.md` dejan de ser el origen. Importar es idempotente (por `origin_path` y `checksum`). Exportar a `.md` es opcional y solo sirve de respaldo de solo lectura (D4, aceptada).

### ADR-06 — Archivos en un volumen Docker detrás de `FileStorage`

- **Contexto**: los PDF y los adjuntos no deben ir en la base de datos (`bytea` hincha los respaldos y la memoria).
- **Decisión**: una interfaz `FileStorage` (`put`, `get`, `delete`, `exists`) con una implementación `LocalVolumeStorage` sobre el volumen `files`. La base de datos guarda solo la referencia (`files.storage_key`, `sha256`, tamaño, tipo).
- **Consecuencia**: pasar a S3 o MinIO es agregar `S3Storage` y cambiar `FILE_STORAGE_DRIVER=s3`; los casos de uso no cambian. Las claves (`storage_key`) se diseñan desde ya con formato compatible con S3: `{owner_id}/{notebook_id}/{file_id}.{ext}`.
- **Implementación (D10-c)**: en lugar de una interfaz propia se usa `@nestjs/storage` (`LocalDisk` en `FILES_DIR`; pasar a S3 es cambiar a `S3Disk`). La clave es `{2 primeros caracteres}/{file_id}`, sin dueño ni extensión, y `sha256` queda nulo por ahora.
