# Infraestructura (to-be)

Sigue siendo **local con Docker Compose**. Se suman `content-service`, `worker`, un volumen de archivos y la imagen de Postgres con pgvector. El frontend puede seguir con `npm run dev`, pero ya no depende de leer el disco de notas.

## Despliegue local

```mermaid
flowchart LR
    subgraph pc ["💻 Máquina anfitriona"]
        browser["🌐 Navegador<br/>:5173"]
        vite["Vite dev server<br/>:5173 · proxy /api"]
        cli["CLI aula<br/>(node dist/cli/main.js)"]
        cc["Claude Code<br/>MCP → localhost:3000/mcp"]
        notes[("📁 Notas en disco<br/>(solo como entrada)")]

        subgraph dd ["🐳 Docker Compose: app-doc-curso"]
            subgraph net ["Red interna"]
                gw["api-gateway<br/>:3000 (publicado)"]
                auth["auth-service<br/>:3001"]
                content["content-service<br/>:3002"]
                worker["worker<br/>sin puertos"]
                pg[("postgres<br/>pgvector/pgvector:pg17<br/>:5432")]
            end
            v1[["💾 pgdata"]]
            v2[["💾 files<br/>PDF y adjuntos"]]
        end
    end

    browser --> vite --> gw
    cli -- "HTTP + token" --> gw
    cli -- "lee" --> notes
    cc -- "MCP + token" --> gw
    gw --> auth
    gw --> content
    gw -- "escribe" --> v2
    worker -- "lee" --> v2
    worker --> pg
    worker -- "TCP" --> content
    auth --> pg
    content --> pg
    pg --- v1

    classDef c fill:#1168bd,color:#fff,stroke:#0b4884
    classDef s fill:#2e7d32,color:#fff,stroke:#1b5e20
    classDef e fill:#999,color:#fff,stroke:#6b6b6b
    class gw,auth,content,worker,vite c
    class pg,v1,v2 s
    class browser,cli,cc,notes e
```

| Servicio | Imagen | Puerto publicado | Volúmenes |
|---|---|---|---|
| postgres | `pgvector/pgvector:pg17` | `5432` (solo en desarrollo) | `pgdata` |
| auth-service | backend `APP=auth-service` | no | — |
| content-service | backend `APP=content-service` | no | — |
| worker | backend `APP=worker` | no | `files` (lectura) |
| api-gateway | backend `APP=api-gateway` | `3000` | `files` (escritura) |

El `Dockerfile` actual ya sirve: solo se agregan servicios con otro `ARG APP`. La CLI no necesita contenedor; se ejecuta con Node desde `backend/`.

### Orden de arranque

```mermaid
flowchart LR
    pg["postgres<br/>healthy"] --> auth["auth-service<br/>migraciones auth"]
    pg --> content["content-service<br/>migraciones content"]
    content --> worker["worker"]
    auth --> gw["api-gateway"]
    content --> gw
```

Cada servicio aplica **sus** migraciones sobre **su** esquema (`auth` y `content`), con una tabla de migraciones por esquema para que no choquen.

## Variables nuevas

| Variable | Servicio | Por defecto | Notas |
|---|---|---|---|
| `CONTENT_SERVICE_HOST`, `CONTENT_SERVICE_PORT` | gateway, worker | `content-service`, `3002` | |
| `FILE_STORAGE_DRIVER` | gateway, worker | `local` | `local` o `s3` |
| `FILE_STORAGE_PATH` | gateway, worker | `/data/files` | Montaje del volumen `files` |
| `UPLOAD_MAX_MB` | gateway | `100` | Libros grandes |
| `JOB_LEASE_SECONDS` | content-service | `900` | Cuánto dura un trabajo tomado sin renovar |
| `JOB_MAX_ATTEMPTS` | content-service | `3` | Aún no se lee: la columna `max_attempts` vale 3 por omisión |
| `WORKER_CONCURRENCY` | worker | `2` | |
| `CRAWLER_DELAY_MS` | worker | `1000` | Pausa entre páginas de un mismo sitio |
| `ANTHROPIC_API_KEY` | worker (fase 6) | — | Solo cuando el worker procese con la API de Claude |
| `EMBEDDINGS_PROVIDER` | worker (fase 6) | — | Proveedor de embeddings para RAG |

## Conectar Claude Code al MCP

```bash
# 1. En la web: Mi cuenta › Tokens de API › "claude-code" (permiso jobs:process)
# 2. Registrar el servidor MCP en Claude Code (la web muestra el comando con el token)
claude mcp add --transport http aula-viva http://localhost:3000/mcp \
  --header "Authorization: Bearer aula_<id>_<secreto>"
```

La skill `aula-procesar` vive en la raíz de las notas (`01-udemy-v1/.claude/skills/aula-procesar/SKILL.md`) y usa solo herramientas `aula_*`. El endpoint `/mcp` queda fuera del prefijo `/api`, así que no pasa por el proxy de Vite: Claude Code llama directo al gateway.

## Respaldo

- `docker compose exec postgres pg_dump …` programado: es ahora **la** copia de tu conocimiento.
- Respaldar también el volumen `files` (archivos adjuntos, D10): `pg_dump` no lo incluye, y `content.files` sin sus archivos deja adjuntos rotos. `sh scripts/respaldar.sh` saca las dos copias juntas en `respaldos/` (la base en `.sql` y los archivos en `-archivos.tar.gz`, leídos desde el contenedor del api-gateway); el mismo script explica cómo restaurarlas.
- Opcional: `aula exportar --destino ./export` vuelca cuadernos a `.md` legibles para guardarlos en git.
