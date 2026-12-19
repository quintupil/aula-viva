# aula-viva: arquitectura anterior a la fase 1 (as-is)

> **Documento histórico.** Describe la aplicación **hasta la fase 0**. Cómo es hoy está en [`../as-to-be/`](../as-to-be/README.md).
>
> **Cambios de la fase 1 (2026-12-09) que estos documentos todavía no reflejan:**
> - El contenido ya no se lee de los `.md` con `import.meta.glob`: está en el esquema `content` y el frontend lo pide a `GET /api/catalog`. Los `.md` se cargan con `frontend/scripts/migrar-contenido.ts`.
> - El roadmap se edita con `POST/PUT/DELETE /api/roadmap` (content-service); se quitaron `roadmapPlugin` y `watchNotesPlugin`.
> - `users` pasó del esquema `public` al esquema `auth`.
>
> **Cambios posteriores (fases 2, 2.5 y 2.6, 2026-12-09 y 2026-12-10):**
> - Fase 2: edición desde la web (estructura, temario pegado, transcripciones), tabla `processing_jobs` con cola y estados, revisión de borradores, `aula importar` y cambio de contraseña.
> - Fase 2.5 (D8): el cuaderno es un tema que agrupa **materiales** (curso de Udemy, libro, documentación…); cada tipo es una **plantilla** guardada en `material_templates`. La estructura, los recursos y los trabajos cuelgan del material.
> - Fase 2.6 (D9): el roadmap es una lista de materiales de cualquier plantilla en cuadernos reales, en `/roadmap`; un material planificado recibe su código al empezarlo.
> - Después: tokens de API y MCP (fase 3), el capítulo como espacio de trabajo (D10), visor de avance (D11), libros en PDF con un worker (fase 4) y banco de preguntas con pruebas (fase 6).
>
> El detalle está en los resultados de cada fase en [08-plan-de-migracion.md](../as-to-be/08-plan-de-migracion.md), la API y las pantallas construidas en [as-to-be/04-componentes.md](../as-to-be/04-componentes.md#lo-implementado), y el modelo vigente en [as-to-be/03-modelo-de-datos.md](../as-to-be/03-modelo-de-datos.md), [as-to-be/09-cuadernos-materiales-y-plantillas.md](../as-to-be/09-cuadernos-materiales-y-plantillas.md) y [as-to-be/10-roadmap.md](../as-to-be/10-roadmap.md).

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
