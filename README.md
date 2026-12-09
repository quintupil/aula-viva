# app-doc-curso

Aplicación web para navegar por mis cursos de Udemy. Tiene login, un menú por categoría y la lectura de secciones y capítulos. El contenido se lee **directamente** de los `.md` de las carpetas de categoría (`01-frontend/`, `02-backend/`, `03-IA/`, ...), sin duplicarlo.

## Arquitectura

```
Navegador ── React + Vite (:5173) ──/api (proxy)──▶ api-gateway (Nest HTTP, :3000)
                                                        │ TCP (ClientProxy)
                                                        ▼
                                                  auth-service (Nest TCP, :3001) ──▶ PostgreSQL (:5432)
.md de los cursos ──(import.meta.glob al compilar)──▶ bundle del frontend
```

| Pieza | Qué hace |
|---|---|
| `frontend/` | React 19, Tailwind 4, react-router 8 y react-markdown. Lee los `.md` con `import.meta.glob` (`src/content/`). |
| `backend/src/api-gateway` | Única entrada HTTP: `/api/auth/register`, `/login`, `/logout` y `/me`. Guarda el JWT en una cookie httpOnly y valida cada petición enviándole `auth.verify` al auth-service. |
| `backend/src/auth-service` | Microservicio TCP con usuarios (TypeORM + Postgres), hash scrypt (`PasswordHasher`) y firma de JWT. Las migraciones se aplican al arrancar. |
| `backend/src/contracts` | Patrones de mensaje, tipos y DTOs compartidos por los dos servicios. |

El backend es un solo proyecto Nest con dos puntos de entrada. Docker construye una imagen por servicio a partir del mismo `Dockerfile`, eligiendo el servicio con `ARG APP`.

> El contenido de los cursos va dentro del bundle estático. El login protege la interfaz, pero no oculta los `.md` a quien inspeccione el JS. Es suficiente para uso personal.

## Puesta en marcha

Requisitos: Docker Desktop y Node 24 o superior.

```bash
cp .env.example .env            # completa JWT_SECRET (openssl rand -base64 32) y POSTGRES_PASSWORD
docker compose up -d --build    # postgres + auth-service + api-gateway
cd frontend && npm install && npm run dev   # http://localhost:5173
```

La primera vez, crea una cuenta en `/register`.

### Backend sin Docker (solo Postgres en Docker)

```bash
docker compose up -d postgres
cd backend && npm install
npm run dev:build        # terminal 1: compila en modo watch
npm run dev:auth         # terminal 2
npm run dev:gateway      # terminal 3
```

Los servicios leen `../.env`. Ojo: si los contenedores también están corriendo, los puertos 3000 y 3001 quedan ocupados.

## Comandos

| Dónde | Comando | Para qué |
|---|---|---|
| `backend/` | `npm run build` / `npm test` / `npm run lint` | Compilar, ejecutar las pruebas (Vitest) y el lint (oxlint) |
| `backend/` | `npx vitest run src/auth-service/auth.service.spec.ts` | Una sola prueba |
| `frontend/` | `npm run dev` / `npm run build` / `npm run lint` | Servidor de desarrollo, build de producción y lint |
| raíz | `docker compose logs -f api-gateway auth-service` | Ver los logs de los servicios |
| raíz | `docker compose down` (`-v` borra también la base de datos) | Detener todo |

## Cómo se lee el contenido

`frontend/src/content/index.ts` construye el catálogo con estas fuentes:

- **Categorías**: cada carpeta `NN-nombre/` que tiene un `_index.md`. El nombre visible sale de la carpeta (`03-IA` → "IA").
- **Ficha del curso**: la fila del `_index.md` de la categoría (título, estado, inicio y enlace al repo).
- **Secciones**: `UD-*/secciones/*.md`. El título sale de `# Sección N: ...` y los capítulos de los enlaces `- [N. Título](../modulos/x.md)`.
- **Capítulos**: `UD-*/modulos/*.md`, renderizados como Markdown. Los enlaces relativos (`../secciones/...`, `../README.md`) se convierten en rutas de la app.

En desarrollo, Vite recarga la página al crear o editar un `.md`. Para producción, recompila el frontend (`npm run build`).
