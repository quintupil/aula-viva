# 15. Escribir capítulos y laboratorios sin el modelo

Decisión **D14** (2026-12-19). **Estado: iteraciones 1 y 2 implementadas; la iteración 3 es propuesta 🔜.**

## Qué se pide

- Agregar los capítulos que faltan **sin gastar tokens**: que el contenido no tenga que pasar por el modelo para llegar a la base.
- Un editor que acepte texto e **imágenes entre párrafos**.
- Documentar **laboratorios** con texto e imágenes, dentro de un capítulo o sueltos en el curso.

El modelo queda como opción, capítulo por capítulo: la cola y Revisión siguen igual.

## Decisiones

| # | Decisión | Por qué |
|---|---|---|
| D14-a | El editor es Markdown con botones y vista previa al lado, no un editor visual. | Todo el contenido ya es Markdown. Un editor visual puede alterar el formato de los textos que existen. |
| D14-b | Un laboratorio es un artefacto `lab` que funciona como una nota: varios por capítulo o por material, cada uno con su slug. | El tipo `lab` ya existía sin uso. Se reutilizan `NoteService` y sus pantallas. |
| D14-c | Las imágenes son adjuntos del capítulo o del material, y el texto las enlaza. | Ya tienen dueño, límite de tamaño, limpieza y respaldo (D10-c). |
| D14-d | Lo que escribe la persona queda aprobado al guardar. | Revisión es para lo que genera el modelo. |
| D14-e | El texto original se ordena con reglas fijas y se abre en el editor sin guardarlo. | No gasta tokens, y la persona decide qué queda. |
| D14-f | Las preguntas de un capítulo escrito a mano salen de una versión fija de su texto. | Si se edita mientras el agente trabaja, las partes que faltan por leer no cambian. |

## Implementación de la iteración 1

### Capítulos

- El catálogo entrega `blanks`: los nodos que aceptan texto y aún no tienen síntesis. Por eso esos capítulos también tienen página (`/modulos/:slug`), y «Anterior» y «Siguiente» pasan por ellos.
- Se llega desde **Estructura** («✍️ Escribir» en la fila, o «✍️ Agregar y escribir» al crearlo), desde la página de la sección o desde el índice del curso.
- Guarda con `PUT /api/nodes/:id/artifacts/summary`, que ya aceptaba crear la primera versión.
- Si el capítulo tiene un trabajo en cola, después de guardar se ofrece **Sacar de la cola** (`POST /api/sources/:id/discard`). Se puede volver a poner con «Reprocesar», en Estructura.

### Editor (`MarkdownEditor.tsx`)

Lo usan los capítulos, las notas y los laboratorios.

- **Imágenes:** se pegan con Ctrl+V, se arrastran o se eligen. Se suben con `POST …/attachments` y quedan donde estaba el cursor como `![…](/api/attachments/<id>/download?inline=1)`. Acepta PNG, JPG, GIF, WebP y AVIF. Si lo pegado trae también texto (Word, Excel), gana el texto.
- **Quitar una imagen:** debajo del texto hay una miniatura de cada una, con «✕ Quitar» (Ctrl+Z la devuelve). Al guardar o cancelar se borran del servidor las que se subieron en esa edición y ningún texto guardado usa. Una imagen que ya estaba guardada sigue en el historial del texto, así que su archivo no se borra solo.
- **Borrador:** se guarda en `localStorage` (`aula:borrador:<clave>`, `studio/drafts.ts`) mientras se escribe, y solo se borra al guardar o al descartar. Al volver a la página, el editor se abre con él. Si el texto guardado cambió después, lo avisa. Es de ese navegador: no se ve desde otro equipo.
- **Vistas:** Escribir, Dividido (por omisión desde 1280 px de ancho) y Vista previa, más pantalla completa.

### Laboratorios

- Rutas: `POST /api/materials/:id/labs`, `PUT` y `DELETE …/labs/:slug`, y lo mismo en `/api/nodes/:id/labs`. Usan los mensajes de las notas con `kind: 'lab'`.
- Parten con una guía: objetivo, pasos, resultado y problemas.
- La migración `1798200000000-labs` extiende a `lab` los índices y el CHECK que permitían varias notas por capítulo.
- Ninguna tarea de la cola puede generar `note` ni `lab` (`assertOutputKind`).

### Imágenes en uso

`AttachmentView.embedded` indica si algún texto del material muestra el archivo, en su versión vigente o en el historial. En **Archivos y enlaces**, esas imágenes van en un desplegable aparte, y quitarlas pide confirmar con un aviso.

Si la limpieza al guardar o cancelar falla, o se cierra la página sin hacer ninguna de las dos, la imagen queda en la lista normal de archivos del capítulo o del material.

## Implementación de la iteración 2

### Usar el texto original

Un capítulo sin texto pero con un recurso cargado muestra **📄 Usar el texto original** junto a «✍️ Escribir capítulo». Sirve aunque el recurso esté descartado, que es como se saca un capítulo de la cola.

- `GET /api/nodes/:id/original` entrega el texto en Markdown y no guarda nada. El editor se abre con él (propiedad `start`); cancelar lo descarta.
- El texto de un PDF (el que trae marcas `[p. 47]`) pasa por `originalToMarkdown` (`studio/original-rules.ts`, reglas puras con pruebas):
  - une las líneas en párrafos, también de una página a la siguiente, y deshace los cortes de palabra;
  - quita los encabezados de página y el título del capítulo;
  - reconoce títulos, listas, código y pies de figura por la forma de las líneas;
  - pone cada imagen sobre su pie si la página tiene tantas figuras como imágenes; si no, al final de la página;
  - conserva las marcas de página, que sirven para ubicarse en el libro y para las referencias de las preguntas.
- Una transcripción se entrega tal cual.

Límites: el texto queda en el idioma del libro. Las tablas salen como texto corrido, el código pierde la sangría (el worker no la guarda) y algún título puede quedar mal reconocido. El editor lo advierte.

Desde 30 000 caracteres, la vista previa del editor espera una pausa al escribir: un capítulo de libro llega a 130 000.

### Reemplazar por el original

Un capítulo que ya tiene texto muestra **📄 Reemplazar por el original** junto a «Editar» (2026-12-20). Abre el mismo texto en el editor y nada cambia hasta guardar.

- Guarda con `PUT /api/nodes/:id/artifacts/summary` y `fromOriginal: true`: crea una versión nueva con `generated_by = 'original'`, que el historial muestra como «texto original». La anterior queda en el historial y se puede restaurar.
- Con un borrador pendiente el botón está bloqueado y la API responde 409 (`originalSaveError`): guardar lo aprobaría sin querer.
- Su borrador del navegador es aparte del de «Editar».
- El original en sí (`sources.raw_text`) no tiene historial: volver a cargarlo lo pisa.

### Preguntas desde el texto escrito

- `POST /api/materials/:id/questions/generate` usa el recurso del capítulo si está procesado. Si no lo está o no existe, usa su texto aprobado (`summary`).
- En ese caso el trabajo `generate_quiz` no lleva `source_id`: guarda la versión en `payload.artifactId`, y `jobText` (`processing.service.ts`) la entrega al agente, también por partes. El recurso no cambia de estado.
- Hay un solo `generate_quiz` activo por capítulo. Sin recurso no actúa el índice único, así que se bloquea el nodo al encolar; «Reintentar», en la cola, responde 409 si ya hay otro.
- El recuadro «🎯 Preguntas de prueba» también está en **Pruebas › Nueva prueba**, para todos los materiales. Antes solo estaba en la página del libro.

Generar las preguntas sí usa el modelo. Es opcional y se pide capítulo por capítulo.

## Pendiente 🔜

- **Iteración 3:** editor visual, si el de Markdown se queda corto.
