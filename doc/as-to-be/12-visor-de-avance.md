# Visor de avance del roadmap (D11)

Propuesta del 2026-12-10. **Estado: implementado (D11-a, D11-b y D11-c decididas el 2026-12-10).**

## Qué se pide

1. En la ficha del cuaderno, la sección «Planificados» pasa a llamarse **«Roadmap»** (hecho: «🗺️ Roadmap» y «+ Agregar al roadmap»).
2. La página **Roadmap** (`/roadmap`) deja de ser solo una tabla para editar filas y pasa a ser un **visor de avance**: de un vistazo, cuánto llevas de cada curso, qué sigue y a qué ritmo vas.

## Qué datos de avance existen hoy

| Dato | Dónde está | Qué dice |
|---|---|---|
| Capítulos del temario | `outline_nodes` del nivel que acepta texto (capítulo, en Udemy) | El total. |
| Texto del capítulo | `sources` del nodo y su `status` | Sin texto · cargado (`pending`) · procesando · por revisar (`processed`) · aprobado · con error (`failed`). |
| Síntesis | `artifacts` `summary` vigente | Capítulo **sintetizado**. Es lo que hoy mide la columna «Avance» de la tabla (`progressOf`: síntesis / capítulos del temario). |
| Fechas | `artifacts.created_at`, `sources.created_at` | Cuándo se sintetizó o se cargó cada capítulo: permite medir el ritmo. |
| Estado del material | `materials.status`, `metadata.roadmap` | Pendiente · en curso · pausado · terminado, prioridad, inicio. |

**Lo que no existe:** saber qué capítulos **estudiaste** (viste el video, leíste el capítulo). La app sabe qué procesaste, no qué estudiaste; casi siempre coinciden, pero no siempre (ver D11-a).

**Cuidado con las fechas importadas:** las síntesis que trajo `aula migrar` tienen como fecha el día de la importación, no el día en que las escribiste. El ritmo y la actividad se calculan sin ellas (`generated_by = 'migration'`), y se avisa en el gráfico.

## Propuesta de pantalla

La página tiene dos vistas, con una pestaña arriba: **Avance** (la nueva, por omisión) y **Lista** (la tabla actual, donde se agregan y editan filas). Los filtros (búsqueda, cuaderno, categoría, prioridad) se comparten entre las dos.

```
🗺️ Roadmap                                         [ Avance | Lista ]   [+ Agregar material]
[buscar…] [Cuaderno ▾] [Categoría ▾] [Prioridad ▾]

┌─ En curso ─┐ ┌─ Capítulos sintetizados ─┐ ┌─ Ritmo ──────────┐ ┌─ Terminados ─┐
│     3      │ │ 18 en los últimos 30 días │ │ 4,5 cap./semana  │ │      2       │
│            │ │ ▁▂▅▃▇▄  (12 semanas)      │ │ últimas 4 semanas│ │  de 14       │
└────────────┘ └───────────────────────────┘ └──────────────────┘ └──────────────┘

En curso (3)
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ 🎓 Claude Code: Guía completa                    Claude Code · prioridad alta  [▾]  │
│ ███████████▓▓░░░░░░░░░░░░░░░░░░░░░  12 de 40 capítulos · 30 %                        │
│ Siguiente: 13. Hooks y automatización →    Última actividad: hace 2 días             │
│ A tu ritmo (3 cap./semana): ≈ 10 semanas                                             │
└──────────────────────────────────────────────────────────────────────────────────────┘
 ▸ (al desplegar [▾]) mapa de capítulos, una fila por sección:
   Sección 1 · Introducción      ■ ■ ■ ■ ■
   Sección 2 · Primeros pasos    ■ ■ ■ ■ ▣ ▣ □
   Sección 3 · Hooks             □ □ □ □ □ □ □ □
   ■ sintetizado  ▣ por revisar / en cola  □ sin procesar  ⚠ con error

Pausados (1) · Pendientes (8) · Terminados (2)        ← grupos plegados, mismo formato
```

### Las piezas y por qué cada forma

| Pieza | Forma | Por qué |
|---|---|---|
| Resumen arriba | **Fila de indicadores** (cuatro tarjetas con un número; la de síntesis lleva una barrita de 12 semanas) | Son pocos números titulares: un gráfico de barras para cuatro valores se lee peor. |
| Un curso | **Barra segmentada delgada** + el texto «12 de 40 capítulos · 30 %» al lado | Muestra cómo se reparte un todo (los capítulos) entre etapas. El texto da las cifras, así que la barra no lleva números. Una sola leyenda para toda la página. |
| Etapas de un capítulo | Escala **secuencial de un solo tono** (claro = sin procesar, oscuro = sintetizado) | Las etapas tienen un orden (sin texto → cargado → por revisar → sintetizado): es una magnitud, no categorías. El error no es una etapa: va con el color de estado y un ícono ⚠, nunca solo con color. |
| Mapa de capítulos | **Cuadrícula** de un cuadro por capítulo, una fila por sección, con el mismo tono | Deja ver *dónde* está el avance (qué secciones faltan), no solo cuánto. Al pasar el mouse, el título y la etapa; al hacer clic, abre el capítulo. |
| Ritmo y estimación | Texto: «A tu ritmo: ≈ 10 semanas» | Una estimación con un decimal falso engaña; se redondea a semanas y se dice de qué período sale. |
| Grupos | Por estado del material: en curso, pausados, pendientes, terminados | Es la pregunta habitual: «¿qué tengo abierto?». Dentro de cada grupo, por prioridad y luego por última actividad. |

Accesibilidad: cada barra tiene su texto al lado, y la cuadrícula tiene `aria-label` por capítulo, así que nada depende solo del color. Los colores se validan con el script de la guía de visualización, en claro y en oscuro, antes de implementarlos.

### Cómo se calcula

- **Capítulos:** los nodos del nivel de la plantilla que acepta texto (`levels[].sources`); en Udemy, «capítulo». Así sirve igual para libros y documentación.
- **Etapa de cada capítulo** (la más avanzada): sintetizado (síntesis vigente no descartada) › por revisar (borrador o recurso `processed`) › en cola (`pending` / `processing`) › con error (`failed`) › sin procesar.
- **Avance %:** leídos / capítulos (D11-a). Lo sintetizado se ve como una segunda capa en la barra.
- **Siguiente:** el primer capítulo, en el orden del temario, que no está sintetizado.
- **Ritmo:** capítulos marcados como leídos por semana en las últimas 4 semanas (D11-a). Con menos de 3 lecturas en ese período no se estima: con una sola, la estimación daría cientos de semanas.
- **Fuera del roadmap:** un material empezado que no está en el roadmap no entra en los grupos ni en los indicadores; el visor lo avisa arriba, con su avance, y ofrece «+ Agregar al roadmap» (una fila con Avance = su código).
- **Lectura:** horas de las últimas 4 semanas, con barritas por semana de las últimas 12 (el indicador que reemplazó a «Capítulos sintetizados»).
- **Días:** se agrupan en la zona horaria del navegador (`?tz=`), para que una lectura de noche no caiga en el día siguiente.
- **Última actividad:** la fecha más reciente entre síntesis, notas, adjuntos y textos cargados del material.

### API

Hoy el catálogo trae secciones y síntesis, pero no el estado de cada texto ni las fechas. Se agrega un endpoint de solo lectura que arma todo en una consulta:

| Ruta | Devuelve |
|---|---|
| `GET /api/progress` | Por cada material del roadmap y en curso: totales por etapa, siguiente capítulo, última actividad, síntesis por semana (12 semanas), y el mapa de capítulos (id, número, título, sección, etapa). |

Lo calcula un `ProgressService` en content-service (mensaje `content.progress.get`), con reglas puras en `progress-rules.ts` y pruebas.

## Decisiones

✅ **D11-a (decidida el 2026-12-10): el avance es lo que marcas como leído, y se mide el tiempo de lectura.**

Lo que se implementó:

- En la página de cada capítulo, una barra con un **cronómetro** de la visita, el **tiempo dedicado** al capítulo (todas las visitas) y el botón **«✓ Marcar como leído»**, que guarda la hora en que terminaste (`outline_nodes.read_at`) y cierra la visita. «Desmarcar» quita la marca; el tiempo se conserva.
- La visita empieza **al cargar la página** (`reading_sessions.started_at`). El cronómetro cuenta solo con la pestaña visible y se pausa tras 10 minutos sin mover el mouse, teclear ni desplazarte, para no sumar una pestaña olvidada. Mientras usas el visor del PDF espera 30 minutos, porque lo que haces dentro de él no llega a la página. Guarda el tiempo cada minuto, al ocultar la pestaña y al salir; el servidor no acepta más segundos que el tiempo real desde que se abrió la página, ni que el total baje.
- Un capítulo **sin contenido** (ni texto, ni recurso cargado, ni PDF) no abre visita ni muestra el cronómetro; se puede marcar como leído igual (p. ej. una clase vista en video). Al guardarle un texto, empieza a contar.
- Releer un capítulo ya leído también suma tiempo: el dato es cuánto empeño le pusiste.
- La ficha del curso muestra «N de M capítulos leídos» con un medidor y las horas de lectura; Estructura marca «Leído ✓» y el tiempo de cada capítulo.
- A diferencia de la recomendación de abajo, **aprobar una síntesis no marca el capítulo como leído**: la marca es siempre tuya.

Las opciones que se evaluaron:

| Opción | Qué implica |
|---|---|
| 1. Solo lo procesado (sintetizado) | Funciona hoy, sin cambiar la base. Si estudias un capítulo y no lo procesas, no cuenta. |
| 2. Agregar «✓ Estudiado» por capítulo | Una columna nueva (`outline_nodes.studied_at`), un botón en la página del capítulo y en el mapa. El avance pasa a ser lo estudiado; lo sintetizado se ve como una segunda capa. |
| 3. Las dos, y el avance es lo estudiado | Como la 2, y al aprobar una síntesis el capítulo se marca estudiado solo (se puede desmarcar). |

**Recomendación: 3.** Mide lo que importa (tu estudio), no te obliga a marcar a mano lo que ya procesaste y sigue sirviendo para capítulos que estudias sin procesar.

✅ **D11-b. ¿La tabla actual se mantiene?** **Sí, como vista «Lista»** (`/roadmap?vista=lista`). Es donde se editan prioridad, estado y nota; el visor es para mirar. La búsqueda y los filtros valen para las dos vistas.

✅ **D11-c. ¿Qué se muestra en la ficha del cuaderno?** Antes, su sección «Roadmap» solo listaba los planificados. Decisión: **los mismos renglones del visor**, filtrados por ese cuaderno (en curso con su barra; planificados con «▶ Empezar»), para que el cuaderno muestre su propio avance.

## Iteraciones

| Iteración | Alcance | Migración |
|---|---|---|
| 1. Visor ✅ | `GET /api/progress?tz=` (`ProgressService`, reglas en `progress/progress-rules.ts`), vista «Avance» (`ProgressBoard.tsx`) con indicadores, renglones por estado, barra por etapas, mapa de capítulos y estimación; la tabla pasa a «Lista». | No. |
| 2. Leído y tiempo de lectura ✅ (D11-a) | `read_at`, `reading_sessions`, cronómetro y botón en el capítulo, resumen en la ficha del curso y en Estructura. En el visor, el avance pasa a ser lo leído y el ritmo, horas por semana. | Sí: `ReadingProgress1797300000000`. |
| 3. Cuaderno (D11-c) ✅ | Los renglones del visor en la sección «Roadmap» del cuaderno. | No. |
