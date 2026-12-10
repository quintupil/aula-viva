# Visión y conceptos del dominio

## Lenguaje común

| Concepto | Qué es | Ejemplos |
|---|---|---|
| **Cuaderno** (`notebook`) | El tema que quieres aprender. Agrupa materiales de cualquier tipo y tiene dueño (decisión [D8](09-cuadernos-materiales-y-plantillas.md)). | «AWS», «Claude Code», «Arquitectura limpia». |
| **Material** (`material`) | Una fuente de estudio con estructura propia dentro de un cuaderno. Tiene código, estado y un lugar en el roadmap. | Curso de Udemy "Claude Code", libro "Clean Architecture", documentación de NestJS. |
| **Plantilla de material** (`material_template`) | Define un tipo de material: niveles de la estructura, recursos que acepta, trabajos que encola y campos de la ficha. Hay plantillas del sistema y propias. | Curso de Udemy (Sección › Capítulo), Libro (Parte › Capítulo). |
| **Categoría** | Agrupa cuadernos en el menú. Reemplaza a las carpetas `NN-*`. | Frontend, Backend, IA. |
| **Estructura** (`outline_node`) | Árbol del material, con los niveles de su plantilla: secciones y capítulos; partes y capítulos; módulos y páginas. | Sección 3 › Capítulo 12. |
| **Recurso** (`source`) | Contenido crudo que entra a un material. Siempre tiene **estado**. Puede colgar de un nodo de la estructura. | Transcripción del capítulo 12, PDF del libro, snapshot de una página de docs, un `.md`. |
| **Trabajo** (`processing_job`) | Una tarea pendiente sobre un recurso o un cuaderno. Es la cola que leen la skill y el worker. | Formatear y sintetizar la transcripción, extraer la estructura de un PDF, descubrir las páginas de una documentación. |
| **Artefacto** (`artifact`) | Contenido generado (por el agente o por ti), versionado y con estado de revisión. | Transcripción formateada, síntesis, guía de estudio, glosario, mapa mental, nota personal. |
| **Material de práctica** | Artefactos que se practican y miden. | Flashcards (con repetición espaciada), preguntas de prueba e intentos. |
| **Fragmento** (`chunk`) | Trozo de texto con su embedding, para buscar y para que el agente cite. | Párrafo de la página 47 del PDF. |

```mermaid
flowchart LR
    cat["Categoría"] --> nb["Cuaderno<br/>tema"]
    nb --> mat["Material<br/>plantilla + estado"]
    mat --> tree["Estructura<br/>árbol de nodos"]
    mat --> src["Recursos<br/>crudos, con estado"]
    tree -. "un recurso puede<br/>colgar de un nodo" .- src
    src --> job["Trabajos<br/>cola de procesamiento"]
    job --> art["Artefactos<br/>síntesis, guías, notas…"]
    art --> study["Práctica<br/>flashcards, pruebas"]
    src --> chunk["Fragmentos<br/>+ embeddings"]
    art --> chunk
    chunk --> agent["Agente / chat<br/>con citas"]

    classDef c fill:#1168bd,color:#fff,stroke:#0b4884
    classDef f fill:#999,color:#fff,stroke:#6b6b6b
    class cat,nb,mat,tree,src,job,art,study c
    class chunk,agent f
```

En gris, lo que llega en fases posteriores.

## Correspondencia con el modelo actual

| Hoy | Mañana |
|---|---|
| Plataforma (`sources[]` en `content/index.ts`) | Plantilla de material (`udemy`, `book`, `docs`, `free` o una propia) |
| Carpeta de categoría `NN-*` + `_index.md` | `categories` |
| Fila de `_index.md` (título, estado, inicio, repo) | Columnas y `metadata` del material |
| Carpeta de curso `UD-*` | Un cuaderno con un material (el ID `UD-*` queda como `materials.code`) |
| `secciones/NN-*.md` | `outline_nodes` con `kind = section` |
| Enlace `- [N. Título](../modulos/x.md)` | `outline_nodes` con `kind = chapter`, hijo de la sección |
| `modulos/NN.md` (transcripción) | `sources` (`kind = transcript`) + artefacto `formatted_transcript` |
| `modulos/NN_sintesis.md` | Artefacto `summary` (síntesis) del capítulo |
| Bloque `<!-- capitulo:NN -->` en el archivo de sección | Nada: la vista de la sección **concatena** las síntesis de sus capítulos al leer |
| `notas/*.md` | Artefacto `note` del cuaderno (sin nodo) o de un nodo |
| Fila de `_roadmap.md` | Material en estado `planned` (Planificado), con prioridad |
| `parse.ts` + `validar-contenido.ts` | Se mueven al backend como **importador** del canal filesystem |

## Qué se gana

- **Centralización**: todo el conocimiento está en un solo lugar consultable (SQL hoy, búsqueda semántica mañana).
- **Estados visibles**: ves qué capítulos faltan por transcribir, cuáles esperan proceso y cuáles quedaron con error.
- **Reprocesar sin miedo**: el crudo se conserva. Si mejoras la skill, vuelves a encolar.
- **Nuevos tipos de aprendizaje** con el mismo modelo (libros, documentación) sin crear tablas por tipo: cada tipo es una **plantilla de material** (un dato), lo específico va en `metadata` y el procesamiento en las plantillas de tarea.
- **Base para el agente**: con los fragmentos y sus referencias, el chat y las pruebas pueden citar la página o el capítulo de origen.

## Qué se pierde (y cómo compensarlo)

| Se pierde | Compensación |
|---|---|
| Editar notas con cualquier editor y versionarlas con git | Editor Markdown en la web + historial de versiones de artefactos. Opcional: comando `aula exportar` que vuelca todo a `.md` para respaldo en git. |
| Funcionar sin backend | El backend pasa a ser obligatorio. A cambio, el contenido queda protegido de verdad. |
| El hook que valida cada edición de Claude | La validación pasa al importador y a la API (DTOs). La skill nueva escribe por MCP, que valida antes de guardar. |
