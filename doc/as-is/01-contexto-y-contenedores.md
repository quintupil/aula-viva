# C4 nivel 1 y 2: contexto y contenedores

## Nivel 1 — Diagrama de contexto

Quién usa el sistema y con qué se relaciona por fuera.

```mermaid
flowchart TB
    user["👤 <b>Estudiante</b><br/>[Persona]<br/>Lee sus notas de cursos y<br/>mantiene su roadmap"]
    claude["🤖 <b>Claude Code + skills</b><br/>[Sistema externo]<br/>Genera y valida las notas<br/>(procesar-capitulo, publicar-curso)"]

    subgraph sys [" "]
        app["<b>aula-viva</b><br/>[Sistema de software]<br/>Navegador de cursos con login"]
    end

    notes[("📁 <b>Notas de cursos</b><br/>[Sistema de archivos]<br/>../NN-categoria/UD-*/..., _roadmap.md")]

    user -- "Inicia sesión y navega<br/>[HTTPS / navegador]" --> app
    app -- "Lee al compilar los .md<br/>y escribe _roadmap.md en dev" --> notes
    claude -- "Crea y edita los .md" --> notes
    claude -. "Valida el formato con<br/>validar-contenido.ts" .-> app

    classDef person fill:#08427b,color:#fff,stroke:#052e56
    classDef system fill:#1168bd,color:#fff,stroke:#0b4884
    classDef external fill:#999,color:#fff,stroke:#6b6b6b
    class user person
    class app system
    class claude,notes external
    style sys fill:none,stroke:none
```

Ideas clave:

- La app **no tiene contenido propio**: el contenido son los `.md` del directorio padre (`01-udemy-v1`).
- El validador (`frontend/scripts/validar-contenido.ts`) reutiliza los parsers de la app, así que lo que aprueba es exactamente lo que la app sabe mostrar. Un hook `PostToolUse` de la raíz lo ejecuta tras cada edición de Claude.

## Nivel 2 — Diagrama de contenedores

Cada "contenedor" C4 es algo que se ejecuta o almacena datos por separado (no confundir con contenedor Docker, aunque aquí casi coinciden).

```mermaid
flowchart TB
    user["👤 <b>Estudiante</b><br/>[Persona]"]

    subgraph browser ["Navegador"]
        spa["<b>SPA React</b><br/>[React 19, react-router 8, Tailwind 4]<br/>Catálogo, lectura de capítulos,<br/>roadmap, login y registro"]
    end

    subgraph host ["Máquina de desarrollo (Node 24)"]
        vite["<b>Servidor Vite</b><br/>[Vite 8, solo en dev]<br/>Sirve la SPA, proxy /api,<br/>plugin /__notas/roadmap"]
        notes[("📁 <b>Notas .md</b><br/>[Archivos]<br/>_index.md, secciones/, modulos/,<br/>notas/, _roadmap.md")]
    end

    subgraph docker ["Docker Compose: app-doc-curso"]
        gw["<b>api-gateway</b><br/>[NestJS 12, HTTP :3000]<br/>Única entrada pública.<br/>Cookie httpOnly + guard global"]
        auth["<b>auth-service</b><br/>[NestJS 12, microservicio TCP :3001]<br/>Usuarios, scrypt, JWT"]
        content["<b>content-service</b><br/>[NestJS 12, microservicio TCP :3002]<br/>Esqueleto (fase 0):<br/>esquema content + health"]
        db[("<b>PostgreSQL 17 + pgvector</b><br/>[Base de datos :5432]<br/>public.users · esquema content")]
    end

    user --> spa
    spa -- "GET página y bundle<br/>[HTTP :5173]" --> vite
    spa -- "/api/auth/*  [JSON, cookie]" --> vite
    spa -- "/__notas/roadmap  [JSON]" --> vite
    vite -- "proxy /api<br/>[HTTP]" --> gw
    vite -- "import.meta.glob<br/>(al compilar)" --> notes
    vite -- "escribe _roadmap.md" --> notes
    vite -. "verifica sesión<br/>GET /api/auth/me" .-> gw
    gw -- "auth.register / login / verify<br/>[TCP, ClientProxy]" --> auth
    gw -- "content.health<br/>[TCP, ClientProxy]" --> content
    auth -- "TypeORM<br/>[SQL]" --> db
    content -- "TypeORM<br/>[SQL]" --> db

    classDef person fill:#08427b,color:#fff,stroke:#052e56
    classDef container fill:#1168bd,color:#fff,stroke:#0b4884
    classDef external fill:#999,color:#fff,stroke:#6b6b6b
    classDef store fill:#2e7d32,color:#fff,stroke:#1b5e20
    class user person
    class spa,vite,gw,auth,content container
    class notes external
    class db store
```

| Contenedor | Tecnología | Responsabilidad | Código |
|---|---|---|---|
| SPA React | React 19, react-router 8, react-markdown, Tailwind 4 | Interfaz completa. El catálogo de cursos va **dentro del bundle**. | `frontend/src/` |
| Servidor Vite | Vite 8 + plugins propios | En dev: sirve la SPA, reenvía `/api` al gateway (mismo origen para la cookie), vigila los `.md` y expone el mantenedor del roadmap. | `frontend/vite.config.ts`, `frontend/scripts/roadmap-plugin.ts` |
| api-gateway | NestJS 12 (HTTP, Express) | Valida DTOs, maneja la cookie de sesión, exige sesión en toda ruta salvo `@Public()`, traduce errores RPC a HTTP (`sendRpc`). Expone `/api/health` y `/api/ready`. | `backend/src/api-gateway/` |
| auth-service | NestJS 12 (microservicio TCP) | Registro, login, verificación de tokens. Único que toca la tabla `users` y el hash. | `backend/src/auth-service/` |
| content-service | NestJS 12 (microservicio TCP) | **Esqueleto de la fase 0**: crea el esquema `content`, corre sus migraciones (habilita `vector`) y responde `content.health`. Crecerá con cuadernos, recursos y la cola de trabajos (ver `../as-to-be/`). | `backend/src/content-service/` |
| PostgreSQL | pgvector/pgvector:pg17 | Persiste los usuarios (`public.users`). El esquema `content` está creado y vacío. | `docker-compose.yml`, migraciones |
| Contratos | TypeScript compartido | Patrones de mensaje, DTOs, `PublicUser`, `RpcErrorPayload`. No es un contenedor: es código que comparten los servicios (`auth.contracts.ts`, `content.contracts.ts`, `health.contracts.ts`). | `backend/src/contracts/` |

## Decisiones de arquitectura relevantes

| Decisión | Motivo | Consecuencia |
|---|---|---|
| El contenido se incrusta en el bundle (`import.meta.glob`) | No hace falta backend de contenido; las notas siguen siendo archivos editables. | El login protege la **interfaz**, no los datos: quien inspeccione el JS ve los `.md`. Contenido nuevo en producción exige recompilar. |
| Gateway + microservicio TCP en vez de un monolito | Separar la superficie pública (HTTP) de la lógica con acceso a datos. auth-service no publica puertos. | Si auth-service cae, el gateway responde **503**, no 401. Cada petición protegida hace un viaje TCP extra (`auth.verify`). |
| JWT en cookie httpOnly, validado en auth-service en cada petición | El JS del navegador no puede robar el token; si se borra el usuario, la sesión deja de valer al instante. | No hay *logout* del lado del servidor: el token vale hasta que expira (`SESSION_TTL_SECONDS`), aunque se borre la cookie. |
| Un solo proyecto Nest con dos puntos de entrada | Un build, contratos compartidos sin publicar paquetes. | El `Dockerfile` construye la misma imagen y elige el servicio con `ARG APP`. |
| Roadmap editable solo en dev (plugin de Vite) | Escribir en el disco local sin montar otro servicio. | En un build de producción el roadmap es de solo lectura. |
