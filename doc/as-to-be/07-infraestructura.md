# Infraestructura

> Al día con `docker-compose.yml` y `.env.example` (2026-12-19).

Sigue siendo **local con Docker Compose**. Son cinco servicios: `postgres` (con pgvector), `auth-service`, `content-service`, `worker` y `api-gateway`, más un volumen de archivos. El frontend corre con `npm run dev` y ya no depende de leer el disco de notas.

## Despliegue local

```mermaid
flowchart LR
    subgraph pc ["💻 Máquina anfitriona"]
        browser["🌐 Navegador<br/>:5173"]
        vite["Vite dev server<br/>:5173 · proxy /api"]
        cli["CLI aula<br/>(node frontend/scripts/*.ts)"]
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
    worker -- "lee PDF,<br/>escribe imágenes" --> v2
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
| worker | backend `APP=worker` | no | `files` (lee los PDF y escribe sus imágenes) |
| api-gateway | backend `APP=api-gateway` | `3000` | `files` (escritura) |

El mismo `Dockerfile` construye los cuatro servicios del backend, eligiendo con `ARG APP`. La CLI no necesita contenedor: son scripts de Node en `frontend/scripts/`.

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

## Variables

Salen de `.env` (ver `.env.example`) y de `docker-compose.yml`.

| Variable | Servicio | Por defecto | Notas |
|---|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | postgres, auth, content | — | Obligatorias |
| `POSTGRES_HOST`, `POSTGRES_PORT` | auth, content | `postgres`, `5432` | Fuera de Docker, `localhost` |
| `POSTGRES_HOST_PORT`, `GATEWAY_HOST_PORT` | Docker Compose | `5432`, `3000` | Puertos publicados en la máquina |
| `JWT_SECRET` | auth | — | Obligatoria; `openssl rand -base64 32` |
| `SESSION_TTL_SECONDS` | auth, gateway | `3600` | Duración de la sesión |
| `COOKIE_SECURE` | gateway | `false` | `true` solo con HTTPS |
| `FRONTEND_ORIGIN` | gateway | `http://localhost:5173` | CORS |
| `FILES_MAX_BYTES` | gateway | `524288000` (500 MB) | El frontend lo lee de `GET /api/attachments/limits` |
| `FILES_DIR` | gateway, worker | `/data/files` en Docker, `./data/files` fuera | Donde se monta el volumen `files` |
| `GATEWAY_JSON_LIMIT` | gateway | `25mb` | `docker-compose.yml` no la pasa: hoy solo se puede cambiar fuera de Docker |
| `JOB_LEASE_SECONDS` | content | `900` | Cuánto dura un trabajo tomado sin renovar |
| `WORKER_POLL_MS` | worker | `5000` | Cada cuánto pregunta por trabajos |
| `AUTH_SERVICE_HOST`, `AUTH_SERVICE_PORT` | gateway | `auth-service`, `3001` | Fuera de Docker, `localhost` |
| `CONTENT_SERVICE_HOST`, `CONTENT_SERVICE_PORT` | gateway, worker | `content-service`, `3002` | Fuera de Docker, `localhost` |
| `AUTH_SERVICE_BIND_HOST`, `CONTENT_SERVICE_BIND_HOST` | auth, content | `0.0.0.0` en Docker | Interfaz donde escucha cada microservicio |
| `GATEWAY_PORT` | gateway | `3000` | Puerto interno del gateway |

El máximo de intentos de un trabajo no es una variable: es la columna `processing_jobs.max_attempts`, 3 por omisión.

Previstas, todavía sin uso: `CRAWLER_DELAY_MS` (fase 5), `ANTHROPIC_API_KEY` y `EMBEDDINGS_PROVIDER` (fase 6).

## Conectar Claude Code al MCP

```bash
# 1. En la web: Mi cuenta › Tokens de API › "claude-code" (permiso jobs:process)
# 2. Registrar el servidor MCP en Claude Code (la web muestra el comando con el token)
claude mcp add --transport http aula-viva http://localhost:3000/mcp \
  --header "Authorization: Bearer aula_<id>_<secreto>"
```

La skill `aula-procesar` vive en la raíz de las notas (`01-udemy-v1/.claude/skills/aula-procesar/SKILL.md`) y usa solo herramientas `aula_*`. El endpoint `/mcp` queda fuera del prefijo `/api`, así que no pasa por el proxy de Vite: Claude Code llama directo al gateway.

## Respaldo

- La base es ahora **la** copia de tu conocimiento. El respaldo no está programado: corre el script a mano o prográmalo tú.
- Respaldar también el volumen `files` (archivos adjuntos, D10): `pg_dump` no lo incluye, y `content.files` sin sus archivos deja adjuntos rotos. `sh scripts/respaldar.sh` saca las dos copias juntas en `respaldos/` (la base en `.sql` y los archivos en `-archivos.tar.gz`, leídos desde el contenedor del api-gateway); el mismo script explica cómo restaurarlas.
- 🔜 Opcional (D4, sin implementar): `aula exportar --destino ./export` vuelca cuadernos a `.md` legibles para guardarlos en git.
