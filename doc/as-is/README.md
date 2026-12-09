# aula-viva: arquitectura actual (as-is)

> Describe la aplicación **tal como está hoy**. La propuesta de evolución está en [`../as-to-be/`](../as-to-be/README.md).

| Documento | Qué responde |
|---|---|
| [01-contexto-y-contenedores.md](01-contexto-y-contenedores.md) | ¿Qué es el sistema, quién lo usa y de qué piezas ejecutables se compone? (C4 niveles 1 y 2) |
| [02-infraestructura.md](02-infraestructura.md) | ¿Dónde corre cada pieza, qué puertos y redes usa, qué variables necesita? |
| [03-modelo-de-datos.md](03-modelo-de-datos.md) | ¿Qué se guarda en PostgreSQL y cómo se modela el contenido que sale de los `.md`? |
| [04-componentes.md](04-componentes.md) | ¿Qué hay dentro de cada contenedor? Módulos de Nest y módulos de React (C4 nivel 3) |
| [05-flujos.md](05-flujos.md) | ¿Qué pasa paso a paso en el registro, el login, una petición protegida y la edición del roadmap? |

## El proyecto en 30 segundos

- **Frontend** (React 19 + Vite): muestra los cursos. No pide el contenido a ningún servidor: los `.md` de las carpetas de notas se **incrustan en el bundle al compilar** con `import.meta.glob`.
- **Backend** (NestJS 12): solo se ocupa del **login**. Son dos procesos del mismo proyecto:
  - `api-gateway`: la única puerta HTTP (`/api/auth/*`). Guarda el JWT en una cookie httpOnly.
  - `auth-service`: microservicio TCP que habla con PostgreSQL, hashea contraseñas (scrypt) y firma y valida los JWT.
- **PostgreSQL**: una sola tabla, `users`.
- **Plugin de Vite** (solo en desarrollo): permite editar `_roadmap.md` desde la interfaz.
