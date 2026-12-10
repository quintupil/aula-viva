# app-doc-curso

Aplicación web para navegar por mis cursos de Udemy. Tiene login, un menú por categoría y la lectura de secciones y capítulos. Desde la fase 1, el contenido vive en PostgreSQL (esquema `content`). Los `.md` de las carpetas de categoría (`01-frontend/`, `02-backend/`, `03-IA/`, ...) y `_roadmap.md` se cargan con `scripts/migrar-contenido.ts`, que es idempotente.

## Arquitectura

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
```

| Pieza | Qué hace |
|---|---|
| `frontend/` | React 19, Tailwind 4, react-router 8 y react-markdown. Pide el catálogo a `GET /api/catalog` al iniciar sesión (`src/content/`). |
| `backend/src/api-gateway` | Única entrada HTTP: `/api/auth/*`, `/api/catalog`, `/api/roadmap` y `/api/import/catalog`. Guarda el JWT en una cookie httpOnly y valida cada petición enviándole `auth.verify` al auth-service. |
| `backend/src/auth-service` | Microservicio TCP con usuarios (TypeORM + Postgres, esquema `auth`), hash scrypt (`PasswordHasher`) y firma de JWT. Las migraciones se aplican al arrancar. |
| `backend/src/content-service` | Microservicio TCP de contenido, dueño del esquema `content`. Guarda cuadernos, estructura (secciones y capítulos), recursos (transcripciones), artefactos (síntesis y notas, versionados) y el roadmap. Ver `doc/as-to-be/`. |
| `backend/src/contracts` | Patrones de mensaje, tipos y DTOs compartidos por los servicios. |

El backend es un solo proyecto Nest con varios puntos de entrada, uno por servicio. Docker construye una imagen por servicio a partir del mismo `Dockerfile`, eligiendo el servicio con `ARG APP`.

> El contenido ya no va dentro del bundle: la API lo entrega solo con sesión, y cada usuario ve únicamente lo que importó (`owner_id`).

## Puesta en marcha

Requisitos: Docker Desktop y Node 24 o superior.

```bash
cp .env.example .env            # completa JWT_SECRET (openssl rand -base64 32) y POSTGRES_PASSWORD
docker compose up -d --build    # postgres + auth-service + content-service + api-gateway
cd frontend && npm install && npm run dev   # http://localhost:5173
```

La primera vez, crea una cuenta en `/register` y carga tus notas (desde la raíz `01-udemy-v1`):

```bash
node app-doc-curso/frontend/scripts/migrar-contenido.ts --dry-run   # muestra qué importaría
AULA_EMAIL=tu@correo AULA_PASSWORD='...' node app-doc-curso/frontend/scripts/migrar-contenido.ts
```

El contenido queda a nombre de esa cuenta. Puedes repetir el comando cuando cambien los `.md`: solo escribe lo que cambió, y una síntesis modificada se guarda como versión nueva sin borrar la anterior.

> **Al actualizar desde la fase 0:** auth-service traslada `users` y su historial de migraciones de `public` al esquema `auth` al arrancar (`auth-service/database/auth-data-source.ts`). Haz antes un respaldo con `pg_dump`.

> **Si vienes de la imagen `postgres:17-alpine`:** desde la fase 0 se usa `pgvector/pgvector:pg17` (Debian). Tus datos se conservan, pero los índices de texto creados con Alpine quedan desordenados, porque las dos imágenes ordenan el texto distinto. La migración `ReindexUsersAfterPgvectorImage` de auth-service los reconstruye sola al arrancar. Antes de actualizar, haz un respaldo: `docker compose exec postgres pg_dump -U <usuario> <base> > respaldo.sql`.

### Backend sin Docker (solo Postgres en Docker)

```bash
docker compose up -d postgres
cd backend && npm install
npm run dev:build        # terminal 1: compila en modo watch
npm run dev:auth         # terminal 2
npm run dev:content      # terminal 3
npm run dev:gateway      # terminal 4
```

Los servicios leen `../.env`. Ojo: si los contenedores también están corriendo, los puertos 3000, 3001 y 3002 quedan ocupados.

## Comandos

| Dónde | Comando | Para qué |
|---|---|---|
| `backend/` | `npm run build` / `npm test` / `npm run lint` | Compilar, ejecutar las pruebas (Vitest) y el lint (oxlint) |
| `backend/` | `npx vitest run src/auth-service/auth.service.spec.ts` | Una sola prueba |
| `frontend/` | `npm run dev` / `npm run build` / `npm run lint` | Servidor de desarrollo, build de producción y lint |
| raíz de las notas | `node app-doc-curso/frontend/scripts/migrar-contenido.ts [--dry-run]` | Cargar o actualizar los `.md` en la base (variables `AULA_EMAIL`, `AULA_PASSWORD`, `AULA_API_URL`) |
| cualquiera | `node frontend/scripts/importar-transcripciones.ts --curso <ID> <carpeta> [--dry-run]` | Subir las transcripciones (`.txt`, `.md`, `.vtt`, `.srt`) de una carpeta; cada archivo va al capítulo cuyo número inicia su nombre. Mismas variables. |
| raíz | `docker compose logs -f api-gateway auth-service content-service` | Ver los logs de los servicios |
| raíz | `curl localhost:3000/api/ready` | Comprobar que cada microservicio y su base de datos responden (503 si alguno falla). `/api/health` solo indica que el gateway está vivo. |
| raíz | `docker compose down` (`-v` borra también la base de datos) | Detener todo |

## Armar un curso desde la web (fase 2)

1. **+ Nuevo curso de Udemy** (inicio o página de la plataforma): crea un cuaderno de tipo curso de Udemy. Pide nombre, nombre corto (forma el código `UD-NNN-...`), categoría (se puede crear ahí mismo), estado y URLs.
2. **Estructura y transcripciones** (`/cursos/udemy/<ID>/estructura`): pega el temario de Udemy, revisa la vista previa e impórtalo; o agrega secciones y capítulos a mano. Los títulos se editan con un clic.
3. Carga la transcripción de cada capítulo (pegada o desde un archivo), o sube varios archivos a la vez. Cada una queda **Pendiente** con un trabajo **En cola**.
4. **Cola de trabajos** (`/cola`) muestra los trabajos y permite cancelarlos o reintentarlos. Desde la fase 3 los tomará Claude Code.
5. **Revisión** (`/revision`): lo generado queda en borrador hasta que lo apruebas (tal cual o editado) o lo descartas.
6. **Mi cuenta** (`/cuenta`, clic en tu nombre) permite cambiar la contraseña.

## Cómo se lee el contenido

`frontend/scripts/migrar-contenido.ts` recorre la raíz de las notas con los parsers de `frontend/src/content/parse.ts` y aplica las mismas reglas con que antes el frontend armaba el catálogo:

- **Categorías**: cada carpeta `NN-nombre/` con `_index.md` o con algún curso con contenido. El nombre visible sale de la carpeta (`03-IA` → "IA").
- **Cuaderno (curso)**: la fila del `_index.md` de la categoría (título, estado, inicio y repo). Un curso con contenido pero sin fila también entra, con su ID como título.
- **Secciones y capítulos**: `UD-*/secciones/*.md` → nodos `section`; sus enlaces `- [N. Título](../modulos/x.md)` → nodos `chapter`.
- **Síntesis**: `UD-*/modulos/*.md` → artefacto `summary` aprobado del capítulo.
- **Transcripciones**: `UD-*/transcripciones/*.md` → recurso `transcript`, `processed` si el capítulo ya tiene síntesis y `pending` si no.
- **Notas y ficha**: `notas/*.md` → artefactos `note`; `README.md` → artefacto `overview`.
- **Roadmap**: cada fila de `_roadmap.md` → cuaderno en el roadmap. Si tiene Avance, se enlaza al cuaderno de ese curso; si no, es un cuaderno `planned`.

`GET /api/catalog` (content-service, `catalog/catalog.service.ts`) devuelve todo eso con la misma forma que usaba el frontend, así que las páginas no cambiaron. El roadmap se edita desde la app (`/api/roadmap`), con las reglas que antes tenía el plugin de Vite.
