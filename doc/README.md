# Documentación de arquitectura — aula-viva

Documentación técnica de aula-viva. Casi todos los diagramas están escritos en **Mermaid** dentro de los `.md`, así que se ven directamente en GitHub y en VS Code.

## Estructura

```text
doc/
├── README.md        ← este índice: herramientas y convenciones
├── as-is/           ← la aplicación como está hoy
│   ├── README.md
│   ├── 01-contexto-y-contenedores.md
│   ├── 02-infraestructura.md
│   ├── 03-modelo-de-datos.md
│   ├── 04-componentes.md
│   ├── 05-flujos.md
│   └── img/          imágenes exportadas (draw.io)
└── as-to-be/        ← la arquitectura objetivo (propuesta)
    ├── README.md
    ├── 01-vision-y-conceptos.md
    ├── 02-contexto-y-contenedores.md
    ├── 03-modelo-de-datos.md
    ├── 04-componentes.md
    ├── 05-flujos.md
    ├── 06-tipos-de-cuaderno.md
    ├── 07-infraestructura.md
    ├── 08-plan-de-migracion.md
    ├── 09-cuadernos-materiales-y-plantillas.md
    ├── 10-roadmap.md
    ├── 11-capitulo-recursos-notas-y-edicion.md
    ├── 12-visor-de-avance.md
    └── 13-libros-pdf.md
```

| Carpeta | Qué contiene | Empieza por |
|---|---|---|
| [as-is/](as-is/README.md) | Visor de notas de cursos de Udemy hasta la fase 0: frontend con el contenido en el bundle, backend solo para el login. Los cambios de las fases 1 a 2.6 se resumen al inicio. | [as-is/README.md](as-is/README.md) |
| [as-to-be/](as-to-be/README.md) | Cuadernos de estudio con el contenido en PostgreSQL: cursos de Udemy, libros en PDF, documentación oficial, estados de procesamiento, MCP para Claude Code y material de estudio. | [as-to-be/README.md](as-to-be/README.md) y luego [08-plan-de-migracion.md](as-to-be/08-plan-de-migracion.md) |

## Estado de la implementación

| Fase | Qué se construyó | Fecha | Commit | Detalle |
|---|---|---|---|---|
| 0 | `content-service` vacío, PostgreSQL con pgvector, decisiones D1 a D5 y D7, documentación de arquitectura | 2026-12-09 | `062ec8a` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-0) |
| 1 | Contenido de los cursos en PostgreSQL (`aula migrar`), catálogo por la API, roadmap en la base | 2026-12-09 | `4aa8086` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-1) |
| 2 | Estructura desde la web, temario pegado, transcripciones, cola de trabajos, revisión, `aula importar`, cambio de contraseña | 2026-12-09 | `bc2d40a` (y `bf4018e`: la interfaz dice «cuaderno») | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-2) |
| 2.5 | Cuaderno = tema con varios materiales; plantillas de material como datos (D8) | 2026-12-09 | `5e6015e` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-25), [diseño](as-to-be/09-cuadernos-materiales-y-plantillas.md) |
| 2.6 | Roadmap de materiales de cualquier plantilla en cuadernos reales; «Empezar» (D9) | 2026-12-10 | `bc041b5` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-26), [diseño](as-to-be/10-roadmap.md) |
| 3 | MCP + skill `aula-procesar` | — | — | pendiente |

Lo construido (API y pantallas) está resumido al inicio de [as-to-be/04-componentes.md](as-to-be/04-componentes.md#implementado-hasta-la-fase-26).

Ambas carpetas usan la misma numeración para los mismos temas siempre que se puede (contexto y contenedores, modelo de datos, componentes, flujos), así se comparan lado a lado. A medida que se implementen las fases, lo construido pasa de `as-to-be/` a `as-is/`.

## Herramientas recomendadas para diagramar

### Recomendación: Mermaid + modelo C4

| Criterio | Por qué Mermaid encaja aquí |
|---|---|
| Diagramas como código | Viven junto al código, se versionan con git y se revisan en los PR como cualquier cambio. |
| Cero instalación | GitHub, GitLab, VS Code (extensión *Markdown Preview Mermaid Support*) y Obsidian los renderizan solos. |
| Cubre todo lo que necesita este proyecto | `flowchart` (contexto, contenedores, componentes, infraestructura), `erDiagram` (base de datos), `sequenceDiagram` (flujos), `stateDiagram` (estados), `classDiagram` (modelo de contenido). |
| Tamaño del sistema | Pocos contenedores: no justifica una herramienta pesada. |

Para **organizar** los diagramas, usa el **modelo C4** (Context → Containers → Components → Code). Es la forma más práctica de documentar arquitectura por niveles de zoom: cada nivel responde a una pregunta y a un público distinto. En este proyecto basta con los niveles 1 a 3; el nivel 4 (código) ya lo da el propio código.

> Mermaid tiene una sintaxis `C4Context` nativa, pero aún es experimental y su disposición automática es pobre. Aquí se usa `flowchart` con la notación de C4 (persona, sistema, contenedor, componente) y colores consistentes, que se ve mejor y es más fácil de mantener.

### Alternativas, y cuándo convienen

| Herramienta | Úsala si... | Contras |
|---|---|---|
| **Structurizr DSL** | El sistema crece (más microservicios) y quieres un único modelo C4 del que salgan todas las vistas, sin repetir elementos. Con la arquitectura objetivo empieza a tener sentido. | Requiere Structurizr Lite (Docker) o su servicio para verlo. |
| **PlantUML** (+ C4-PlantUML) | Necesitas UML formal o más control del diseño. | Requiere Java o un servidor para renderizar; GitHub no lo muestra solo. |
| **draw.io / diagrams.net** | Quieres diagramas para presentaciones, con iconos y diseño a mano. Guarda como `.drawio.png` o `.drawio.svg`: se ven en GitHub y siguen siendo editables en draw.io. | Edición manual; los cambios no se revisan bien en un diff. |
| **dbdiagram.io / DBML** | La base de datos crece a muchas tablas y relaciones. | Otra sintaxis más. |
| **Excalidraw** | Bocetos rápidos e informales (pizarra). | No es apto como documentación duradera. |

### Convenciones usadas en estos documentos

| Color | Elemento C4 |
|---|---|
| Azul oscuro | Persona / usuario |
| Azul | Contenedor o componente propio |
| Azul claro con borde punteado | Contenedor nuevo (solo en `as-to-be/`) |
| Gris | Sistema o recurso externo / archivos |
| Verde | Almacén de datos (base de datos, volumen) |

- Las imágenes van en una carpeta `img/` junto al documento que las usa.
- Cuando cambies el código, actualiza el diagrama afectado en el mismo commit.
