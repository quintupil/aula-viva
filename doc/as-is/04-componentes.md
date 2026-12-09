# C4 nivel 3: componentes

Qué hay dentro de cada contenedor. Para este nivel recomiendo **un diagrama por contenedor** (no uno gigante): backend con sus módulos de Nest y frontend con sus capas.

## Backend: api-gateway

```mermaid
flowchart TB
    spa["SPA / proxy de Vite"]

    subgraph gw ["api-gateway  —  ApiGatewayModule"]
        main["<b>main.ts</b><br/>prefijo /api, cookieParser,<br/>ValidationPipe global, CORS"]
        guard["<b>Guard global</b><br/>[@nestjs/authentication]<br/>exige sesión salvo @Public()"]
        cookie["<b>CookieAuth</b><br/>[AuthenticationProvider]<br/>lee cookie access_token"]
        ctrl["<b>AuthController</b><br/>POST /auth/register · login · logout<br/>GET /auth/me"]
        client["<b>AuthClient</b><br/>envoltorio tipado del ClientProxy<br/>timeout 5 s, RPC→HTTP"]
        proxy["<b>ClientProxy AUTH_SERVICE</b><br/>[ClientsModule, Transport.TCP]"]
    end

    contracts["📦 <b>contracts/auth.contracts.ts</b><br/>AuthPatterns, DTOs, PublicUser,<br/>RpcErrorPayload"]
    auth["auth-service :3001"]

    spa -- "HTTP JSON + cookie" --> main
    main --> guard
    guard -- "authenticate()" --> cookie
    cookie -- "verify(token)" --> client
    guard -- "si pasa" --> ctrl
    ctrl -- "register / login" --> client
    client --> proxy
    proxy -- "TCP" --> auth
    ctrl -. usa .-> contracts
    client -. usa .-> contracts

    classDef comp fill:#438dd5,color:#fff,stroke:#2e6295
    classDef ext fill:#999,color:#fff,stroke:#6b6b6b
    class main,guard,cookie,ctrl,client,proxy comp
    class spa,auth,contracts ext
```

| Componente | Archivo | Responsabilidad |
|---|---|---|
| `main.ts` | `api-gateway/main.ts` | Arranque HTTP: prefijo `api`, `cookie-parser`, `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`), CORS con credenciales. |
| `CookieAuth` | `api-gateway/auth/cookie-auth.provider.ts` | Sin cookie → `null` (el guard responde 401). Con cookie → `auth.verify`. Un 401 del servicio pasa a `AuthenticationError`; otros errores (503) se propagan. |
| `AuthController` | `api-gateway/auth/auth.controller.ts` | Rutas HTTP. Fija la cookie (`httpOnly`, `sameSite=lax`, `secure` según `COOKIE_SECURE`, `maxAge` = TTL). Nunca devuelve el token en el cuerpo. |
| `AuthClient` | `api-gateway/auth/auth-client.service.ts` | `send()` con `timeout(5000)`. `RpcErrorPayload` → `HttpException` con el mismo código; timeout o error de conexión → 503; otro → 500. |

### API HTTP pública

| Método y ruta | Pública | Cuerpo | Respuesta |
|---|---|---|---|
| `POST /api/auth/register` | sí | `{ name, email, password }` | `201 { user }` + cookie · `409` correo repetido · `400` validación |
| `POST /api/auth/login` | sí | `{ email, password }` | `200 { user }` + cookie · `401` credenciales |
| `POST /api/auth/logout` | sí | — | `204`, borra la cookie |
| `GET /api/auth/me` | no | — | `200 { user }` · `401` sin sesión · `503` auth-service caído |

## Backend: auth-service

```mermaid
flowchart TB
    gw["api-gateway"]

    subgraph as ["auth-service  —  AuthServiceModule"]
        main2["<b>main.ts</b><br/>createMicroservice<br/>Transport.TCP 0.0.0.0:3001"]
        actrl["<b>AuthController</b><br/>@MessagePattern<br/>auth.register · auth.login · auth.verify"]
        svc["<b>AuthService</b><br/>reglas de negocio:<br/>registro, login, verificación, emisión de JWT"]
        repo["<b>UsersRepository</b><br/>único que toca password_hash<br/>devuelve PublicUser"]
        hasher["<b>PasswordHasher</b><br/>[@nestjs/authentication]<br/>scrypt, needsRehash"]
        jwt["<b>JwtService</b><br/>[@nestjs/jwt]<br/>firma { sub }, expira en TTL"]
        orm["<b>TypeORM Repository&lt;User&gt;</b><br/>+ migraciones al arrancar"]
    end

    db[("PostgreSQL<br/>users")]

    gw -- "TCP" --> main2
    main2 --> actrl
    actrl --> svc
    svc --> repo
    svc --> hasher
    svc --> jwt
    repo --> orm
    orm -- "SQL" --> db

    classDef comp fill:#438dd5,color:#fff,stroke:#2e6295
    classDef ext fill:#999,color:#fff,stroke:#6b6b6b
    classDef store fill:#2e7d32,color:#fff,stroke:#1b5e20
    class main2,actrl,svc,repo,hasher,jwt,orm comp
    class gw ext
    class db store
```

| Patrón de mensaje | Entrada | Salida | Errores (`RpcException`) |
|---|---|---|---|
| `auth.register` | `RegisterDto` | `AuthResult` | `409` correo existente |
| `auth.login` | `LoginDto` | `AuthResult` | `401` correo o contraseña incorrectos (mismo tiempo de respuesta exista o no la cuenta) |
| `auth.verify` | `{ token }` | `PublicUser` | `401` token inválido, expirado o usuario borrado |

## Frontend

```mermaid
flowchart TB
    subgraph spa ["SPA React"]
        mainx["<b>main.tsx</b><br/>AuthProvider + App"]
        router["<b>App.tsx</b><br/>createBrowserRouter"]

        subgraph authl ["auth/"]
            ctx["<b>AuthContext</b><br/>user, sessionError,<br/>login, register, logout"]
            routes["<b>ProtectedRoute / GuestRoute</b>"]
            api["<b>api.ts</b><br/>authApi: fetch /api/auth/*"]
        end

        subgraph pages ["pages/"]
            authp["<b>AuthPages</b><br/>LoginPage, RegisterPage"]
            coursep["<b>CoursePages</b><br/>Home, Platform, Course,<br/>Section, Module, Note"]
            roadp["<b>RoadmapPage</b><br/>tabla, filtros, alta/edición/baja"]
        end

        subgraph comps ["components/"]
            layout["<b>Layout</b><br/>sidebar por plataforma/categoría"]
            md["<b>Markdown</b> + CodeBlock<br/>react-markdown + remark-gfm,<br/>reescribe enlaces relativos"]
            ui["<b>ui</b>, MultiFilter, Tooltip,<br/>SidebarToggle"]
        end

        subgraph content ["content/"]
            catalog["<b>index.ts</b><br/>sources + import.meta.glob<br/>→ Platform[]"]
            parse["<b>parse.ts</b><br/>parsers puros del formato"]
        end
    end

    gw["api-gateway (vía proxy /api)"]
    plugin["roadmap-plugin<br/>/__notas/roadmap"]
    mdfiles[("📁 .md de las notas")]
    validator["scripts/validar-contenido.ts<br/>(CLI / hook)"]

    mainx --> ctx
    mainx --> router
    router --> routes
    routes --> ctx
    routes --> authp
    routes --> layout
    layout --> coursep
    layout --> roadp
    authp --> ctx
    ctx --> api
    api -- "HTTP" --> gw
    coursep --> catalog
    coursep --> md
    roadp --> catalog
    roadp -- "POST/PUT/DELETE" --> plugin
    layout --> catalog
    coursep --> ui
    roadp --> ui
    catalog --> parse
    catalog -. "al compilar" .-> mdfiles
    plugin --> parse
    plugin -- "reescribe" --> mdfiles
    validator --> parse
    validator -- "lee" --> mdfiles

    classDef comp fill:#438dd5,color:#fff,stroke:#2e6295
    classDef ext fill:#999,color:#fff,stroke:#6b6b6b
    class mainx,router,ctx,routes,api,authp,coursep,roadp,layout,md,ui,catalog,parse comp
    class gw,plugin,mdfiles,validator ext
```

Observa que **`parse.ts` es el corazón compartido**: lo usan el catálogo de la app, el plugin del roadmap y el validador. Por eso lo que aprueba el validador es lo que la app muestra.

### Mapa de rutas

```mermaid
flowchart LR
    root["/"] --> guest{{"GuestRoute"}}
    root --> prot{{"ProtectedRoute + Layout"}}
    guest --> login["/login"]
    guest --> reg["/register"]
    prot --> home["/ (HomePage)"]
    prot --> plat["/cursos/:plataformaId"]
    plat --> road["/cursos/:plataformaId/roadmap"]
    plat --> course["/cursos/:plataformaId/:cursoId"]
    course --> sec["…/secciones/:secId"]
    course --> mod["…/modulos/:modId"]
    course --> note["…/notas/:notaId"]
    prot --> legacy["/cursos/:cursoId/*<br/>(redirige, URLs antiguas)"]
    prot --> nf["* (NotFound)"]
```

- `ProtectedRoute`: mientras se consulta `/api/auth/me` muestra un spinner; sin sesión redirige a `/login` recordando la ruta pedida.
- `GuestRoute`: con sesión, saca al usuario de `/login` y `/register` y lo lleva a la ruta recordada.
