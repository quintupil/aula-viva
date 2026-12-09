# Infraestructura y despliegue

Hoy el proyecto corre **en local**: el backend en Docker Compose y el frontend con `npm run dev` en la máquina anfitriona.

## Diagrama de despliegue (modo habitual)

```mermaid
flowchart LR
    subgraph pc ["💻 Máquina anfitriona (Windows / macOS / Linux)"]
        direction LR
        browser["🌐 <b>Navegador</b><br/>http://localhost:5173"]

        subgraph node ["Node 24 — npm run dev"]
            vite["<b>Vite dev server</b><br/>:5173<br/>proxy /api → API_URL<br/>plugin /__notas/roadmap"]
        end

        fs[("📁 <b>Sistema de archivos</b><br/>01-udemy-v1/NN-*/...<br/>01-udemy-v1/_roadmap.md")]

        subgraph dd ["🐳 Docker Desktop — proyecto app-doc-curso"]
            subgraph net ["Red bridge: app-doc-curso_default"]
                gw["<b>api-gateway</b><br/>imagen: backend (APP=api-gateway)<br/>escucha :3000"]
                auth["<b>auth-service</b><br/>imagen: backend (APP=auth-service)<br/>escucha 0.0.0.0:3001<br/>⚠ sin puertos publicados"]
                content["<b>content-service</b><br/>imagen: backend (APP=content-service)<br/>escucha 0.0.0.0:3002<br/>⚠ sin puertos publicados"]
                pg[("<b>postgres</b><br/>pgvector/pgvector:pg17<br/>escucha :5432<br/>healthcheck pg_isready")]
            end
            vol[["💾 Volumen pgdata<br/>/var/lib/postgresql/data"]]
        end
    end

    browser -- ":5173" --> vite
    vite -- "localhost:3000<br/>(GATEWAY_HOST_PORT)" --> gw
    vite -- "lee / escribe" --> fs
    gw -- "auth-service:3001<br/>TCP" --> auth
    gw -- "content-service:3002<br/>TCP" --> content
    auth -- "postgres:5432<br/>esquema public" --> pg
    content -- "postgres:5432<br/>esquema content" --> pg
    pg --- vol

    classDef container fill:#1168bd,color:#fff,stroke:#0b4884
    classDef store fill:#2e7d32,color:#fff,stroke:#1b5e20
    classDef external fill:#999,color:#fff,stroke:#6b6b6b
    class vite,gw,auth,content container
    class pg,vol store
    class browser,fs external
```

![Diagrama de despliegue](./img/infra01.drawio.png)

> La imagen de draw.io es anterior a la fase 0: todavía no muestra `content-service` ni la imagen de pgvector. El diagrama Mermaid de arriba está al día.

### Puertos

| Servicio        | Puerto interno | Publicado en el host          | Quién lo usa                                 |
| --------------- | -------------- | ----------------------------- | -------------------------------------------- |
| Vite (frontend) | 5173           | sí (proceso local)            | Navegador                                    |
| api-gateway     | 3000           | `${GATEWAY_HOST_PORT:-3000}`  | Proxy de Vite, plugin del roadmap            |
| auth-service    | 3001           | **no**                        | Solo api-gateway, dentro de la red de Docker |
| content-service | 3002           | **no**                        | Solo api-gateway, dentro de la red de Docker |
| postgres        | 5432           | `${POSTGRES_HOST_PORT:-5432}` | auth-service y content-service; también tú, con un cliente SQL |

### Orden de arranque

```mermaid
flowchart LR
    pg["postgres"] -- "condition: service_healthy<br/>(pg_isready cada 5 s, 10 reintentos)" --> auth["auth-service<br/>aplica migraciones al arrancar"]
    pg -- "condition: service_healthy" --> content["content-service<br/>crea el esquema content<br/>y aplica sus migraciones"]
    auth -- "depends_on (solo orden,<br/>sin esperar a que esté listo)" --> gw["api-gateway"]
    content -- "depends_on" --> gw
```

El gateway puede arrancar antes de que los microservicios acepten conexiones. Mientras tanto, las peticiones protegidas devuelven **503** (timeout RPC de 5 s), no 401.

Para saber si todo está listo:

| Endpoint | Público | Qué comprueba |
|---|---|---|
| `GET /api/health` | sí | Que el gateway está vivo. No consulta a nadie más. |
| `GET /api/ready` | sí | Que `auth-service` y `content-service` responden y que cada uno llega a su base de datos (`auth.health` y `content.health` hacen `SELECT 1`). Responde 503 y marca el servicio caído si alguno falla. |

### Cambio de imagen de PostgreSQL (fase 0)

Desde la fase 0 se usa `pgvector/pgvector:pg17` (Debian, glibc) en lugar de `postgres:17-alpine` (musl). Es la misma versión mayor y el volumen `pgdata` se reutiliza sin migrar datos. Pero las dos imágenes ordenan el texto distinto, y los índices sobre texto creados con Alpine quedan desordenados. La migración `ReindexUsersAfterPgvectorImage1796852160296` de auth-service los reconstruye al arrancar. Ver el detalle en [`../as-to-be/08-plan-de-migracion.md`](../as-to-be/08-plan-de-migracion.md#hallazgo-cambiar-de-imagen-desordena-los-índices-de-texto).

## Imágenes Docker

Un solo `backend/Dockerfile` multi-stage genera las dos imágenes:

```mermaid
flowchart LR
    src["backend/src<br/>package.json"] --> build["<b>Etapa build</b><br/>node:24-alpine<br/>npm ci → nest build →<br/>npm prune --omit=dev"]
    build -- "dist/ + node_modules" --> run["<b>Etapa runtime</b><br/>node:24-alpine<br/>USER node<br/>NODE_ENV=production"]
    run -- "ARG APP=api-gateway" --> img1["CMD node dist/api-gateway/main.js"]
    run -- "ARG APP=auth-service" --> img2["CMD node dist/auth-service/main.js"]
```

## Modo alternativo: backend sin Docker

Solo PostgreSQL en Docker; los servicios corren con Node leyendo `../.env`.

```mermaid
flowchart LR
    vite["Vite :5173"] --> gw["api-gateway<br/>npm run dev:gateway<br/>:3000"]
    gw --> auth["auth-service<br/>npm run dev:auth<br/>localhost:3001"]
    gw --> content["content-service<br/>npm run dev:content<br/>localhost:3002"]
    auth --> pg[("postgres en Docker<br/>localhost:5432")]
    content --> pg
    watch["npm run dev:build<br/>nest build --watch"] -. "recompila dist/" .-> gw
    watch -. "recompila dist/" .-> auth
    watch -. "recompila dist/" .-> content
```

Si los contenedores también están corriendo, los puertos 3000, 3001 y 3002 chocan.

## Variables de entorno

Se definen en `.env` (copia de `.env.example`). En Docker las inyecta `docker-compose.yml`; fuera de Docker, `ConfigModule` lee `.env` y `../.env`.

| Variable                                            | Usada por                 | Por defecto             | Notas                                                                                        |
| --------------------------------------------------- | ------------------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | postgres, auth-service, content-service | —                       | Obligatorias.                                                                                |
| `POSTGRES_HOST`, `POSTGRES_PORT`                    | auth-service, content-service | `localhost`, `5432`     | En Docker: `postgres`, `5432`.                                                               |
| `JWT_SECRET`                                        | auth-service              | —                       | Obligatoria, **mínimo 32 bytes** (`openssl rand -base64 32`); si no, el servicio no arranca. |
| `SESSION_TTL_SECONDS`                               | auth-service, api-gateway | `3600`                  | Expiración del JWT y `maxAge` de la cookie.                                                  |
| `AUTH_SERVICE_BIND_HOST`, `AUTH_SERVICE_PORT`       | auth-service              | `0.0.0.0`, `3001`       | Nest 12.5+ escucha solo en localhost si no se indica host.                                   |
| `AUTH_SERVICE_HOST`                                 | api-gateway               | `localhost`             | En Docker: `auth-service`.                                                                   |
| `CONTENT_SERVICE_BIND_HOST`, `CONTENT_SERVICE_PORT` | content-service, api-gateway | `0.0.0.0`, `3002`   | El gateway usa solo el puerto.                                                               |
| `CONTENT_SERVICE_HOST`                              | api-gateway               | `localhost`             | En Docker: `content-service`.                                                                |
| `GATEWAY_PORT`                                      | api-gateway               | `3000`                  |                                                                                              |
| `COOKIE_SECURE`                                     | api-gateway               | `false`                 | Ponlo en `true` detrás de HTTPS.                                                             |
| `FRONTEND_ORIGIN`                                   | api-gateway               | `http://localhost:5173` | Orígenes CORS, separados por coma.                                                           |
| `GATEWAY_HOST_PORT`, `POSTGRES_HOST_PORT`           | docker-compose            | `3000`, `5432`          | Puertos publicados en el host.                                                               |
| `API_URL`                                           | Vite                      | `http://localhost:3000` | Destino del proxy `/api`.                                                                    |

## Si algún día se publica

No está implementado; es una guía de lo que faltaría:

```mermaid
flowchart LR
    u["Usuario"] -- "HTTPS" --> rp["Reverse proxy<br/>(Nginx / Caddy / Traefik)<br/>TLS"]
    rp -- "/  → archivos estáticos<br/>(frontend/dist)" --> static["SPA compilada"]
    rp -- "/api → :3000" --> gw["api-gateway"]
    gw -- "TCP red privada" --> auth["auth-service"]
    auth --> pg[("PostgreSQL<br/>gestionado o con backups")]
```

- `vite build` genera estáticos: el proxy `/api` y el plugin del roadmap **no existen** en producción. El reverse proxy debe servir SPA y `/api` en el mismo origen para que la cookie funcione.
- `COOKIE_SECURE=true`, `FRONTEND_ORIGIN` con el dominio real, y quitar la publicación del puerto 5432.
- Recuerda que los `.md` van dentro del JS: el login no los protege.
