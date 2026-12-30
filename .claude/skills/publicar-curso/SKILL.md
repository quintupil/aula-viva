---
name: publicar-curso
description: Mantiene la app web app-doc-curso al día con los cursos. Crea categorías y cursos nuevos (con su temario de secciones y capítulos), procesa las transcripciones pendientes, mantiene el roadmap de cursos por hacer (agregar, editar o quitar cursos de _roadmap.md), actualiza el estado de un curso y valida que las notas respeten el formato que la app sabe mostrar. Úsala cuando el usuario pida agregar, crear o publicar un curso o una categoría en la app, cargar el temario de un curso, actualizar la app con capítulos nuevos, revisar qué falta por procesar o validar el contenido de los cursos, aunque no nombre la skill.
---

# Publicar cursos en la app web

La app (`app-doc-curso/`) **no tiene base de datos de cursos**: al compilar, lee los `.md` de las carpetas de categoría. "Publicar" un curso consiste en dejar sus notas en el formato correcto. Esta skill se trabaja **desde `app-doc-curso/`**, donde vive. Las notas (categorías, `_index.md`, `_roadmap.md`) y el script `.script/nuevo-curso.ps1` están en el directorio padre (`../`, raíz `01-udemy-v1`); las rutas de notas de esta skill son relativas a esa raíz, y los comandos, a `app-doc-curso/`.

Validador (reutiliza los parsers de la app):

```bash
node frontend/scripts/validar-contenido.ts --resumen          # catálogo + problemas
node frontend/scripts/validar-contenido.ts --curso <ID>       # un curso
```

- `ERROR`: la app mostrará mal algo. Corrígelo siempre.
- `AVISO`: inconsistencia menor. Corrígelo si lo causaste tú o si el usuario lo pide.
- `PENDIENTE`: trabajo por hacer, como capítulos del temario sin síntesis o transcripciones sin procesar.

El hook `PostToolUse` de `.claude/settings.json` ejecuta el mismo validador después de cada edición de contenido, y te devuelve los problemas del curso editado.

## 1. Diagnóstico

Empieza siempre con `--resumen` para ver qué categorías y cursos existen y qué está pendiente. Con eso decides cuál de los casos siguientes aplica. Si falta un dato que necesitas (categoría, nombre, URL, número de sección), pregúntalo antes de crear nada.

## 2. Casos

### A. Categoría nueva

1. Usa el siguiente número libre de dos dígitos y un slug en minúsculas: `04-datos`. Respeta los nombres que dé el usuario; por ejemplo, `03-IA` mantiene sus mayúsculas.
2. Crea `../NN-slug/_index.md` con exactamente esta cabecera (la misma que genera `nuevo-curso.ps1`):

   ```markdown
   # Mis cursos de Udemy

   | ID | Curso | Estado | Inicio | Repo |
   |---|---|---|---|---|
   ```

   Sin `_index.md`, la categoría no aparece en la app. Las carpetas de Código y Recursos las crea el script al dar de alta el primer curso.

### B. Curso nuevo

Usa el script, que asigna el ID global `UD-NNN`, crea las carpetas de Notas, Código y Recursos, el README y el workspace, y agrega la fila a los dos `_index.md`:

```powershell
& ..\.script\nuevo-curso.ps1 -Nombre "<slug-o-nombre>" -Titulo "<Título legible>" -Url "<url de Udemy>" `
  -RaizNotas    "C:\Users\garci\Documents\00-doc-local\my-learning\01-udemy-v1\<NN-categoria>" `
  -RaizCodigo   "C:\Workspace\16-github\quintupil\01-udemy-v1\<NN-categoria>" `
  -RaizRecursos "C:\Users\garci\OneDrive\my-learning\01-udemy-v1\<NN-categoria>"
```

- Ejecútalo con la herramienta PowerShell. Nunca sobrescribe y aborta si el curso ya existe.
- **No crees las carpetas de un curso a mano**: perderías el ID único y las filas del índice.
- Sin `-Titulo`, la app muestra el slug como título.
- El script crea `notas/Recursos.md`, que la app muestra como submenú **Notas** del curso, con un ítem por archivo. Si el curso es anterior a este cambio y su `notas/` está vacío, crea a mano `notas/Recursos.md` con un encabezado `# Recursos` (sin sobrescribir nada existente).

### B2. Agregar una nota al submenú

Cuando el usuario pida una nota nueva para un curso (p. ej. «comandos», «glosario»), crea `notas/<nombre>.md` empezando con `# <Título>`. Ese título es el texto del ítem en el menú; sin encabezado, se usa el nombre del archivo. Los ítems se ordenan por prefijo numérico (si lo tienen) y luego alfabéticamente. Las notas son contenido libre del usuario: no reescribas las existentes salvo que lo pida.

### C. Temario (secciones y capítulos planificados)

Este caso es para los archivos `.md`. Para cargar el temario en un material de la app (en la base), usa la skill `cargar-temario`.

Cuando el usuario entregue el temario (por ejemplo, pegado desde Udemy), crea por cada sección `secciones/NN-slug.md`. `NN` es el número de la sección en Udemy, con dos dígitos.

```markdown
# Sección 2: Introducción a JavaScript y la consola

- [8. JavaScript y su historia](../modulos/08-historia-js.md)
- [9. Usos de JavaScript](../modulos/09-usos-js.md)
```

- Cada capítulo lleva el número de Udemy y un nombre de módulo `NN-slug-corto.md`, aunque el módulo todavía no exista. La app lo muestra en gris como "sin síntesis" y el validador lo marca como `PENDIENTE`.
- Cuando más tarde `procesar-capitulo` genere el módulo, reemplaza esa línea (la identifica por `[N. `) con el nombre real del archivo.
- No crees archivos en `modulos/` con contenido inventado. Una síntesis sale siempre de una transcripción.
- Actualiza el bloque `## Índice de secciones` del `README.md` del curso con todas las secciones (formato en `procesar-capitulo`).

### D. Procesar transcripciones pendientes

Las líneas `PENDIENTE ... Transcripción sin síntesis` dicen qué falta. Para cada una, usa la skill **`procesar-capitulo`**, que es la dueña de ese flujo: genera la síntesis, enlaza el capítulo en su sección y actualiza el README. La sección del capítulo suele estar en el temario, en el archivo de `secciones/` que ya lo nombra. Si no figura en ninguna sección, pregúntala.

### E. Cambiar el estado de un curso

Para cambios como "en curso" → "terminado", actualiza la columna **Estado** de la fila del curso en el `_index.md` de su categoría **y** en el `_index.md` de la raíz. Actualiza también la fila **Estado** de la tabla del `README.md` del curso. La app pinta en verde los estados que contienen "termin", "complet" o "finaliz".

### F. Roadmap (cursos por hacer)

`_roadmap.md`, en la raíz de las notas, lista los cursos de Udemy que el usuario quiere hacer o está haciendo. La app lo muestra como tabla en **Udemy › 🗺️ Roadmap** (`/cursos/udemy/roadmap`), con buscador, filtro por estado y enlace al avance. En `npm run dev`, también trae un mantenedor (agregar, editar con ✏️ y eliminar con 🗑️) que escribe el archivo con `app-doc-curso/frontend/scripts/roadmap-plugin.ts`.

```markdown
| Curso | Nombre corto | Autor | URL | Categoría | Prioridad | Estado | Avance | Nota |
|---|---|---|---|---|---|---|---|---|
| Docker y Kubernetes | Docker y K8s | Fernando Herrera | https://www.udemy.com/course/... | 02-backend | alta | pendiente |  | después de NestJS |
```

- **Nombre corto**: se muestra en la columna Curso de la tabla, con el nombre completo (**Curso**) en el tooltip. Opcional; si falta, se muestra el completo.
- Las columnas se leen por el **nombre del encabezado**. Solo **Curso** es obligatorio y no se repite: identifica la fila.
- **Prioridad**: `alta`, `media` o `baja`. **Estado**: `pendiente`, `en curso`, `pausado` o `terminado`.
- **Avance**: el ID de un curso que exista en la app (`UD-002-sh-claude-code-01`). La app enlaza a su ficha y muestra los capítulos con síntesis sobre los planificados.
- **Agregar**: añade una fila al final. Si el usuario da solo la URL, pregúntale el nombre del curso; no lo inventes. No agregues una URL que ya figure (Udemy: mismo `/course/<slug>`).
- **Editar o quitar**: ubica la fila por nombre o URL y cambia solo esa fila.
- No uses `|` dentro de los textos (el parser corta las celdas por `|`, aunque esté escapado): cámbialo por `/` o `-`. No toques el texto que va antes de la tabla.
- **Al empezar un curso del roadmap**: créalo con el caso B (pasa su URL a `-Url`), y en su fila pon **Estado** `en curso` y **Avance** con el ID nuevo. No borres la fila.
- Si cambias las columnas, ajusta `ROADMAP_COLUMNS` y `parseRoadmap` en `parse.ts`; el plugin los reutiliza.

## 3. Contrato de formato (lo que lee `app-doc-curso/frontend/src/content/parse.ts`)

| Archivo | Formato obligatorio |
|---|---|
| `NN-categoria/_index.md` | Tabla `\| [ID](./ID/README.md) \| Título \| Estado \| Inicio \| [código](url) \|` |
| `secciones/NN-*.md` | Primer encabezado `# Sección N: Título`, con `N` igual al prefijo del archivo |
| Enlaces de capítulo | `- [N. Título](../modulos/NN-*.md)`. El título admite un nivel de corchetes: `[6. [Opcional] X]` |
| `modulos/NN-*.md` | Primera línea `[<- Volver a la sección](../secciones/NN-*.md)` y encabezado `# Capítulo N: Título` |
| `README.md` del curso | Bloque `## Índice de secciones` con un enlace `(secciones/NN-*.md)` por sección |
| `notas/*.md` | Formato libre; el primer `# ` es el título del ítem en el submenú «Notas» |
| `_roadmap.md` (raíz) | Tabla `\| Curso \| Nombre corto \| Autor \| URL \| Categoría \| Prioridad \| Estado \| Avance \| Nota \|` (`parseRoadmap`) |

Si un pedido requiere cambiar este formato, avisa: también hay que cambiar `parse.ts` y el validador.

## 4. Verificar y ver el resultado

1. Ejecuta `node frontend/scripts/validar-contenido.ts --curso <ID>` (o `--resumen`) hasta que no queden `ERROR`.
2. Si el servidor de desarrollo de la app está corriendo (`npm run dev` en `app-doc-curso/frontend`), los cambios se ven al recargar. Para una versión compilada, ejecuta `npm run build` en `app-doc-curso/frontend`.
3. No levantes Docker ni el servidor de desarrollo salvo que el usuario lo pida.

## Al finalizar

En 2 a 4 frases, informa qué se creó o actualizó (categoría, curso, secciones, capítulos, estado), el resultado del validador (errores, avisos y pendientes) y qué queda pendiente, por ejemplo transcripciones por procesar.
