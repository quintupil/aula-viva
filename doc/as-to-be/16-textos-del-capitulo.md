# 16. Formatear, traducir, sintetizar y resumir a pedido

Decisión **D15** (2026-12-19). **Estado: implementada.** El texto formateado se agregó el 2026-12-29.

## Qué se pide

- Desde la pestaña **Texto**, pasar el texto del capítulo por el modelo para **formatearlo, traducirlo, sintetizarlo o resumirlo**.
- Con el patrón de siempre: la web lo deja en la cola y Claude Code lo procesa con `/aula-procesar`.
- Ver los cuatro textos, cada uno con su historial.
- Ver el original y la traducción como **dos editores en paralelo**, con los párrafos calzados.

## Decisiones

| # | Decisión | Por qué |
|---|---|---|
| D15-a | Cada texto es un tipo de artefacto propio: `formatted_text`, `translation`, `synthesis` y `digest`. | El historial va por capítulo y tipo. No tocan `summary`, que es el texto del capítulo que adapta la persona. |
| D15-b | La persona elige desde qué texto se hace: el del capítulo, el formateado o el original. La web sugiere uno. | Traducir una síntesis, o resumir lo ya resumido, da un resultado pobre. |
| D15-c | El sistema numera los párrafos y el modelo devuelve cada uno con su número. | Calzarlos después, por parecido, falla. Así el calce es exacto y se detecta lo que falta. |
| D15-d | El código, las imágenes solas y las marcas de página sueltas los copia el sistema. | Ahorra tokens y no se pueden perder ni alterar. |
| D15-e | Una traducción a medias no se muestra ni se puede aprobar. | Mientras tanto sigue a la vista la versión anterior. |
| D15-f | Lo que se guarda en la comparación queda aprobado, en una versión nueva de cada lado que cambió. | Igual que en el resto de la app (D14-d). |

El **texto formateado** es el mismo texto, en su idioma: puntuación corregida, párrafos y sin muletillas ni repeticiones, sin resumir. No es `formatted_transcript`, que hace `format_and_summarize` al procesar una transcripción y se ve en la pestaña Transcripción.

Síntesis y resumen son distintos: la **síntesis** reorganiza el capítulo por conceptos, para repasar; el **resumen** son 150 a 400 palabras en prosa.

## Pedir un texto

- `GET /api/nodes/:id/texts`: los cuatro textos, su trabajo en la cola, las bases disponibles y la sugerida.
- `POST /api/nodes/:id/texts/:kind` con `{ "from": "text" | "formatted" | "original" }` (opcional) encola `format_text`, `translate_text`, `synthesize_text` o `digest_text`. Hay uno activo por tipo y capítulo (409).
- La base `text` es el texto del capítulo **aprobado**. `formatted` es el texto formateado **aprobado**; no sirve para volver a formatear (400). `original` es el recurso cargado; si viene de un PDF, pasa por `originalToMarkdown` (D14).
- Base sugerida: para formatear, el original (sin él, el texto del capítulo). Para los demás, el texto formateado si está aprobado. Sin él, para traducir, el texto del capítulo. Para sintetizar y resumir, el texto del capítulo, salvo que mida menos de la mitad del original.
- El trabajo no lleva `source_id`, así que el recurso no cambia de estado. `payload` guarda `from` y `artifactId` (una versión fija) o `sourceId`.

## Traducción párrafo por párrafo

**Idioma de destino:** sale del texto elegido (`translationTarget`). Si está en español, se traduce al inglés; si no, al español. `aula_tomar_trabajo` entrega las instrucciones para ese idioma (`translateTextTemplate`). 🔜 Elegir otros idiomas.

Las reglas son puras y están en `studio/translation-rules.ts`, con pruebas.

1. `splitBlocks` divide el texto en bloques: párrafos, títulos, listas, tablas, código.
2. El agente recibe cada bloque por traducir con su marca, `[¶12]`, y devuelve cada uno con la misma.
3. `aula_guardar_artefacto` suma los párrafos por número, así que el orden y las repeticiones no importan. Rechaza marcas que no existen, repetidas o vacías, y un párrafo que perdió su imagen. Responde qué falta.
4. `aula_completar_trabajo` exige que estén todos.

`artifacts.content_json` guarda `{ base, segments }` mientras se traduce y `{ base, rows }` al terminar. `base` dice de qué versión salió. Cada fila es `[bloques del original, bloques de la traducción]`.

## Comparar

- `GET /api/nodes/:id/comparison` entrega las filas. `PUT` guarda lo editado; si alguno de los textos cambió entretanto, responde 409.
- Si se edita uno de los textos por separado, las filas se recalculan (`realign`) y los párrafos del original que cambiaron después de traducir quedan marcados.
- Si el texto del capítulo ya es otro (menos de la mitad de los párrafos iguales), se compara con la versión que se tradujo, de solo lectura.
- El original de un PDF o de una transcripción es de solo lectura. Para editarlo, pásalo antes al capítulo con «Usar el texto original» y pide la traducción desde ahí.
- **Traducciones anteriores a D15:** si el texto del capítulo es la traducción completa del PDF, también se puede comparar, sin gastar tokens. Como no tiene marcas, `alignByShape` calza los párrafos por su forma, y la pantalla avisa que alguno puede quedar corrido.

- **Traducción hecha desde el texto formateado:** se compara con él, y lo que se edita a la izquierda se guarda como versión nueva del formateado, no del texto del capítulo.

## Interfaz

- `ChapterTexts.tsx`: selector dentro de la pestaña Texto (`?texto=formateado|traduccion|sintesis|resumen|comparar`). Mientras algo está en la cola, se actualiza cada 15 s.
- `CompareTexts.tsx`: una fila por párrafo, dos columnas (apiladas en el teléfono). Se edita con doble clic o con ✎ y se guarda todo junto; lo pendiente queda en el navegador.
- `ChapterArtifactCard.tsx`: leer, editar e historial de un texto. Antes estaba dentro de `ChapterWorkspace.tsx`.
- Los borradores también aparecen en **Revisión**.

## Límites

- «¿Está en español?» se estima por las palabras más comunes; decide el idioma de destino de la traducción, que la web muestra antes de pedirla.
- Hay una sola traducción vigente por capítulo: pedirla hacia el otro idioma crea una versión nueva, y la anterior queda en el historial.
- Las preguntas de prueba siguen saliendo del recurso o del texto del capítulo, no de estos textos.
