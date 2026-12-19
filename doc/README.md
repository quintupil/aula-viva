# Documentación de arquitectura — aula-viva

Documentación técnica de aula-viva. Casi todos los diagramas están escritos en **Mermaid** dentro de los `.md`, así que se ven directamente en GitHub y en VS Code.

## Estructura

```text
doc/
├── README.md        ← este índice: herramientas y convenciones
├── diagrama/        ← diagramas de Excalidraw
├── postman/         ← colección con las rutas de la API
├── as-is/           ← la aplicación antes de la fase 1 (histórico)
│   ├── README.md
│   ├── 01-contexto-y-contenedores.md
│   ├── 02-infraestructura.md
│   ├── 03-modelo-de-datos.md
│   ├── 04-componentes.md
│   ├── 05-flujos.md
│   └── img/          imágenes exportadas (draw.io)
└── as-to-be/        ← la aplicación de hoy y lo que falta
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
    ├── 13-libros-pdf.md
    └── 14-pruebas-y-dominio.md
```

| Carpeta | Qué contiene | Empieza por |
|---|---|---|
| [as-is/](as-is/README.md) | Visor de notas de cursos de Udemy hasta la fase 0: frontend con el contenido en el bundle, backend solo para el login. Es histórico: los cambios posteriores se resumen al inicio. | [as-is/README.md](as-is/README.md) |
| [as-to-be/](as-to-be/README.md) | Cuadernos de estudio con el contenido en PostgreSQL: cursos de Udemy, libros en PDF, documentación oficial, estados de procesamiento, MCP para Claude Code, banco de preguntas y pruebas. Incluye lo construido y lo pendiente. | [as-to-be/README.md](as-to-be/README.md) y luego [01](as-to-be/01-vision-y-conceptos.md), [09](as-to-be/09-cuadernos-materiales-y-plantillas.md) y [03](as-to-be/03-modelo-de-datos.md) |
| [diagrama/](diagrama/modelo-de-datos-contenido.excalidraw) | Diagrama entidad-relación del modelo de datos, en Excalidraw. **No incluye las 7 tablas de la fase 6** (banco de preguntas y pruebas); la versión completa y al día es [03-modelo-de-datos.md](as-to-be/03-modelo-de-datos.md). | Abrirlo en [excalidraw.com](https://excalidraw.com) o con la extensión de Excalidraw para VS Code |
| [postman/](postman/aula-viva.postman_collection.json) | Las rutas de la API y el endpoint MCP, agrupados por tema. Acepta la cookie de sesión o un token de API. | Importarla en Postman y completar `email` y `password` |

## Estado de la implementación

| Fase | Qué se construyó | Fecha | Commit | Detalle |
|---|---|---|---|---|
| 0 | `content-service` vacío, PostgreSQL con pgvector, decisiones D1 a D5 y D7, documentación de arquitectura | 2026-12-09 | `062ec8a` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-0) |
| 1 | Contenido de los cursos en PostgreSQL (`aula migrar`), catálogo por la API, roadmap en la base | 2026-12-09 | `4aa8086` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-1) |
| 2 | Estructura desde la web, temario pegado, transcripciones, cola de trabajos, revisión, `aula importar`, cambio de contraseña | 2026-12-09 | `bc2d40a` (y `bf4018e`: la interfaz dice «cuaderno») | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-2) |
| 2.5 | Cuaderno = tema con varios materiales; plantillas de material como datos (D8) | 2026-12-09 | `5e6015e` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-25), [diseño](as-to-be/09-cuadernos-materiales-y-plantillas.md) |
| 2.6 | Roadmap de materiales de cualquier plantilla en cuadernos reales; «Empezar» (D9) | 2026-12-10 | `bc041b5` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-26), [diseño](as-to-be/10-roadmap.md) |
| 3 | Tokens de API, MCP y skill `aula-procesar` | 2026-12-10 | `66e1e90` | [resultado](as-to-be/08-plan-de-migracion.md#resultado-de-la-fase-3) |
| D10 | Notas, edición con historial, archivos y enlaces de cada capítulo | 2026-12-10 | `fbe1b1e`, `ce0da9f`, `073b5a4` | [diseño y estado](as-to-be/11-capitulo-recursos-notas-y-edicion.md) |
| D11 | Capítulo leído, tiempo de lectura y visor de avance | 2026-12-10 | `57238a4`, `9827866` | [diseño y estado](as-to-be/12-visor-de-avance.md) |
| 4 | Libros en PDF: worker, estructura, traducción, imágenes, guía de estudio y preguntas guía | 2026-12-10 a 2026-12-18 | `ec5136f`, `b76696a`, `b39154b`, `12de549`, `8500d6c` | [diseño y resultado](as-to-be/13-libros-pdf.md) |
| 5 | Documentación oficial por URL | — | — | pendiente |
| 6 | Banco de preguntas, pruebas y dominio. Faltan flashcards, búsqueda semántica y chat | 2026-12-11 a 2026-12-12 | `2bf9c56`, `b3bb991`, `58d05b0`, `9a71006`, `0ac588b`, `4fee075` | [diseño y resultado](as-to-be/14-pruebas-y-dominio.md) |
| D14 | Escribir capítulos y laboratorios en la web, con imágenes o desde el texto original (iteraciones 1 y 2) | 2026-12-19 | — | [diseño y estado](as-to-be/15-escribir-sin-el-modelo.md) |
| D15 | Traducir, sintetizar y resumir a pedido, y comparar el original con la traducción | 2026-12-19 | — | [diseño y estado](as-to-be/16-textos-del-capitulo.md) |

Lo construido (API y pantallas) está resumido al inicio de [as-to-be/04-componentes.md](as-to-be/04-componentes.md#lo-implementado).

Ambas carpetas usan la misma numeración para los mismos temas siempre que se puede (contexto y contenedores, modelo de datos, componentes, flujos), así se comparan lado a lado. Lo construido se documenta en `as-to-be/`, en el documento de su tema; `as-is/` queda como referencia de cómo era antes.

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
