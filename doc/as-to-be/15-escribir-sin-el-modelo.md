# 15. Escribir capítulos y laboratorios sin el modelo

Decisión **D14** (2026-12-19). **Estado: iteración 1 implementada; las iteraciones 2 y 3 son propuesta 🔜.**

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

## Pendiente 🔜

- **Iteración 2:**
  - «Usar el texto original»: pasar al capítulo el texto y las imágenes que el worker ya extrajo del PDF, sin modelo.
  - Generar las preguntas de prueba desde el texto escrito a mano. Hoy salen del recurso cargado (`sources`), así que un capítulo sin recurso no puede pedirlas.
- **Iteración 3:** editor visual, si el de Markdown se queda corto.
