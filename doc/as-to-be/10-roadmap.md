# Roadmap: materiales planificados en cuadernos reales (D9)

> Decisión **D9**, tomada el 2026-12-10. Se implementa en la **fase 2.6**. Parte del modelo de la [D8](09-cuadernos-materiales-y-plantillas.md): un cuaderno es un tema con varios materiales.

## El problema

El roadmap viene de la fase 1, cuando cuaderno y curso eran lo mismo. En la fase 2.5 se mantuvo igual para no perder nada, y quedaron dos cosas forzadas:

| Problema | Por qué pasa |
|---|---|
| **Cuadernos fantasma** | Una fila sin Avance (un curso que aún no empiezas) es un material `planned` sin código. Todo material necesita un cuaderno, así que se crea uno propio con el mismo título, y el catálogo lo oculta. Un curso de AWS planificado no queda en el cuaderno AWS. |
| **Solo Udemy** | El roadmap vive en `/cursos/udemy/roadmap` y solo crea materiales de la plantilla Udemy. No se puede planificar un libro ni una documentación. |
| **Empezar es manual** | Para empezar un curso planificado hay que crearlo aparte («+ Nuevo curso de Udemy») y luego enlazarlo en la columna Avance. El material planificado se borra y se crea otro. |

## La decisión

El roadmap es la lista ordenada de **materiales que quieres estudiar**, de **cualquier plantilla**, cada uno en un **cuaderno real**. Un material planificado es un material más del cuaderno, todavía sin código. Al empezarlo recibe su código y pasa a tener estructura, recursos y páginas.

No cambia el esquema: una fila sigue siendo un material con `roadmap_position`, y sus textos (autor, URL, prioridad, estado del plan, nota) siguen en `materials.metadata.roadmap`.

```mermaid
stateDiagram-v2
    [*] --> Planificado: Agregar al roadmap<br/>(elige plantilla y cuaderno)
    Planificado --> EnCurso: Empezar<br/>(recibe código UD-NNN-...)
    Planificado --> [*]: Quitar del roadmap<br/>(se borra el material)
    EnCurso --> FueraDelRoadmap: Quitar del roadmap<br/>(el material queda)
    FueraDelRoadmap --> EnCurso: Agregar con Avance
    note right of Planificado
        Material sin código, status planned.
        Se ve en su cuaderno, en «Planificados».
    end note
```

## Ciclo de vida

1. **Planificar.** Agregar una fila crea un material `planned` sin código, con la **plantilla** elegida (por omisión, Curso de Udemy), en el **cuaderno** elegido. Si no eliges uno, se crea un cuaderno con el nombre que indiques (o el del material) y la categoría de la fila. El material se ve en la ficha de su cuaderno, en la sección **Planificados**.
2. **Empezar.** `POST /api/materials/:id/start` con el nombre corto asigna el código `<PREFIJO>-NNN-<slug>` de su plantilla, pasa el material a `in_progress` con inicio hoy y deja la fila enlazada (Avance) en estado «en curso». La URL y el autor de la fila completan los campos vacíos de la plantilla (el primer campo `url`, p. ej. `courseUrl`, y `instructor`/`author`). Es el mismo material: conserva su id, su cuaderno y su lugar en el roadmap.
3. **Enlazar un material que ya existe.** Como hasta ahora: la columna Avance acepta el código de cualquier material (de cualquier plantilla). Si la fila tenía un material planificado, ese material se borra.
4. **Quitar del roadmap.** Un material planificado se borra; **su cuaderno queda**, porque es un cuaderno real. Un material con código solo sale del roadmap.

## Reglas

| Tema | Regla |
|---|---|
| Plantilla de la fila | `templateKey`, por omisión `udemy`. Solo cambia mientras el material está planificado; con código, la plantilla es la del material. |
| Cuaderno de la fila | `notebookId` (existente) o `notebookTitle` (crea uno, con la categoría de la fila). Al editar una fila planificada, otro `notebookId` la **mueve**. Con código, el cuaderno se cambia desde «Editar material». |
| Categoría de la fila | Es un dato de la fila (sirve para filtrar). Ya no se escribe en el cuaderno, que puede tener otros materiales; solo se usa al crear un cuaderno nuevo. |
| Duplicados | Igual que antes: no puede haber dos filas con el mismo nombre o la misma URL (409). |
| Empezar | Solo un material sin código (409 si ya lo tiene). Se pide el nombre corto; el campo viene relleno con una sugerencia en forma de slug (hasta 4 palabras, sin tildes ni palabras vacías como «de», «para», «Español») a partir del nombre corto de la fila o, si no hay, del título. Si el servidor lo recibe vacío, usa el nombre corto de la fila. |
| Campos al empezar | `roadmapFieldValues` (`template-rules.ts`) copia la URL y el autor de la fila a los campos vacíos de la plantilla; nunca pisa un valor. La ficha del material usa la misma regla como respaldo, así que un material empezado antes de este cambio también muestra la URL. |
| Cuadernos visibles | Todos, también los vacíos y los que solo tienen materiales planificados. |

## Vista y API

| Cambio | Detalle |
|---|---|
| `RoadmapItemView` | Suma `templateKey`, `notebookId`, `notebookSlug` y `notebookTitle`. `id` sigue siendo el del material. |
| `NotebookView` | Suma `planned`: los materiales sin código del cuaderno (`id`, `title`, `shortTitle`, `templateKey`, `url`, `priority`). `shortTitle` sugiere el nombre corto al empezar. |
| `CourseView` | Suma `fields`: los campos de la plantilla con valor (`label`, `type`, `value`), que la ficha del material muestra (los `url` como enlace). |
| `RoadmapItemDto` | Suma `templateKey`, `notebookId` y `notebookTitle`, opcionales. |
| `POST /api/materials/:id/start` | Nuevo. Cuerpo `{ shortName? }`; responde `{ id, code, notebookId, notebookSlug }`. |
| Ruta | El roadmap pasa a `/roadmap`; `/cursos/<plataforma>/roadmap` redirige. |
| Ficha del cuaderno | Sección **Planificados**, con «Empezar» y «+ Planificar material», que abre el roadmap con el cuaderno ya elegido (`/roadmap?cuaderno=<id>`). |
| Tabla del roadmap | Columnas nuevas: plantilla (ícono) y cuaderno. Filtro por cuaderno. |

## Importación desde `_roadmap.md`

`aula migrar` sigue leyendo `_roadmap.md`, que no sabe de cuadernos:

- Una fila **nueva** sin Avance va al cuaderno con su mismo título si existe; si no, se crea.
- Una fila que ya existe **no se mueve**: si la moviste de cuaderno en la web, la importación respeta ese cambio.
- La plantilla de las filas importadas es `udemy`.

## Datos que ya existen

No hay migración de esquema. Los cuadernos que el catálogo ocultaba (uno por curso planificado) **pasan a verse**. Desde el roadmap o la ficha del cuaderno puedes mover cada material planificado al cuaderno del tema y borrar el cuaderno que quede vacío.
