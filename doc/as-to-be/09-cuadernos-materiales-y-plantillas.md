# Cuadernos, materiales y plantillas (decisión D8)

Decidido el 2026-12-09. Se implementa en la **fase 2.5**, antes de la fase 3, porque las herramientas MCP y la skill `aula-procesar` dependen de este modelo.

## El problema

Hasta la fase 2, un **cuaderno** era a la vez el tema y el material concreto: tenía un tipo (`udemy`, `book`, `docs`, `free`), un código `UD-*` y una sola estructura. No se podía armar un cuaderno «AWS» con un curso de Udemy, un libro en PDF y la documentación oficial. Tampoco se podía agregar un tipo de material nuevo sin tocar el código.

## El modelo

Tres conceptos en lugar de uno:

| Concepto | Qué es | Ejemplo |
|---|---|---|
| **Cuaderno** (`notebook`) | El **tema** que quieres aprender. Agrupa materiales de cualquier tipo. Lo transversal (resumen del cuaderno, flashcards, chat con citas) se calcula sobre todos sus materiales. | «AWS», «Claude Code», «Arquitectura limpia». |
| **Material** (`material`) | Una fuente de estudio **con estructura propia**: un curso, un libro, una documentación. Tiene código, estado, fechas y su lugar en el roadmap. Pertenece a un cuaderno y se puede mover a otro. | Curso de Udemy `UD-003-saa-c03`, libro `LB-001-aws-in-action`. |
| **Plantilla de material** (`material_template`) | Define **cómo es** un tipo de material: sus niveles de estructura, qué recursos acepta cada nivel, qué trabajos se encolan, qué campos tiene la ficha y el prefijo del código. Es un dato, no código. | «Curso de Udemy»: Sección › Capítulo, una transcripción por capítulo, campo «URL del curso». |

```mermaid
flowchart LR
    cat["Categoría<br/>(carpeta del menú)"] --> nb["Cuaderno<br/>tema: «AWS»"]
    nb --> m1["Material<br/>Curso de Udemy"]
    nb --> m2["Material<br/>Libro PDF"]
    nb --> m3["Material<br/>Documentación"]
    tpl["Plantilla de material<br/>niveles · recursos · trabajos · campos"] -. "define" .-> m1
    tpl -. "define" .-> m2
    tpl -. "define" .-> m3
    m1 --> tree["Estructura → recursos → artefactos<br/>(igual que antes)"]
    nb --> cross["Artefactos del cuaderno<br/>resumen, flashcards, chat"]
```

- La **categoría** se mantiene como carpeta del menú: IA › cuaderno «Claude Code» › sus materiales.
- Todo lo que antes colgaba del cuaderno (estructura, recursos, trabajos, artefactos) ahora cuelga del **material**. Un artefacto puede colgar del material o, si es transversal, del cuaderno (exactamente uno de los dos).
- No hay que confundir dos clases de plantillas. La **plantilla de material** define la estructura. La **plantilla de tarea** (catálogo de tareas, fase 3) define cómo se procesa: el prompt y el formato de salida. La plantilla de material dice *qué* trabajos encolar en cada nivel, y el catálogo de tareas dice *cómo* hacerlos.

## La plantilla de material

```jsonc
{
  "key": "udemy",                 // único por dueño; va en la URL: /cursos/udemy/UD-003-…
  "name": "Curso de Udemy",
  "description": "Secciones y capítulos, con una transcripción por capítulo.",
  "icon": "🎓",
  "codePrefix": "UD",             // código: UD-003-<nombre-corto>
  "outlineImport": "udemy",       // parser del temario pegado; null si no tiene
  "levels": [
    { "kind": "section", "label": "Sección", "plural": "Secciones", "numbered": true },
    {
      "kind": "chapter", "label": "Capítulo", "plural": "Capítulos", "numbered": true,
      "sources": ["transcript"],             // recursos que acepta un nodo de este nivel
      "tasks": ["format_and_summarize"]      // tarea que se encola al cargar uno (la primera)
    }
  ],
  "fields": [
    { "key": "courseUrl", "label": "URL del curso en Udemy", "type": "url" },
    { "key": "instructor", "label": "Instructor", "type": "text" }
  ]
}
```

| Parte | Regla |
|---|---|
| `levels` | Orden de arriba hacia abajo, entre 1 y 4 niveles. `kind` es un identificador (`[a-z][a-z0-9_]*`), único dentro de la plantilla. Un nodo puede colgar de un nodo de **cualquier nivel anterior** o de la raíz (así caben los capítulos sueltos). |
| `sources` y `tasks` | Solo los nodos de un nivel con `sources` aceptan recursos. Al cargar uno se encola la primera de sus `tasks` (hay un solo trabajo activo por recurso; las demás quedan para cuando haya cadenas de tareas). Sin `tasks`, el recurso queda guardado sin trabajo. |
| `fields` | Campos de la ficha del material, guardados en `materials.metadata`. Tipos: `text`, `url`, `number`, `date`. El `content-service` valida tipos y obligatorios, y rechaza claves desconocidas. Las claves internas de la migración (`statusText`, `startDateText`, `roadmap`) están reservadas. |
| `outlineImport` | Nombre de un parser del `content-service` (hoy solo `udemy`, el del temario pegado). Una plantilla nueva puede reutilizarlo si su estructura es de dos niveles numerados. |

**Plantillas del sistema** (`owner_id` nulo, de solo lectura): `udemy` (Curso de Udemy), `book` (Libro: Parte › Capítulo), `docs` (Documentación: Sección › Página) y `free` (Material libre: Tema). Se crean en la migración.

**Plantillas propias**: se crean desde cero o **duplicando** otra, por ejemplo «Curso de Platzi» (Módulo › Clase) o «Workshop» (Día › Sesión › Ejercicio). Para no romper materiales existentes, una plantilla **en uso** no puede quitar ni renombrar los `kind` de sus niveles ni cambiar su prefijo. Sí puede cambiar etiquetas, descripción, ícono, campos y `tasks`, y agregar niveles al final. Una plantilla en uso no se puede borrar.

El material guarda una referencia a su plantilla (`template_id`), no una copia: si cambias la etiqueta «Capítulo» por «Clase», cambia en todos sus materiales. La plantilla de un material no se cambia después de crearlo.

## Tablas

```mermaid
erDiagram
    categories |o--o{ notebooks : "agrupa"
    notebooks ||--o{ materials : "contiene"
    material_templates ||--o{ materials : "define"
    materials ||--o{ outline_nodes : "estructura"
    materials ||--o{ sources : "contiene"
    materials ||--o{ processing_jobs : "encola"
    materials |o--o{ artifacts : "material de"
    notebooks |o--o{ artifacts : "transversal"

    notebooks {
        uuid id PK
        uuid owner_id FK
        uuid category_id FK
        varchar slug UK "por dueño; va en /cuadernos/:slug"
        varchar title
        text description
        int position
        jsonb metadata
    }
    material_templates {
        uuid id PK
        uuid owner_id FK "null: plantilla del sistema"
        varchar key UK "por dueño"
        varchar name
        text description
        varchar icon
        varchar code_prefix
        varchar outline_import "null o udemy"
        jsonb levels
        jsonb fields
        int position
    }
    materials {
        uuid id PK
        uuid owner_id FK "copia del dueño del cuaderno"
        uuid notebook_id FK
        uuid template_id FK
        varchar code UK "por dueño; ej. UD-003-saa-c03"
        varchar title
        varchar short_title
        text description
        varchar status "planned, in_progress, paused, completed, archived"
        varchar priority
        date started_at
        varchar repo_url
        jsonb metadata "campos de la plantilla + textos de la migración"
        int roadmap_position
        int position "orden dentro del cuaderno"
    }
```

- `outline_nodes`, `sources` y `processing_jobs` cambian `notebook_id` por `material_id`. `artifacts` tiene `material_id` y `notebook_id`, ambos opcionales, con un `CHECK` que exige exactamente uno.
- `outline_nodes.kind` deja de tener un `CHECK` fijo: lo valida el `content-service` contra los niveles de la plantilla.
- Mover un material a otro cuaderno es cambiar una sola columna (`materials.notebook_id`), porque nada más guarda el cuaderno.
- `materials.owner_id` duplica el dueño del cuaderno para que el código sea único por dueño y las consultas de aislamiento no necesiten un join. Un material solo se mueve entre cuadernos del mismo dueño.

## Cómo se ve en la interfaz

| Pantalla | Cambio |
|---|---|
| Inicio y menú | Categoría › cuaderno › materiales (con el ícono de su plantilla). |
| `/cuadernos/:slug` (nueva) | Ficha del cuaderno: descripción y sus materiales, con «+ Agregar material» (eliges la plantilla). |
| `/cursos/:plantilla/:código` | La ficha del material, como antes. Las rutas existentes siguen funcionando porque la plantilla `udemy` conserva su clave. |
| Formulario de material | Los campos salen de la plantilla. Se puede crear el cuaderno en el mismo formulario. «+ Nuevo curso de Udemy» abre este formulario con la plantilla `udemy`. |
| Estructura y transcripciones | Las etiquetas salen de los niveles («Sección», «Capítulo», «Clase»…). El temario pegado aparece solo si la plantilla tiene `outlineImport`. |
| `/plantillas` (nueva) | Lista de plantillas. Permite duplicar una y editar niveles y campos según las reglas de arriba. |
| Roadmap | Cada fila es un material, de cualquier plantilla, en un cuaderno real; uno planificado no tiene código hasta que lo empiezas. Ver [10-roadmap.md](10-roadmap.md) (D9). |

## Migración de los datos

Cada cuaderno existente se convierte en **un cuaderno con un solo material** y conserva su `id`. El material recibe ese mismo `id`, así que las filas hijas no cambian de valor: solo se renombra la columna. El contenido, los códigos y las rutas quedan iguales. Después, desde la web, puedes crear el cuaderno «AWS» y mover a él los materiales que correspondan.
