# Flujos principales (diagramas de secuencia)

## Registro

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA React
    participant V as Vite (proxy)
    participant GW as api-gateway
    participant AS as auth-service
    participant DB as PostgreSQL

    U->>SPA: Completa nombre, correo y contraseña
    SPA->>V: POST /api/auth/register
    V->>GW: POST /api/auth/register
    GW->>GW: ValidationPipe (RegisterDto: trim, email en minúsculas, largo)
    alt Datos inválidos
        GW-->>SPA: 400 { message: [...] }
    end
    GW->>AS: TCP auth.register
    AS->>AS: PasswordHasher.hash (scrypt)
    AS->>DB: INSERT INTO users
    alt Correo repetido (23505)
        DB-->>AS: unique_violation
        AS-->>GW: RpcException { 409 }
        GW-->>SPA: 409 Ya existe una cuenta con ese correo
    else OK
        DB-->>AS: fila creada
        AS->>AS: JwtService.sign({ sub: id })
        AS-->>GW: { accessToken, user }
        GW-->>SPA: 201 { user } + Set-Cookie access_token (httpOnly)
        SPA->>SPA: AuthContext.user = user → navega a /
    end
```

## Login

```mermaid
sequenceDiagram
    autonumber
    participant SPA as SPA React
    participant GW as api-gateway
    participant AS as auth-service
    participant DB as PostgreSQL

    SPA->>GW: POST /api/auth/login { email, password }
    GW->>AS: TCP auth.login
    AS->>DB: SELECT ... , password_hash WHERE email = ?
    DB-->>AS: fila o nada
    AS->>AS: verify(password, hash ó hash ficticio)
    Note right of AS: Con o sin cuenta tarda lo mismo:<br/>no revela qué correos existen
    alt Inválido
        AS-->>GW: RpcException { 401 }
        GW-->>SPA: 401 Correo o contraseña incorrectos
    else Válido
        opt needsRehash
            AS->>DB: UPDATE users SET password_hash
        end
        AS-->>GW: { accessToken, user }
        GW-->>SPA: 200 { user } + Set-Cookie access_token
    end
```

## Petición protegida (al cargar la app: `GET /api/auth/me`)

Toda ruta del gateway sin `@Public()` sigue este camino.

```mermaid
sequenceDiagram
    autonumber
    participant SPA as SPA (AuthProvider)
    participant G as Guard global
    participant CA as CookieAuth
    participant AC as AuthClient
    participant AS as auth-service
    participant DB as PostgreSQL

    SPA->>G: GET /api/auth/me (cookie access_token)
    G->>CA: authenticate(context)
    alt Sin cookie
        CA-->>G: null
        G-->>SPA: 401 → ProtectedRoute redirige a /login
    else Con cookie
        CA->>AC: verify(token)
        AC->>AS: TCP auth.verify (timeout 5 s)
        alt auth-service no responde
            AC-->>CA: ServiceUnavailableException
            CA-->>SPA: 503 → AuthContext.sessionError
        else Responde
            AS->>AS: jwt.verifyAsync(token)
            AS->>DB: SELECT users WHERE id = sub
            alt Token inválido/expirado o usuario borrado
                AS-->>AC: RpcException { 401 }
                AC-->>CA: HttpException 401
                CA-->>G: AuthenticationError
                G-->>SPA: 401
            else OK
                AS-->>AC: PublicUser
                AC-->>CA: user
                CA-->>G: { user }
                G->>G: AuthController.me(@CurrentUser)
                G-->>SPA: 200 { user }
            end
        end
    end
```

## Logout

```mermaid
sequenceDiagram
    participant SPA as SPA
    participant GW as api-gateway
    SPA->>GW: POST /api/auth/logout
    GW-->>SPA: 204 + borra cookie access_token
    SPA->>SPA: AuthContext.user = null
    Note over SPA,GW: El JWT no se revoca en el servidor:<br/>sigue siendo válido hasta su expiración si alguien lo copió.
```

## Edición del roadmap (solo `npm run dev`)

```mermaid
sequenceDiagram
    autonumber
    participant R as RoadmapPage
    participant P as roadmap-plugin (Vite)
    participant GW as api-gateway
    participant FS as _roadmap.md

    R->>P: POST/PUT/DELETE /__notas/roadmap (JSON + cookie)
    P->>P: ¿Origin = Host? ¿Content-Type JSON?
    P->>GW: GET /api/auth/me (reenvía la cookie)
    alt Sin sesión válida
        GW-->>P: 401
        P-->>R: 401
    else Sesión OK
        GW-->>P: 200 { user }
        P->>FS: leer + parseRoadmap()
        P->>P: validateRoadmapRow (límites, estado, prioridad, título único)
        P->>FS: reescribir la tabla completa (conserva el texto alrededor)
        P-->>R: 200
        FS-->>R: Vite detecta el cambio y recarga el catálogo
    end
```

## Del `.md` a la pantalla (tiempo de compilación)

```mermaid
flowchart LR
    md["📁 .md de las notas"] -- "import.meta.glob<br/>eager, ?raw" --> idx["content/index.ts<br/>sources[]"]
    idx -- "parseIndex, headingTitle,<br/>parseChapters, parseRoadmap" --> cat["Catálogo en memoria<br/>Platform → Category → Course"]
    cat --> bundle["Bundle JS"]
    bundle --> pages["CoursePages / RoadmapPage"]
    pages --> mdc["Markdown.tsx<br/>enlaces relativos → rutas de la app"]
    md -. "en dev: watcher de Vite<br/>(watchNotesPlugin)" .-> idx
```
