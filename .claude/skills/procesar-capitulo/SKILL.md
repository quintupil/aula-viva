---
name: procesar-capitulo
description: Transforma la transcripción cruda de un capítulo de curso (en inglés o español) en un archivo de síntesis en español dentro de modulos/, y actualiza el índice de su sección en secciones/ y el índice general en README.md. Úsalo cuando el usuario pida procesar, formatear o sintetizar un capítulo/módulo de un curso indicando su número (y opcionalmente la sección), o mencione archivos con el patrón transcripciones/NN*.md, modulos/NN*.md o secciones/NN*.md — incluso si no dice explícitamente "usa la skill".
---

# Procesar capítulo de curso

Convierte la transcripción cruda de un capítulo en una síntesis de estudio en español y la enlaza en el índice de su sección.

## Estructura del curso

Cada curso vive en una carpeta de Notas (creada por `nuevo-curso.ps1`) con:

- `transcripciones/{NN}-*.md` — transcripción cruda del capítulo. **La crea el usuario** pegando el texto (puede estar en inglés o en español). **Nunca se modifica**: es el archivo fuente, se mantiene intacto como archivo.
- `modulos/{NN}-*.md` — síntesis del capítulo, **siempre en español** aunque la transcripción esté en inglés. La crea/sobrescribe esta skill.
- `secciones/{NN}-*.md` — índice de la sección: **solo enlaces** a los capítulos de esa sección (nunca el contenido completo embebido). **Ya existe de antemano**, creado por el usuario con al menos el nombre de archivo correcto; esta skill le agrega/actualiza la entrada del capítulo.
- `README.md` (raíz del curso) — ya existe (lo crea `nuevo-curso.ps1`). Esta skill mantiene ahí un bloque `## Índice de secciones` con enlaces a todos los archivos de `secciones/`.

## Entrada esperada

El usuario indica:
- **curso**: el curso al que pertenece el capítulo (ID como `UD-002-...`, o su nombre).
- **numero_cap**: número del capítulo.
- **numero_sec**: número de la sección a la que pertenece.

Si falta alguno, pregúntalo antes de tocar nada; no asumas ni adivines. El curso puede deducirse si en la conversación ya se está trabajando con uno, o si solo un curso tiene esa transcripción.

## Ubicar el curso

Claude Code se abre desde `app-doc-curso/`, no desde la carpeta del curso. Las notas están en el directorio padre (`../`, raíz `01-udemy-v1`). Localiza la carpeta con Glob `[0-9][0-9]-*/UD-*/` (categoría/curso), usando esa raíz como `path`, y busca el ID o el nombre indicado. **Todas las rutas siguientes** (`transcripciones/`, `modulos/`, `secciones/`, `README.md`) son relativas a esa carpeta, p. ej. `../03-IA/UD-002-sh-claude-code-01/transcripciones/`.

## Ubicar los archivos reales

Usa Glob dentro de la carpeta del curso. Nunca asumas el nombre exacto: el número es el prefijo y el resto es libre.

- Transcripción: `transcripciones/{numero_cap}-*.md`. Si hay cero o más de una coincidencia, avisa y pide que aclare — **no la generes si no existe**.
- Sección: `secciones/{numero_sec}-*.md`. Si no existe ningún archivo con ese prefijo, **detente y avisa** — no crees el archivo de sección, se asume que ya debe existir con al menos el nombre base.

## Pasos

### 1. Leer y entender la transcripción

Lee `transcripciones/{numero_cap}-*.md` completa. Detecta su idioma (inglés o español) — lo necesitas para el paso siguiente, pero **no modifiques este archivo en ningún caso**, ni para corregir forma ni para traducir: queda intacto como fuente.

### 2. Generar la síntesis del capítulo en `modulos/`

Crea/sobrescribe `modulos/{numero_cap}-{mismo-slug-descriptivo-que-la-transcripción}.md` con una síntesis estructurada **siempre en español**, independientemente del idioma original:

```markdown
[<- Volver a la sección](../secciones/{nombre-real-del-archivo-de-sección}.md)

# Capítulo {numero_cap}: {Título}

[{numero_cap}. {Título de la clase en Udemy}]({URL de la clase en Udemy})

## Conceptos clave
- **{Concepto}**: {definición breve, 1-2 líneas}
- **{Concepto}**: {definición breve, 1-2 líneas}

## Desarrollo
{explicación estructurada de las ideas principales del capítulo, con subtítulos ## si hace falta}

## Ejemplos / casos prácticos
{si el capítulo tuvo ejemplos de código o casos relevantes}

## Puntos a recordar
- {idea accionable o memorable}
- {idea accionable o memorable}
```

Reglas:
- La primera línea es el enlace de vuelta al archivo de la sección a la que pertenece el capítulo (el `secciones/{numero_sec}-*.md` ubicado antes, con su nombre real), nunca al `README.md`.
- **Enlace a Udemy**: si la transcripción trae un enlace a la clase (una línea `[Título](https://...udemy.com/...)`, normalmente al inicio), cópialo debajo del `# Capítulo`, con la URL intacta y el texto con el prefijo `{numero_cap}. ` (agrégalo si falta). Si la transcripción no tiene enlace, omite esa línea; nunca inventes una URL.
- Si la transcripción está en inglés, traduce y sintetiza directamente a español — no dejes fragmentos en inglés salvo términos técnicos que normalmente no se traducen (nombres de APIs, comandos, palabras clave de código).
- Prioriza precisión y densidad conceptual sobre extensión: debe permitir repasar el capítulo sin releer la transcripción completa.
- Nunca inventes contenido que no esté en la transcripción original.
- El título del capítulo: inférelo del contenido; si no hay pista clara, usa `Capítulo {numero_cap}`.

### 3. Actualizar el índice de la sección en `secciones/`

Abre `secciones/{numero_sec}-*.md` (ubicado antes) y asegúrate de que tenga una línea que enlace a este capítulo, con el formato:

```markdown
- [{numero_cap}. {Título del capítulo}](../modulos/{nombre-real-del-archivo}.md)
```

Reglas de integración (idempotente):
- Si ya existe una línea para `numero_cap` (identifícala por el patrón `[{numero_cap}. `), **reemplázala** en vez de duplicarla.
- Si no existe, insértala **ordenada por número de capítulo** entre las demás líneas de enlace.
- No toques nada del archivo fuera de la lista de enlaces (p. ej. un título o introducción de la sección al inicio).
- Si el archivo de sección está vacío o recién creado por el usuario sin contenido, agrégale primero un encabezado `# Sección {numero_sec}: {título}` (infierelo si es posible, si no usa algo genérico) antes de la lista.

### 4. Actualizar el índice general en `README.md`

Abre `README.md` en la raíz del curso y asegúrate de que tenga un bloque `## Índice de secciones` con un enlace a **todos** los archivos de `secciones/` presentes (no solo el que acabas de tocar — recorre la carpeta con Glob):

```markdown
## Índice de secciones

- [Sección {numero_sec}: {título}](secciones/{archivo}.md)
- [Sección {otro_numero}: {título}](secciones/{archivo}.md)
```

- El "título" de cada sección se toma del encabezado `# Sección N: ...` dentro de su propio archivo si existe; si no, usa el nombre del archivo.
- Lista ordenada por número de sección.
- Si el bloque `## Índice de secciones` no existe en `README.md`, créalo al final del archivo. Si ya existe, actualízalo completo sin duplicar entradas y sin tocar el resto del README (la tabla de metadatos, objetivos, etc. que ya trae la plantilla de `nuevo-curso.ps1`).

### 5. Validar el formato para la app web

La app `app-doc-curso` muestra estas notas y depende de los formatos anteriores. Desde `app-doc-curso/`, ejecuta su validador para el curso (`{ID}` es el nombre de la carpeta del curso, p. ej. `UD-002-sh-claude-code-01`):

```bash
node frontend/scripts/validar-contenido.ts --curso {ID}
```

Corrige cualquier `ERROR`. Los `PENDIENTE` (capítulos del temario aún sin síntesis) son normales.

## Al finalizar

Reporta en 2-3 frases: el archivo de síntesis creado/actualizado en `modulos/`, la línea agregada/actualizada en `secciones/` (con su número de capítulo), y si se actualizó el índice de `README.md`.
