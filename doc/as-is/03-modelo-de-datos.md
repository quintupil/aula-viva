# Modelo de datos

El sistema tiene **dos modelos de datos** con orígenes distintos:

1. **Relacional (PostgreSQL)**: solo los usuarios, para el login.
2. **Contenido (archivos `.md`)**: plataformas, categorías, cursos, secciones, capítulos, notas y roadmap. No hay base de datos: el frontend lo arma en memoria al compilar.

## 1. Base de datos PostgreSQL

```mermaid
erDiagram
    users {
        uuid id PK "DEFAULT gen_random_uuid()"
        varchar_254 email UK "NOT NULL, normalizado: trim + minúsculas"
        varchar_100 name "NOT NULL, 2 a 100 caracteres"
        varchar password_hash "NOT NULL, scrypt; select false en TypeORM"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }
```

| Columna | Tipo | Restricciones | Entidad TypeORM |
|---|---|---|---|
| `id` | `uuid` | `PK_users_id`, `DEFAULT gen_random_uuid()` | `@PrimaryGeneratedColumn('uuid') id` |
| `email` | `varchar(254)` | `NOT NULL`, `UQ_users_email` | `email` |
| `name` | `varchar(100)` | `NOT NULL` | `name` |
| `password_hash` | `varchar` | `NOT NULL` | `passwordHash`, `select: false` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | `@CreateDateColumn createdAt` |

**Archivos:** `backend/src/auth-service/users/user.entity.ts` y `backend/src/auth-service/migrations/1764072000000-create-users.ts`.

### Reglas importantes

- **Migraciones manuales**: `synchronize: false`. Cada migración nueva se importa como clase y se registra a mano en `auth-service.module.ts` (`migrations: [...]`); se aplican al arrancar (`migrationsRun: true`). TypeORM guarda el historial en su tabla `migrations`.
- **El hash nunca sale del repositorio**: `password_hash` tiene `select: false` y solo `UsersRepository.findCredentials()` lo pide explícitamente. Fuera de auth-service solo circula `PublicUser`.
- **Correo único sin carrera**: se inserta directamente y se captura el error `23505` (violación de unicidad) para responder **409**, en vez de consultar antes.
- **Rehash transparente**: si `PasswordHasher.needsRehash()` detecta parámetros de scrypt viejos, el login vuelve a hashear y actualiza la fila.

### Objetos que viajan entre servicios (no persistidos)

```mermaid
classDiagram
    direction LR
    class User {
        <<entidad TypeORM>>
        +string id
        +string email
        +string name
        +string passwordHash
        +Date createdAt
    }
    class PublicUser {
        <<contrato>>
        +string id
        +string email
        +string name
        +string createdAt  ISO 8601
    }
    class AuthResult {
        <<contrato>>
        +string accessToken
        +PublicUser user
    }
    class JwtPayload {
        <<token>>
        +string sub  id del usuario
        +number iat
        +number exp
    }
    class RpcErrorPayload {
        <<contrato>>
        +number statusCode
        +string message
    }
    User ..> PublicUser : toPublicUser()
    AuthResult --> PublicUser
    AuthResult ..> JwtPayload : accessToken firma
```

Definidos en `backend/src/contracts/auth.contracts.ts`. `RegisterDto` y `LoginDto` llevan las validaciones de class-validator, que el gateway aplica con `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`).

## 2. Modelo de contenido (archivos `.md`)

### Dónde vive cada cosa en disco

```text
01-udemy-v1/                         ← raíz de las notas (../ de este repo)
├── _roadmap.md                      → Platform.roadmap[]  (tabla)
├── 01-frontend/                     → Category  (nombre visible: "frontend")
│   ├── _index.md                    → filas de Course (ficha: título, estado, inicio, repo)
│   └── UD-002-x/                    → Course (id = nombre de la carpeta)
│       ├── secciones/NN-*.md        → Section   (# Sección N: ...  +  - [N. Título](../modulos/x.md))
│       ├── modulos/NN-*.md          → Module    (# Capítulo N: ...)
│       └── notas/*.md               → Note      (primer "# ")
└── 02-backend/ ...
```

### Diagrama de clases del catálogo

```mermaid
classDiagram
    direction TB
    class Platform {
        +string slug  "udemy"
        +string name
        +Category[] categories
        +RoadmapItem[] roadmap
    }
    class Category {
        +string slug  "01-frontend"
        +string platformSlug
        +string name
        +Course[] courses
    }
    class Course {
        +string id  "UD-002-x"
        +string platformSlug
        +string categorySlug
        +string title
        +string status
        +string startDate
        +string|null repoUrl
        +Section[] sections
        +Module[] modules
        +Note[] notes
    }
    class Section {
        +string slug
        +number number
        +string title
        +Chapter[] chapters
    }
    class Chapter {
        +number number
        +string title
        +string moduleSlug
    }
    class Module {
        +string slug
        +number number
        +string title
        +string markdown
    }
    class Note {
        +string slug
        +number number
        +string title
        +string markdown
    }
    class RoadmapItem {
        +string title  obligatorio, identifica la fila
        +string shortTitle
        +string author
        +string|null url
        +string category
        +string priority  alta|media|baja
        +string status  pendiente|en curso|pausado|terminado
        +string courseId  enlaza a Course.id
        +string note
    }

    Platform "1" *-- "*" Category
    Platform "1" *-- "*" RoadmapItem
    Category "1" *-- "*" Course
    Course "1" *-- "*" Section
    Course "1" *-- "*" Module
    Course "1" *-- "*" Note
    Section "1" *-- "*" Chapter
    Chapter ..> Module : moduleSlug
    RoadmapItem ..> Course : courseId (opcional)
```

| Entidad | Archivo de origen | Parser (`frontend/src/content/parse.ts`) |
|---|---|---|
| Platform | Entrada del arreglo `sources` en `content/index.ts` | — |
| Category | Carpeta `NN-*` con `_index.md` | `categoryName()` |
| Course (ficha) | Fila de la tabla de `_index.md` | `parseIndex()` |
| Section | `secciones/*.md` | `headingTitle(md, 'Sección')`, `parseChapters()` |
| Module (capítulo) | `modulos/*.md` | `headingTitle(md, 'Capítulo')` |
| Note | `notas/*.md` | primer `# ` |
| RoadmapItem | Tabla de `_roadmap.md` | `parseRoadmap()`, columnas en `ROADMAP_COLUMNS` |

Reglas del catálogo:

- Una categoría aparece solo si su carpeta tiene `_index.md`.
- Un curso con contenido pero **sin fila** en el índice también aparece, con su ID como título.
- Todo se ordena por el número del prefijo `NN-` (`leadingNumber()`).
- **El formato de las notas es un contrato**: si cambia, hay que ajustar `parse.ts`. El validador `scripts/validar-contenido.ts` usa esos mismos parsers.
