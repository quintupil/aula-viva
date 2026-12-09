# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es

Aplicación web para navegar por los cursos de Udemy cuyas notas están en el directorio padre (`../`, raíz `01-udemy-v1`). La app **no guarda contenido propio**: lee los `.md` de las carpetas de categoría (`../NN-nombre/`) y de `../_roadmap.md`. El backend se ocupa del login; `content-service` es el esqueleto de la evolución a cuadernos de estudio (fase 0 de `doc/as-to-be/08-plan-de-migracion.md`).

```
Navegador ── React + Vite (:5173) ──/api (proxy)──▶ api-gateway (Nest HTTP, :3000)
                                                        │ TCP (ClientProxy)
                                         ┌──────────────┴──────────────┐
                                         ▼                             ▼
                          auth-service (Nest TCP, :3001)   content-service (Nest TCP, :3002)
                                         └──────────────┬──────────────┘
                                                        ▼
                                     PostgreSQL + pgvector (:5432), esquemas public y content
.md de los cursos ──(import.meta.glob al compilar)──▶ bundle del frontend
```

El directorio padre tiene su propio `CLAUDE.md`, con las skills (`publicar-curso`, `procesar-capitulo`) y el hook de validación, que solo se cargan si Claude Code se abre desde la raíz `01-udemy-v1`. Ni esta carpeta ni la raíz son repositorios git.

## Comandos

```bash
# Todo con Docker (requiere ../.env: copia .env.example y completa JWT_SECRET y POSTGRES_PASSWORD)
docker compose up -d --build                     # postgres + auth-service + content-service + api-gateway
docker compose logs -f api-gateway auth-service content-service
curl localhost:3000/api/ready                    # 200 si cada microservicio y su BD responden; 503 si no
docker compose down                              # -v también borra la base de datos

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
# Si los contenedores también corren, los puertos 3000, 3001 y 3002 quedan ocupados.

# Validar el formato de las notas (desde la raíz 01-udemy-v1; no necesita npm install)
node app-doc-curso/frontend/scripts/validar-contenido.ts [--resumen | --curso <ID> | --json]
```

El frontend no tiene pruebas. Para comprobarlo, usa `npm run build` (incluye el chequeo de tipos) y `npm run lint`.

## Frontend: el contenido como contrato

- `src/content/index.ts` arma el catálogo **plataforma → categoría → curso**. El arreglo `sources` declara cada plataforma con sus `import.meta.glob`, relativos a ese archivo (`../../../../` es la raíz de las notas). `import.meta.glob` solo acepta literales, también en sus opciones; por eso una plataforma nueva lleva sus globs escritos a mano.
- `src/content/parse.ts` interpreta cada archivo:
  - las tablas de `_index.md` y `_roadmap.md`;
  - el encabezado `# Sección N: ...`;
  - los enlaces a capítulos, `- [N. Título](../modulos/x.md)`;
  - el encabezado `# Capítulo N: ...`;
  - el primer `# ` de cada archivo de `notas/`.

  **Si cambia el formato de las notas, hay que ajustar este archivo.** `scripts/validar-contenido.ts` reutiliza los mismos parsers, así que lo que aprueba el validador es lo que la app muestra. Un hook `PostToolUse` de la raíz lo ejecuta en modo `--hook` después de cada edición.
- Una categoría aparece si su carpeta `NN-*` tiene `_index.md`. Un curso con contenido pero sin fila en el índice también aparece, con su ID como título.
- `vite.config.ts`:
  - `server.fs.allow` permite leer fuera de `frontend/`;
  - `watchNotesPlugin` vigila las carpetas `NN-*` y `_roadmap.md`, así que una categoría nueva obliga a reiniciar `npm run dev`;
  - `roadmapPlugin` (`scripts/roadmap-plugin.ts`) atiende `POST/PUT/DELETE /__notas/roadmap`, que escriben `_roadmap.md`. Solo existe en dev y exige sesión: la verifica llamando a `/api/auth/me`.
- Rutas: todas las de un curso cuelgan de `/cursos/:plataforma/:id` (las antiguas sin plataforma redirigen). Las notas están en `/cursos/:plataforma/:id/notas/:slug` y el roadmap en `/cursos/udemy/roadmap`. `ProtectedRoute` y `GuestRoute` (`src/auth/`) separan las páginas privadas del login y el registro.
- El contenido va dentro del bundle estático. El login protege la interfaz, pero no oculta los `.md`.

## Backend: NestJS 12 en ESM

**Antes de tocar el backend, lee `backend/AGENTS.md`** (lo importa `backend/CLAUDE.md`). Sus skills de Nest están en `backend/.claude/skills/`. Esa versión de Nest probablemente es más nueva de lo que conoces; consulta https://docs.nestjs.com/llms.txt.

- Es un solo build con varios puntos de entrada y no hay `src/main.ts`:
  - `src/api-gateway/main.ts`: HTTP, `GATEWAY_PORT`;
  - `src/auth-service/main.ts`: microservicio TCP, `AUTH_SERVICE_PORT`;
  - `src/content-service/main.ts`: microservicio TCP, `CONTENT_SERVICE_PORT` (3002).

  El `Dockerfile` construye una imagen por servicio con `ARG APP`.
- `src/contracts/auth.contracts.ts` lo comparten el gateway y auth-service:
  - los patrones de mensaje `auth.register`, `auth.login`, `auth.verify` y `auth.health`;
  - el token `AUTH_SERVICE`;
  - `PublicUser`;
  - los DTOs, con class-validator;
  - `RpcErrorPayload`. auth-service lanza `RpcException` con `{ statusCode, message }` y el gateway lo traduce al mismo código HTTP.
- `src/contracts/content.contracts.ts`: patrones `content.*`, el token `CONTENT_SERVICE`, el esquema `content` y los enums del dominio. Sus valores van en inglés (decisión D7) y las etiquetas en español están en los mapas `*_LABELS`.
- El gateway llama a los microservicios con `sendRpc` (`src/api-gateway/rpc/send-rpc.ts`): aplica un timeout de 5 s y traduce `RpcErrorPayload` al mismo código HTTP. Un timeout o un error de conexión responde 503.
- Salud: `GET /api/health` indica que el gateway está vivo. `GET /api/ready` (`@nestjs/terminus`) consulta `auth.health` y `content.health`, que a su vez hacen `SELECT 1` en su base de datos.
- Autenticación en el gateway: un guard global de `@nestjs/authentication` exige sesión en todas las rutas, salvo las marcadas con `@Public()`. `CookieAuth` lee el JWT de la cookie httpOnly `access_token` y le pide a auth-service que lo valide (`auth.verify`). Si auth-service no responde, la petición falla con 503, no con 401.
- auth-service usa TypeORM y Postgres con `synchronize: false`. Las migraciones se registran a mano en `auth-service.module.ts` y se aplican al arrancar (`migrationsRun: true`). Las contraseñas se hashean con scrypt.
- content-service es dueño del esquema `content` (`schema: 'content'` en TypeORM, con su propia tabla `content.migrations`). TypeORM no crea el esquema, así que `initContentDataSource` (`dataSourceFactory`) lo crea antes de correr las migraciones; por eso usa `migrationsRun: false`. Las migraciones también se registran a mano, en `content-service.module.ts`.
- PostgreSQL usa la imagen `pgvector/pgvector:pg17`: la primera migración de content-service ejecuta `CREATE EXTENSION vector`, así que una imagen sin pgvector falla al arrancar.
- Convenciones ESM: los imports relativos terminan en `.js`, se usa `import.meta.dirname` en lugar de `__dirname`, y los mocks se crean con `vi.fn()`. Las pruebas son `*.spec.ts` junto al código. `@nestjs/observe` se quitó a propósito.
- Los servicios leen `../.env` cuando corren fuera de Docker. En Docker, las variables vienen de `docker-compose.yml`; auth-service y content-service no publican puertos y solo se alcanzan dentro de la red de Docker.
