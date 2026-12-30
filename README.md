# app-doc-curso

Aplicación web para navegar por mis Cuadernos (contenido materias en aprendizaje). Tiene login, un menú por categoría y la lectura de secciones y capítulos. Desde la fase 1, el contenido vive en PostgreSQL (esquema `content`). Los `.md` de las carpetas de categoría (`01-frontend/`, `02-backend/`, `03-IA/`, ...) y `_roadmap.md` se cargan con `scripts/migrar-contenido.ts`, que es idempotente.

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
Claude Code (skill aula-procesar) ──/mcp (MCP, token de API)──▶ api-gateway
worker (lee los PDF de los libros) ──TCP──▶ content-service
```

| Pieza                         | Qué hace                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/`                   | React 19, Tailwind 4, react-router 8 y react-markdown. Pide el catálogo a `GET /api/catalog` al iniciar sesión (`src/content/`).                                                                                                                                                                                                                               |
| `backend/src/api-gateway`     | Única entrada HTTP: la API REST (`/api`), el servidor MCP (`/mcp`) y los archivos (volumen `files`). Guarda el JWT en una cookie httpOnly y valida cada petición enviándole `auth.verify` al auth-service.                                                                                                                                                     |
| `backend/src/auth-service`    | Microservicio TCP con usuarios y tokens de API (TypeORM + Postgres, esquema `auth`), hash scrypt (`PasswordHasher`) y firma de JWT. Las migraciones se aplican al arrancar.                                                                                                                                                                                    |
| `backend/src/content-service` | Microservicio TCP de contenido, dueño del esquema `content`. Guarda cuadernos (temas), sus materiales (cursos, libros, documentación) con su plantilla, la estructura de cada material, recursos (transcripciones), artefactos (síntesis y notas, versionados), el roadmap, el avance de lectura y el banco de preguntas con sus pruebas. Ver `doc/as-to-be/`. |
| `backend/src/worker`          | Proceso sin puertos que lee los PDF de los libros (texto, imágenes e índice) y entrega el resultado a content-service por TCP.                                                                                                                                                                                                                                 |
| `backend/src/contracts`       | Patrones de mensaje, tipos y DTOs compartidos por los servicios.                                                                                                                                                                                                                                                                                               |

El backend es un solo proyecto Nest con varios puntos de entrada, uno por servicio. Docker construye una imagen por servicio a partir del mismo `Dockerfile`, eligiendo el servicio con `ARG APP`.

> El contenido ya no va dentro del bundle: la API lo entrega solo con sesión, y cada usuario ve únicamente lo que importó (`owner_id`).

## Puesta en marcha

Requisitos: Docker Desktop y Node 24 o superior.

```bash
cp .env.example .env            # completa JWT_SECRET (openssl rand -base64 32) y POSTGRES_PASSWORD
docker compose up -d --build    # postgres + auth-service + content-service + worker + api-gateway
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
npm run dev:worker       # terminal 5 (opcional): lee los PDF de los libros (fase 4)
```

Los servicios leen `../.env`. Ojo: si los contenedores también están corriendo, los puertos 3000, 3001 y 3002 quedan ocupados.

## Comandos

| Dónde             | Comando                                                                                | Para qué                                                                                                                                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/`        | `npm run build` / `npm test` / `npm run lint`                                          | Compilar, ejecutar las pruebas (Vitest) y el lint (oxlint)                                                                                                                                                                                                       |
| `backend/`        | `npx vitest run src/auth-service/auth.service.spec.ts`                                 | Una sola prueba                                                                                                                                                                                                                                                  |
| `frontend/`       | `npm run dev` / `npm run build` / `npm run lint`                                       | Servidor de desarrollo, build de producción y lint                                                                                                                                                                                                               |
| raíz de las notas | `node app-doc-curso/frontend/scripts/migrar-contenido.ts [--dry-run]`                  | Cargar o actualizar los `.md` en la base (variables `AULA_EMAIL`, `AULA_PASSWORD`, `AULA_API_URL`)                                                                                                                                                               |
| cualquiera        | `node frontend/scripts/importar-transcripciones.ts --curso <ID> <carpeta> [--dry-run]` | Subir los textos (`.txt`, `.md`, `.vtt`, `.srt`) de una carpeta a un material (`--curso` es su código); cada archivo va al nodo cuyo número inicia su nombre, en el nivel de la plantilla que acepta texto (el capítulo en un curso de Udemy). Mismas variables. |
| cualquiera        | `node frontend/scripts/importar-temario.ts --curso <ID o URL> [<archivo>] [--dry-run]` | Cargar el temario de Udemy (`Sección N: ...` y `N. ...`) en la estructura de un material, sin duplicar lo que ya existe. Lo usa la skill `cargar-temario`, que lee el temario en Chrome. Mismas variables, o `AULA_TOKEN`. |
| raíz              | `docker compose logs -f api-gateway auth-service content-service`                      | Ver los logs de los servicios                                                                                                                                                                                                                                    |
| raíz              | `curl localhost:3000/api/ready`                                                        | Comprobar que cada microservicio y su base de datos responden (503 si alguno falla). `/api/health` solo indica que el gateway está vivo.                                                                                                                         |
| raíz              | `sh scripts/respaldar.sh`                                                              | Respaldar juntos la base y los archivos adjuntos en `respaldos/` (el script explica cómo restaurarlos)                                                                                                                                                           |
| raíz              | `docker compose down` (`-v` borra también la base de datos)                            | Detener todo                                                                                                                                                                                                                                                     |

## Cuadernos, materiales y plantillas (fases 2 y 2.5)

Un **cuaderno** es el tema que estudias (AWS, Claude Code...). Agrupa **materiales** de distintos tipos: un curso de Udemy, un libro, una documentación. Cada tipo es una **plantilla**: define sus niveles (Sección › Capítulo, Parte › Capítulo...), qué recursos acepta cada nivel, qué tarea se encola al cargarlos, los campos de la ficha y el prefijo del código. Diseño en `doc/as-to-be/09-cuadernos-materiales-y-plantillas.md`.

1. **+ Nuevo cuaderno** (inicio) crea el tema. En su ficha (`/cuadernos/<slug>`), **+ Agregar material** ofrece una plantilla por botón.
2. **+ Nuevo curso de Udemy** (inicio) crea un material de esa plantilla y, si no eliges uno, un cuaderno con su nombre. Pide título, nombre corto (forma el código `UD-NNN-...`), estado, fechas y los campos de la plantilla. Al editar un material se puede **mover a otro cuaderno**.
3. **Estructura y transcripciones** (`/cursos/<plantilla>/<código>/estructura`): en Udemy, pega el temario, revisa la vista previa e impórtalo; en cualquier plantilla, agrega nodos de cada nivel a mano. Los títulos se editan con un clic.
4. Carga el texto de cada nodo que lo acepta (pegado o desde un archivo), o sube varios archivos a la vez. Cada uno queda **Pendiente** con su tarea **En cola**.
5. **Roadmap** (`/roadmap`): lo que quieres estudiar, de cualquier plantilla, cada uno en su cuaderno (elegido o nuevo). Un material planificado no tiene código: se ve en la sección **🗺️ Roadmap** de su cuaderno y **▶ Empezar** propone un nombre corto (editable), le da su código (`UD-NNN-...`), copia la URL y el autor del roadmap a la ficha del material y abre su estructura. Desde la ficha de un cuaderno, **+ Agregar al roadmap** abre el roadmap con ese cuaderno elegido. La vista **Avance** muestra cuánto llevas de cada material y a qué ritmo. Diseño en `doc/as-to-be/10-roadmap.md`.
6. **Plantillas** (`/plantillas`): las del sistema (Curso de Udemy, Libro, Documentación oficial, Material libre) no se editan; duplícalas o crea una propia («Curso de Platzi»: Módulo › Clase). Una plantilla en uso solo admite niveles nuevos al final y no se puede borrar.
7. **Cola de trabajos** (`/cola`) muestra lo pendiente (en cola, tomado o fallido) y permite cancelarlo o reintentarlo; los completados y cancelados se ven con el filtro de estado. Desde la fase 3 los toma Claude Code (ver abajo).
8. **Revisión** (`/revision`): lo generado queda en borrador hasta que lo apruebas (tal cual o editado) o lo descartas.
9. **Mi cuenta** (`/cuenta`, clic en tu nombre) permite cambiar la contraseña y crear o revocar **tokens de API**.
10. **Notas** (ficha del material): **+ Nueva nota** abre un editor Markdown con vista previa; el primer `# ` es el título y la nota aparece en el submenú «Notas» del material. Se pueden editar (versión nueva) y borrar. Las notas de `notas/*.md` que trae la migración se muestran y editan igual.
11. **Página de un capítulo**: arriba, el tiempo de lectura; abajo, pestañas con el texto, las preguntas guía, el PDF, la transcripción, los laboratorios, las notas y los archivos. Si el capítulo no tiene texto, lo escribes ahí mismo, con imágenes entre párrafos (Ctrl+V) y sin gastar tokens, en blanco o con **📄 Usar el texto original** (el que ya se extrajo del PDF, con sus figuras); los laboratorios también pueden ir sueltos en el curso (`doc/as-to-be/15-escribir-sin-el-modelo.md`). Edita la síntesis y la transcripción (con historial de versiones), escribe notas del capítulo, adjunta archivos y enlaces, y márcalo como leído; la app mide el tiempo de lectura. Diseño en `doc/as-to-be/11-capitulo-recursos-notas-y-edicion.md` y `doc/as-to-be/12-visor-de-avance.md`.
12. **Traducir, sintetizar o resumir**: en la pestaña **Texto** de un capítulo puedes pedir la **traducción**, la **síntesis** o el **resumen** del capítulo: quedan en la cola, los procesas con `/aula-procesar <código>` y cada uno guarda su historial. **⇄ Original y traducción** los muestra en dos editores, párrafo al lado de párrafo.

## Libros en PDF (fase 4)

En un material de la plantilla «Libro», la página del libro (`/cursos/book/<código>/libro`) recibe el PDF. El `worker` extrae el texto, las imágenes y el índice. Si el PDF no trae índice, lo pegas o se lo pides a Claude Code. Al confirmar la estructura, cada capítulo queda en cola para **traducirse** al español con sus preguntas guía, y el libro, para su guía de estudio. Un PDF escaneado (sin texto) no se puede procesar. Diseño en `doc/as-to-be/13-libros-pdf.md`.

## Preguntas y pruebas (fase 6)

1. En **Pruebas › Nueva prueba** (y en la página del libro), **🎯 Preguntas de prueba** deja en cola la generación de preguntas con alternativas de los capítulos que elijas; las escribe Claude Code. Sirven los capítulos procesados y los que escribiste tú.
2. Las apruebas, editas o descartas en **Revisión**. Solo las aprobadas salen en las pruebas.
3. En **Pruebas** (`/cursos/<plantilla>/<código>/pruebas`) armas una prueba rápida o una receta: cantidad, tiempo, capítulos, sorteo y cuándo ver el feedback.
4. **Qué reforzar** muestra tu dominio por capítulo y concepto, y **Calidad del banco**, las preguntas que conviene corregir o retirar.

Diseño en `doc/as-to-be/14-pruebas-y-dominio.md`.

## Procesar la cola con Claude Code (fase 3)

Claude Code procesa los trabajos en cola por **MCP**: el api-gateway expone un servidor MCP en `http://localhost:3000/mcp` (fuera del prefijo `/api`) con las herramientas `aula_listar_pendientes`, `aula_tomar_trabajo`, `aula_leer_texto`, `aula_guardar_artefacto`, `aula_proponer_estructura`, `aula_guardar_preguntas`, `aula_completar_trabajo`, `aula_reportar_error` y `aula_renovar_lease`. La skill `aula-procesar` (en `.claude/skills/`) las usa con las reglas del **catálogo de tareas** (`backend/src/content-service/processing/task-catalog.ts`), que `aula_tomar_trabajo` entrega junto con el texto.

1. En **Mi cuenta › Tokens de API**, crea un token con el permiso «Procesar la cola por MCP» (`jobs:process`). Se muestra una sola vez, junto con el comando para registrarlo:
   ```bash
   claude mcp add --transport http aula-viva http://localhost:3000/mcp --header "Authorization: Bearer aula_..."
   ```
2. Reinicia Claude Code desde `app-doc-curso/` y escribe `/aula-procesar` (o `/aula-procesar UD-002-...`).
3. Cada trabajo pasa a **Tomado** (con un lease de `JOB_LEASE_SECONDS`, 15 minutos por omisión). En un curso, guarda la transcripción formateada y la síntesis en borrador y queda **Completado**; el recurso, **Por revisar**. La síntesis ya se ve como módulo del curso; apruébala o edítala en **Revisión**.

Si Claude Code se cierra a mitad, el lease vence y el trabajo vuelve solo a la cola (al tercer intento queda fallido). Los permisos de un token son `jobs:process` (solo `/mcp`), `content:read` (GET de la API) y `content:write` (el resto de la API). La CLI acepta `AULA_TOKEN` en lugar de `AULA_EMAIL` y `AULA_PASSWORD`. Los tokens se gestionan solo con la sesión del navegador.

## Cómo se lee el contenido

`frontend/scripts/migrar-contenido.ts` recorre la raíz de las notas con los parsers de `frontend/src/content/parse.ts` y aplica las mismas reglas con que antes el frontend armaba el catálogo:

- **Categorías**: cada carpeta `NN-nombre/` con `_index.md` o con algún curso con contenido. El nombre visible sale de la carpeta (`03-IA` → "IA").
- **Cuaderno y material**: cada curso es un material de la plantilla «Curso de Udemy», en un cuaderno propio con su mismo nombre (luego puedes moverlo a otro). Sus datos salen de la fila del `_index.md` de la categoría (título, estado, inicio y repo). Un curso con contenido pero sin fila también entra, con su ID como título.
- **Secciones y capítulos**: `UD-*/secciones/*.md` → nodos `section`; sus enlaces `- [N. Título](../modulos/x.md)` → nodos `chapter`.
- **Síntesis**: `UD-*/modulos/*.md` → artefacto `summary` aprobado del capítulo.
- **Transcripciones**: `UD-*/transcripciones/*.md` → recurso `transcript`, `processed` si el capítulo ya tiene síntesis y `pending` si no.
- **Notas y ficha**: `notas/*.md` → artefactos `note`; `README.md` → artefacto `overview`.
- **Roadmap**: cada fila de `_roadmap.md` → material en el roadmap. Si tiene Avance, se enlaza al material de ese curso; si no, es un material `planned` sin código, en el cuaderno con su mismo título (si no existe, se crea). Una fila que ya existe no se mueve: si la cambiaste de cuaderno en la web, se respeta.

`GET /api/catalog` (content-service, `catalog/catalog.service.ts`) devuelve categorías, cuadernos con sus materiales, plantillas y roadmap; cada material tiene la misma forma que el curso de la fase 1, así que sus páginas no cambiaron. El roadmap se edita desde la app (`/api/roadmap`), con las reglas que antes tenía el plugin de Vite.
