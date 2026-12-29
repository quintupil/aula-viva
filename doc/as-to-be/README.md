# aula-viva: arquitectura objetivo (to-be)

> Estado (2026-12-19): **fases 0 a 4 terminadas** (de la 4 queda la iteración 3, opcional) y **fase 6 en curso** (banco de preguntas, pruebas y dominio listos). La fase 5 está pendiente. Decisiones D1 a D5 y D7 a D13 tomadas; D6 (embeddings) sigue abierta (ver [08-plan-de-migracion.md](08-plan-de-migracion.md#decisiones)).
>
> **Esta carpeta describe la aplicación como está hoy** más lo que falta, marcado como propuesta o 🔜. [`../as-is/`](../as-is/README.md) es la aplicación anterior a la fase 1.

## La idea en una frase

Pasar de un **visor de notas de cursos de Udemy** a un **espacio de cuadernos de estudio** al estilo NotebookLM. Cada cuaderno agrupa recursos (transcripciones, PDF, páginas de documentación, archivos `.md`). Un agente los procesa, y la información queda centralizada en la base de datos para generar síntesis, flashcards, pruebas y lo que venga después.

## Índice

| Documento | Qué responde |
|---|---|
| [01-vision-y-conceptos.md](01-vision-y-conceptos.md) | ¿Qué es un cuaderno, un recurso, un trabajo y un material de estudio? ¿Qué cambia respecto de hoy? |
| [02-contexto-y-contenedores.md](02-contexto-y-contenedores.md) | C4 niveles 1 y 2: piezas nuevas (content-service, worker, MCP, almacenamiento de archivos). |
| [03-modelo-de-datos.md](03-modelo-de-datos.md) | Modelo entidad-relación completo y la máquina de estados de cada entidad. |
| [04-componentes.md](04-componentes.md) | C4 nivel 3: módulos de cada servicio, API REST, herramientas MCP y pantallas del frontend. |
| [05-flujos.md](05-flujos.md) | Ingesta por web y por filesystem, procesamiento con la skill de Claude, PDF y documentación por URL. |
| [06-tipos-de-cuaderno.md](06-tipos-de-cuaderno.md) | Cómo se estudia y se documenta cada tipo: curso de Udemy, libro en PDF y documentación oficial. |
| [07-infraestructura.md](07-infraestructura.md) | Docker Compose, volúmenes, variables, conexión de Claude Code y respaldo. |
| [08-plan-de-migracion.md](08-plan-de-migracion.md) | Fases, migración del contenido actual, decisiones abiertas y riesgos. |
| [09-cuadernos-materiales-y-plantillas.md](09-cuadernos-materiales-y-plantillas.md) | Decisión D8: el cuaderno es un tema con varios materiales; cada tipo de material es una plantilla. |
| [10-roadmap.md](10-roadmap.md) | Decisión D9: el roadmap es una lista de materiales planificados de cualquier plantilla, cada uno en un cuaderno real. |
| [11-capitulo-recursos-notas-y-edicion.md](11-capitulo-recursos-notas-y-edicion.md) | D10 (implementado): archivos, enlaces, notas, edición e historial de cada capítulo. |
| [12-visor-de-avance.md](12-visor-de-avance.md) | D11 (implementado): capítulo leído, tiempo de lectura y el roadmap como visor de avance de los cursos. |
| [13-libros-pdf.md](13-libros-pdf.md) | Fase 4, D12 (iteraciones 1 y 2 implementadas): libros en PDF, con worker, estructura desde el índice, traducción de capítulos, guía de estudio y preguntas guía. |
| [14-pruebas-y-dominio.md](14-pruebas-y-dominio.md) | Fase 6, D13 (iteraciones 1 a 3 implementadas): banco de preguntas con alternativas y feedback, pruebas configurables con tiempo y medición del dominio por concepto. |
| [15-escribir-sin-el-modelo.md](15-escribir-sin-el-modelo.md) | D14 (iteraciones 1 y 2 implementadas): escribir capítulos y laboratorios en la web, con imágenes entre párrafos, o partir del texto original del PDF, sin gastar tokens. |
| [16-textos-del-capitulo.md](16-textos-del-capitulo.md) | D15 (implementado): formatear, traducir, sintetizar o resumir un capítulo a pedido, y comparar el original con su traducción en dos editores. |
| [17-tareas.md](17-tareas.md) | D16 (implementado): tablero de tareas con backlog, enlazadas a cuadernos, materiales o capítulos. |

## Resumen de la propuesta

| Tema | Antes (as-is) | Objetivo (to-be) |
|---|---|---|
| Fuente de verdad del contenido | Archivos `.md` en disco, incrustados en el bundle | **PostgreSQL**. El filesystem pasa a ser un **canal de entrada** (y, si se quiere, de exportación). |
| Unidad principal | Curso de Udemy (carpeta `UD-*`) | **Cuaderno** (un tema) con varios **materiales**: cursos, libros, documentación. Cada tipo de material es una **plantilla** que puedes crear o duplicar. |
| Estructura | Carpetas `secciones/` y `modulos/` | **Árbol de nodos** genérico (sección, capítulo, parte, tema, página), editable desde la web. |
| Ingreso de contenido | Solo editando archivos | Web (pegar, subir archivo, URL) **y** filesystem (CLI). Los dos canales usan el mismo caso de uso. |
| Procesamiento | Skill de Claude Code que lee y escribe archivos | Skill que lee y escribe **vía MCP** contra la API; más adelante, un worker con la API de Claude. Siempre a través de una **cola de trabajos con estados**. |
| Estados | No existen | `pendiente → en proceso → procesado → aprobado`, con `error` y reintento. |
| Archivo consolidado de sección | Lo arma un script Python que inserta bloques | **Vista calculada**: se compone al leer, a partir de las síntesis de cada capítulo. |
| Roadmap | `_roadmap.md` editado con un plugin de Vite | Materiales de cualquier plantilla en estado `planificado`, cada uno en su cuaderno; al empezarlos reciben su código. |
| Seguridad del contenido | Visible en el JS para cualquiera | Detrás de la API con sesión. Cada cuaderno tiene dueño. |
| Material de estudio | Solo lectura | Síntesis, guías, glosario, flashcards con repetición espaciada, pruebas y chat con citas (RAG). |

## Principios de diseño

1. **Un solo camino de escritura.** Web, CLI, migración y agente llaman a los mismos casos de uso del `content-service`. Nadie escribe directo en la base de datos. Así las reglas y los estados se cumplen siempre.
2. **Separar el recurso crudo de lo generado.** La transcripción original nunca se pisa. Lo que produce el agente (transcripción formateada, síntesis, flashcards) son **artefactos** versionados que apuntan a su recurso. Se puede reprocesar sin perder nada.
3. **Procesadores intercambiables.** El trabajo dice qué hay que hacer (`task`). Quién lo hace (Claude Code por MCP, un worker con la API de Claude, un extractor de PDF sin LLM) es un detalle que se elige por trabajo.
4. **Humano en el bucle.** Lo generado queda en `borrador` hasta que lo apruebas. Se puede editar a mano.
5. **Trazabilidad.** Cada artefacto sabe de qué recurso, página o URL salió. Es lo que permite, más adelante, citar fuentes en el chat y en las pruebas.
6. **Idempotencia.** Importar dos veces el mismo archivo o URL no duplica: se detecta por ruta de origen o por hash del contenido.
7. **Crecer por fases.** Cada fase deja la app funcionando (ver [08-plan-de-migracion.md](08-plan-de-migracion.md)).
