# 14. Pruebas y dominio del tema (fase 6)

Propuesta del 2026-12-11. **Estado: decisiones D13-a a D13-g aprobadas el 2026-12-11 (la recomendación de cada una); iteraciones 1 y 2 cumplidas el 2026-12-11 (ver [iteración 1](#implementación-de-la-iteración-1) e [iteración 2](#implementación-de-la-iteración-2)); iteración 3 cumplida el 2026-12-12 (ver [estadística de dominio](#estadística-de-dominio-adelanto-de-la-iteración-3)).** Las tablas tal como quedaron están en [03](03-modelo-de-datos.md#estudio-fase-6).

Reemplaza el borrador de `quiz_questions` y `quiz_attempts` de [03 § Fases futuras](03-modelo-de-datos.md#fases-futuras-) y baja a tablas la idea de «material de práctica» de [01](01-vision-y-conceptos.md). Las flashcards (`flashcards`, `review_logs`) y el RAG (`chunks`) siguen como estaban en 03: este documento trata solo las pruebas.

## Qué se pide

- Generar **todas las pruebas que haga falta** para aprender un tema, no una prueba fija por capítulo.
- Preguntas con **alternativas** que el sistema corrige al responder.
- **Feedback** en las dos direcciones:
  - si te equivocas, qué repasar (capítulo y páginas);
  - si aciertas, un complemento que agregue algo.
- **Configuración que pueda crecer**: cantidad de preguntas, tiempo límite para toda la prueba, alcance, dificultad y lo que venga después.
- **Medir cuánto dominas el tema** y **detectar tus debilidades**.

## Qué existe hoy

| Pieza | Estado |
|---|---|
| Preguntas guía (`guiding_questions`) | ✅ Artefacto Markdown por capítulo, en `artifacts.content_md`. Son preguntas abiertas, sin respuesta ni alternativas: el sistema no puede corregirlas. |
| Guía de estudio (`study_guide`) | ✅ Artefacto Markdown del libro. Es material de lectura. |
| Tarea `generate_quiz` | 🟡 Está en el enum `JOB_TASKS` («Generar prueba»), sin plantilla en `task-catalog.ts`. |
| `quiz_questions`, `quiz_attempts` | 🔜 Solo en el diagrama de 03. Las alternativas van en un `jsonb` sin feedback, no hay noción de prueba ni de configuración, y el dominio no se puede medir por tema. |
| Revisión de borradores | ✅ `review_status` (`draft` → `approved`) y la pantalla **Revisión**. |
| Avance de lectura | ✅ `reading_sessions` y `outline_nodes.read_at` (D11-a). |

## La idea: banco, receta e instancia

Para que las pruebas no se acaben hay que separar tres cosas:

1. **El banco**: preguntas reutilizables, aprobadas y etiquetadas por capítulo y por concepto.
2. **La receta** (`quiz_blueprints`): qué prueba quieres, con su cantidad de preguntas, tiempo, alcance y estrategia de selección.
3. **La instancia** (`quiz_sessions`): cada vez que empiezas una prueba se sortean preguntas del banco según la receta y se guardan tus respuestas.

Si el banco no alcanza para la receta (por ejemplo, la estrategia es «solo preguntas que no has visto» y ya las viste todas), se encola `generate_quiz` para que el agente agregue preguntas nuevas sin repetir las existentes.

```mermaid
flowchart LR
    cap["Capítulo traducido<br/>o síntesis aprobada"] -->|generate_quiz| banco["Banco<br/>conceptos + preguntas<br/>(draft)"]
    banco -->|Revisión| aprob["Preguntas<br/>approved"]
    receta["Receta<br/>10 preguntas · 15 min<br/>Cap. 9–12 · weak_first"] --> sorteo{{Sorteo}}
    aprob --> sorteo
    sorteo --> sesion["Prueba en curso"]
    sesion -->|cada respuesta| fb["Feedback<br/>+ qué repasar"]
    sesion -->|cada respuesta| dom["Dominio por concepto"]
    dom -->|debilidades| sorteo
    sorteo -.->|banco insuficiente| cap
```

## Decisiones

✅ **D13-a. ¿Cuál es la unidad que se mide?**

| Opción | A favor | En contra |
|---|---|---|
| 1. El capítulo (`outline_nodes`) | Ya existe; sin tablas nuevas. | Demasiado grueso: «te va mal en el Cap. 9» no dice si es linearizabilidad o consenso. |
| 2. **Conceptos** (`concepts`) por capítulo, con relación n:m a las preguntas | Debilidades precisas. Una pregunta puede evaluar dos conceptos. El capítulo se obtiene agregando. | El agente tiene que proponer los conceptos y tú revisarlos. |

Recomendación: **2**. El agente propone los conceptos del capítulo en el mismo trabajo `generate_quiz`, antes de las preguntas.

✅ **D13-b. ¿Dónde viven las alternativas y su feedback?**

| Opción | Qué implica |
|---|---|
| 1. `jsonb` en la pregunta (como el borrador de 03) | Simple, pero no se puede saber, con un índice, cuántas veces se eligió cada alternativa, y el feedback queda mezclado. |
| 2. **Tabla `question_options`** con `is_correct` y `feedback` | Cada respuesta apunta a la alternativa elegida. Permite medir qué distractor engaña y cuál nadie elige. |

Recomendación: **2**.

✅ **D13-c. ¿Cómo se configura una prueba sin cambiar el esquema cada vez?**

Recomendación: las opciones que se filtran o se validan en la base van en **columnas**:
- `question_count`;
- `time_limit_seconds`;
- `scope_node_ids`;
- `selection_strategy`.

Lo demás va en **`settings jsonb`**, validado con un esquema en el contrato (`study.contracts.ts`):
- mezcla de dificultades;
- barajar alternativas;
- feedback inmediato o al final;
- nota mínima.

Una opción nueva empieza en `settings` y pasa a columna solo si hace falta consultarla.

✅ **D13-d. ¿Qué pasa con el historial si cambia la receta o la pregunta?**

Recomendación:
- **La receta:** la sesión guarda una copia de la configuración (`config_snapshot`).
- **La pregunta:** cada ítem guarda la `question_version` que se mostró.
- **Las preguntas ya respondidas no se editan.** Si hay que corregir una, se crea una versión nueva y la anterior pasa a `retired`.

✅ **D13-e. ¿Quién controla el tiempo?**

Recomendación: **el servidor**. Al iniciar se fija `deadline_at = started_at + time_limit_seconds`, y una respuesta que llega después del plazo se rechaza.

Al cerrar la sesión (por envío o porque venció el plazo), las preguntas sin responder cuentan como incorrectas y la sesión queda `expired` o `submitted`. La interfaz solo muestra la cuenta regresiva.

✅ **D13-f. ¿Cómo se calcula el dominio?**

| Opción | A favor | En contra |
|---|---|---|
| 1. Porcentaje de aciertos histórico | Fácil de entender. | No olvida: los errores de hace meses pesan igual que los de hoy. |
| 2. **Media móvil exponencial por concepto**, ponderada por dificultad | Lo reciente pesa más; se puede subir y bajar. Es un número entre 0 y 1 fácil de mostrar. | Hay que elegir el factor (α). |
| 3. Modelo psicométrico (IRT, Elo persona-pregunta) | Estima también la dificultad real de cada pregunta. | Necesita muchos datos; es excesivo para un solo estudiante al principio. |

Recomendación: **2** con `α = 0.3`. La tabla guarda los contadores, así que más adelante se puede pasar a la 3 sin perder historia.

✅ **D13-g. ¿En qué formato entrega el agente las preguntas?**

Recomendación: **JSON estructurado**, no Markdown, con una herramienta MCP nueva, `aula_guardar_preguntas`, que valida antes de guardar:
- `single_choice` y `true_false`: exactamente una alternativa correcta;
- `multiple_choice`: al menos una;
- cada alternativa con su `feedback`;
- cada pregunta con `source_refs`;
- sin duplicados, detectados por `checksum` del enunciado normalizado.

Todo entra como `draft` y se aprueba en **Revisión**.

## Modelo de datos

```mermaid
erDiagram
    materials ||--o{ concepts : "define"
    outline_nodes ||--o{ concepts : "agrupa"
    materials ||--o{ questions : "banco"
    outline_nodes ||--o{ questions : "capítulo"
    processing_jobs |o--o{ questions : "generó"
    questions ||--|{ question_options : "alternativas"
    questions ||--o{ question_concepts : "evalúa"
    concepts ||--o{ question_concepts : "evaluado por"
    materials ||--o{ quiz_blueprints : "recetas"
    quiz_blueprints |o--o{ quiz_sessions : "instancia"
    quiz_sessions ||--|{ quiz_session_items : "preguntas sorteadas"
    questions ||--o{ quiz_session_items : "se responde en"
    concepts ||--o{ concept_mastery : "dominio"

    concepts {
        uuid id PK
        uuid material_id FK
        uuid node_id FK
        varchar name
        text description
        jsonb source_refs "páginas, secciones"
        varchar review_status "draft, approved, retired"
        int position
        timestamptz created_at
    }
    questions {
        uuid id PK
        uuid material_id FK
        uuid node_id FK
        uuid job_id FK
        varchar type "single_choice, multiple_choice, true_false, open"
        text stem "enunciado"
        smallint difficulty "1 a 3"
        text explanation "complemento al acertar"
        jsonb source_refs "qué repasar"
        varchar review_status "draft, approved, retired"
        int version
        char checksum "enunciado normalizado"
        timestamptz created_at
        timestamptz updated_at
    }
    question_options {
        uuid id PK
        uuid question_id FK
        smallint position
        text text
        boolean is_correct
        text feedback "por qué sí o por qué no"
    }
    question_concepts {
        uuid question_id PK, FK
        uuid concept_id PK, FK
        real weight "1 por omisión"
    }
    quiz_blueprints {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        varchar name
        smallint question_count
        int time_limit_seconds "null sin límite"
        uuid_array scope_node_ids "vacío: todo el material"
        varchar selection_strategy "random, weak_first, unseen_first, spaced"
        jsonb settings
        timestamptz created_at
        timestamptz updated_at
    }
    quiz_sessions {
        uuid id PK
        uuid owner_id
        uuid material_id FK
        uuid blueprint_id FK
        jsonb config_snapshot
        varchar status "in_progress, submitted, expired, abandoned"
        timestamptz started_at
        timestamptz deadline_at
        timestamptz submitted_at
        smallint correct_count
        real score "0 a 1"
    }
    quiz_session_items {
        uuid id PK
        uuid session_id FK
        uuid question_id FK
        int question_version
        smallint position
        uuid_array option_order "orden mostrado"
        uuid_array selected_option_ids
        boolean is_correct
        timestamptz answered_at
        int time_spent_ms
    }
    concept_mastery {
        uuid owner_id PK
        uuid concept_id PK, FK
        int attempts
        int correct
        real mastery "0 a 1"
        timestamptz last_answered_at
        timestamptz next_review_at
    }
```

### Tablas

| Tabla | Para qué | Reglas |
|---|---|---|
| `concepts` | Lo que se mide: una idea del capítulo, con las páginas donde se explica. | Único por (`node_id`, `name`). Solo los `approved` cuentan en el dominio. |
| `questions` | El banco. Una pregunta pertenece a un capítulo y evalúa uno o más conceptos. | Solo las `approved` se sortean. Único por (`material_id`, `checksum`) entre las no `retired`. Al editar una pregunta ya respondida, se crea una versión nueva y la anterior pasa a `retired`. |
| `question_options` | Las alternativas, cada una con su feedback. | `CHECK`: `true_false` tiene 2 alternativas. El servicio comprueba cuántas correctas hay según el `type`. |
| `question_concepts` | Relación n:m pregunta ↔ concepto. | Al menos un concepto por pregunta (lo comprueba el servicio). |
| `quiz_blueprints` | Las recetas guardadas («Repaso Cap. 9–12, 10 preguntas, 15 min»). | `question_count` entre 1 y 100; `time_limit_seconds` null o > 0. |
| `quiz_sessions` | Cada prueba rendida. `blueprint_id` puede ser null (prueba rápida sin receta guardada). | Una sola `in_progress` por persona y receta. `score` se calcula al cerrar. |
| `quiz_session_items` | Las preguntas sorteadas y tus respuestas. | Único por (`session_id`, `question_id`). No se puede responder después de `deadline_at` ni con la sesión cerrada. |
| `concept_mastery` | Cuánto dominas cada concepto. | Se actualiza en la misma transacción que la respuesta. |

`owner_id` apunta a `auth.users` sin FK, igual que en el resto del esquema `content`.

Las preguntas y los conceptos no llevan `owner_id`: heredan el dueño de su material.

### Feedback al responder

Cuando respondes un ítem, la API devuelve:

```json
{
  "isCorrect": false,
  "correctOptionIds": ["…"],
  "feedback": "No: 2PC no tolera la caída del coordinador; los participantes quedan bloqueados (in doubt).",
  "explanation": "Por eso los sistemas de consenso como Raft o ZAB reemplazan al coordinador único.",
  "review": [{ "nodeId": "…", "title": "Cap. 9. Consistencia y consenso", "pages": "354–359" }]
}
```

- **`feedback`** sale de la alternativa elegida. Si te equivocas, explica el error; si aciertas, confirma.
- **`explanation`** es de la pregunta: el complemento que se muestra siempre.
- **`review`** se arma con `questions.source_refs` y `concepts.source_refs`. Es lo que lleva al capítulo y a sus páginas.

Con `settings.feedback = "at_end"`, el feedback se devuelve recién al cerrar la sesión, para simular un examen.

### Estrategias de selección

| `selection_strategy` | Cómo sortea |
|---|---|
| `random` | Al azar dentro del alcance, respetando la mezcla de dificultades. |
| `weak_first` | Prioriza preguntas de conceptos con menor `mastery` (y los nunca evaluados); completa al azar. |
| `unseen_first` | Primero las preguntas que nunca respondiste; después las más antiguas. |
| `spaced` | Conceptos con `next_review_at` vencido (repaso espaciado a nivel de concepto). |

En todas las estrategias:
- no se repite una pregunta respondida en las últimas N sesiones (`settings.avoid_recent`, 2 por omisión);
- si no hay suficientes preguntas, la sesión se crea con las que hay, la respuesta lo avisa y ofrece encolar `generate_quiz`.

### Dominio y debilidades

Cada respuesta actualiza el `concept_mastery` de los conceptos de la pregunta:

```
resultado  = 1 si es correcta, 0 si no
peso       = question_concepts.weight × (0.75 + 0.25 × difficulty)   // la difícil pesa más
mastery   += α × peso × (resultado − mastery)                       // α = 0.3, peso acotado a 1
```

`mastery` parte en 0. Para el repaso espaciado, `next_review_at` se calcula con un intervalo que crece con `mastery`.

Lo demás **no se guarda: se calcula en vistas**, como el avance en 03:

| Vista | Qué muestra |
|---|---|
| `v_node_mastery` | Dominio por capítulo: promedio de los conceptos del capítulo, ponderado por intentos. Muestra la cobertura (conceptos evaluados sobre el total). |
| `v_material_mastery` | Dominio del libro o curso y evolución por semana (a partir de `quiz_sessions.score`). |
| `v_weak_concepts` | Conceptos con `mastery < 0.6` y al menos 3 intentos: tus debilidades, con el capítulo y las páginas para repasar. |
| `v_question_stats` | Calidad del banco: porcentaje de acierto por pregunta y cuántas veces se eligió cada alternativa. Si casi nadie acierta una pregunta, puede estar mal redactada; si una alternativa nunca se elige, no funciona como distractor. |

## Generación con el agente

La plantilla de `generate_quiz` entra al catálogo (`task-catalog.ts`):

- **Entrada:**
  - el capítulo traducido o la síntesis aprobada;
  - los conceptos y los enunciados que ya existen, para no repetirlos;
  - cuántas preguntas generar.
- **Salida:** una o más llamadas a `aula_guardar_preguntas` con este JSON. Las claves van en español, como en `aula_proponer_estructura`. Los conceptos se nombran: en `conceptos` van solo los nuevos, y una pregunta puede usar esos o los que ya existen en el capítulo, por su nombre y sin distinguir mayúsculas.

```json
{
  "job_id": "…",
  "conceptos": [{ "nombre": "Linearizabilidad", "descripcion": "…", "referencias": [{ "paginas": "324–330" }] }],
  "preguntas": [{
    "tipo": "single_choice",
    "enunciado": "¿Qué garantiza la linearizabilidad?",
    "dificultad": 2,
    "conceptos": ["Linearizabilidad"],
    "explicacion": "…",
    "referencias": [{ "paginas": "324–326" }],
    "alternativas": [
      { "texto": "…", "correcta": true,  "feedback": "…" },
      { "texto": "…", "correcta": false, "feedback": "…" }
    ]
  }],
  "reemplazar": false
}
```

- **Reglas de la plantilla:**
  - todo sale del texto del capítulo;
  - los distractores son errores plausibles, no absurdos;
  - el feedback de cada alternativa incorrecta explica el error y no se limita a «incorrecto»;
  - cada pregunta cita sus páginas.

Las preguntas guía (`guiding_questions`) y la guía de estudio (`study_guide`) **siguen como artefactos Markdown**:
- las preguntas guía orientan la lectura y no se corrigen;
- la guía de estudio se lee.

Pueden servir de entrada a `generate_quiz`, pero no pasan al banco.

## API y pantallas

| Ruta | Qué hace |
|---|---|
| `GET /api/materials/:id/concepts`, `GET /api/materials/:id/questions?node=&status=` | Banco y conceptos. |
| `POST /api/materials/:id/generate` `{ kind: "quiz", nodeIds, count }` | Encola `generate_quiz`. |
| `GET/POST/PUT/DELETE /api/materials/:id/quiz-blueprints` | Recetas. |
| `POST /api/quiz-sessions` `{ blueprintId }` o `{ materialId, config }` | Sortea las preguntas y empieza la prueba. |
| `PUT /api/quiz-sessions/:id/items/:itemId` `{ selectedOptionIds }` | Responde una pregunta y devuelve el feedback. |
| `POST /api/quiz-sessions/:id/submit` | Cierra la prueba y devuelve el resultado. |
| `GET /api/materials/:id/mastery` | Dominio por capítulo, debilidades y evolución. |

Pantallas, bajo `/cuadernos/:id/estudio` ([04](04-componentes.md)):
- **Pruebas:** recetas, botón «Nueva prueba» y el historial.
- **Prueba en curso:** una pregunta a la vez y la cuenta regresiva.
- **Resultado:** cada pregunta con su feedback y lo que hay que repasar.
- **Dominio:** un mapa de calor por capítulo y concepto, y la lista de debilidades.

Las preguntas en borrador aparecen en **Revisión**, junto con los artefactos.

## Iteraciones

| Iteración | Alcance | Criterio |
|---|---|---|
| 1. Banco | Migración de `concepts`, `questions`, `question_options` y `question_concepts`. Plantilla `generate_quiz`, herramienta `aula_guardar_preguntas` y revisión de preguntas en la web. | Procesas `generate_quiz` de un capítulo de DDIA y apruebas sus preguntas en **Revisión**. |
| 2. Pruebas | `quiz_blueprints`, `quiz_sessions` y `quiz_session_items`. Estrategia `random`, tiempo límite y feedback inmediato. | Haces una prueba de 10 preguntas en 15 minutos y ves el feedback y qué repasar. |
| 3. Dominio | `concept_mastery`, las vistas, la pantalla «Dominio» y las estrategias `weak_first` y `unseen_first`. | Después de varias pruebas, la app muestra tus debilidades y arma una prueba con ellas. Cumplida el 2026-12-12 (ver «Estadística de dominio» y lo que sigue), sin `concept_mastery` ni vistas. |
| 4. Más adelante | `spaced`, preguntas `open` corregidas por el worker con la API de Claude, feedback al final, exportar resultados. | — |

## Implementación de la iteración 1

Cumplida el 2026-12-11. Lo que quedó, y en qué se aparta de lo de arriba:

| Pieza | Dónde |
|---|---|
| Tablas `concepts`, `questions`, `question_options` y `question_concepts` | Migración `1797800000000-question-bank`. Los índices únicos son `UQ_concepts_name` (material, capítulo y `lower(name)`, con `NULLS NOT DISTINCT`) y `UQ_questions_checksum` (material y checksum, entre las no retiradas). Las dos tablas llevan `job_id`, el trabajo que las generó. |
| Reglas puras | `content-service/study/question-rules.ts`, con sus pruebas: enunciado normalizado y checksum, alternativas por tipo, feedback, explicación y páginas obligatorias, y conceptos conocidos. |
| Servicio | `content-service/study/question-bank.service.ts` (`QuestionBankService`) y `study.controller.ts`. Los mensajes son `content.questions.*` y `content.processing.saveQuestions`. |
| Plantilla `generate_quiz` v2 | En `task-catalog.ts`, sin artefactos (`outputs: []`), igual que `propose_book_outline`. `aula_tomar_trabajo` agrega «Banco de preguntas de este capítulo»: cuántas se piden, los conceptos y los enunciados que ya existen. |
| Herramienta MCP `aula_guardar_preguntas` | `api-gateway/mcp/aula-tools.ts`. `aula_completar_trabajo` exige al menos una pregunta guardada por el trabajo. |
| Rutas | `GET /api/materials/:id/questions/bank`, `POST /api/materials/:id/questions/generate` (`{ chapters?, count? }`), `GET /api/review/questions`, `POST /api/questions/approve` y `POST /api/questions/discard` (`{ ids }`). Están en `api-gateway/content/study.controller.ts`. |
| Pantallas | El libro, en la sección «4. Estudio del libro», tiene el recuadro «🎯 Preguntas de prueba» (`QuestionBankBox.tsx`): totales, detalle por capítulo, capítulos (`9, 10-12`) y cantidad. En **Revisión**, cada capítulo es una tarjeta (`ReviewQuestions.tsx`) con los conceptos nuevos y cada pregunta con sus alternativas, la correcta marcada y el feedback. Se aprueban o descartan todas juntas o una por una. |

Decisiones de la implementación:

- **El recurso del capítulo no cambia de estado.** `generate_quiz` lee el texto del capítulo (el mismo recurso que se tradujo o sintetizó), pero no lo pasa a `processing` ni a `processed`, porque ese estado es el que muestra el avance del capítulo. Lo marca `keepsSourceStatus` en `processing-rules.ts`. Con eso, reintentar o cancelar el trabajo en `/cola` tampoco toca el recurso. Desde el 2026-12-11, `generate_guiding_questions` sigue la misma regla (ver [13](13-libros-pdf.md)).
- **Un solo trabajo activo por recurso.** El índice `UQ_processing_jobs_active_source` también aplica aquí: no se pueden pedir preguntas de un capítulo mientras su traducción está en la cola, y al revés.
- **Desde el 2026-12-19 (D14), un capítulo escrito a mano también puede pedir preguntas.** Si no tiene un recurso procesado, el trabajo usa su texto aprobado; ver [15](15-escribir-sin-el-modelo.md).
- **El agente lee el texto original**, no la traducción aprobada: la fuente es la misma que la del resto de las tareas, y trae las marcas `[p. N]` para las referencias.
- **Generar sin números** pide los capítulos con texto procesado que no tienen preguntas. **Generar con números** agrega preguntas nuevas aunque el capítulo ya tenga: el agente recibe los enunciados existentes para no repetirlos, y el checksum descarta los repetidos que se cuelen.
- **Una entrega con errores de forma no guarda nada.** La respuesta lista los errores para que el agente corrija y vuelva a llamar. Las preguntas repetidas no son un error: se omiten y la respuesta lo avisa.
- **Descartar borra.** Una pregunta en borrador que se descarta nunca se usó, así que se elimina, junto con los conceptos en borrador que quedan sin preguntas. Si el trabajo se libera (por error o porque venció el lease), se borran sus borradores, como pasa con los artefactos.
- **Aprobar una pregunta aprueba sus conceptos en borrador.**
- **Quedó pendiente** (no entró en la iteración 2): editar una pregunta en **Revisión** (hoy solo se aprueba o se descarta) y ofrecer el recuadro del banco también en los cursos, no solo en los libros. La API ya sirve para cualquier plantilla que tenga un nivel con texto.

## Implementación de la iteración 2

Cumplida el 2026-12-11. Lo que quedó, y en qué se aparta de lo de arriba:

| Pieza | Dónde |
|---|---|
| Tablas `quiz_blueprints`, `quiz_sessions` y `quiz_session_items` | Migración `1797900000000-quiz-sessions`. `UQ_quiz_sessions_in_progress` (único parcial): una sola prueba `in_progress` por persona y receta. Las rápidas (sin receta) no tienen ese límite. Las preguntas de una prueba son únicas por pregunta y por posición. |
| Reglas puras | `content-service/study/quiz-rules.ts`, con sus pruebas: configuración con valores por omisión, sorteo `random` que evita las recientes, forma de la respuesta, corrección, plazo con margen y nota. |
| Servicio | `content-service/study/quiz.service.ts` (`QuizService`), con los mensajes `content.quiz.*` en `study.controller.ts`. |
| Rutas | `GET /api/materials/:id/quizzes` (recetas, capítulos con preguntas aprobadas e historial), `POST /api/materials/:id/quiz-blueprints`, `PUT` y `DELETE /api/quiz-blueprints/:id`, `POST /api/quiz-sessions` (`{ blueprintId }`, o `{ materialId, questionCount, timeLimitSeconds, scopeNodeIds, shuffleOptions, avoidRecent }`), `GET /api/quiz-sessions/:id`, `PUT /api/quiz-sessions/:id/items/:itemId` (`{ selectedOptionIds }`), `POST /api/quiz-sessions/:id/submit` y `POST /api/quiz-sessions/:id/repeat` (`{ timeLimitSeconds?, feedbackMode? }`). |
| Pantallas | `frontend/src/pages/studio/QuizPages.tsx`. En **Pruebas** (`/cursos/:plataforma/:id/pruebas`) se arma una prueba nueva: cantidad (10 por omisión), minutos (15 por omisión; vacío, sin límite), capítulos y más opciones. Se puede empezar al tiro o guardar como receta, y abajo están las recetas y el historial. La **prueba** (`…/pruebas/:pruebaId`) muestra una pregunta a la vez, la cuenta regresiva, la grilla de posiciones (verde o roja según el resultado) y el feedback apenas respondes. Cuando la prueba se cierra, la misma URL muestra el **resultado**: la nota, «Qué repasar» por capítulo (con páginas, conceptos y un enlace al capítulo) y cada pregunta con su feedback. Llegan desde el botón «🎯 Pruebas» de la ficha del material y desde «Hacer una prueba» del recuadro del banco. |

Decisiones de la implementación:

- **Las pantallas cuelgan del material**, no de `/cuadernos/:id/estudio`. El banco, las recetas y el historial son de un material, igual que la página del libro. Si más adelante hay pruebas que mezclan materiales de un cuaderno, esa pantalla se agrega al cuaderno.
- **Columnas extra en `quiz_sessions`.** `name` (el nombre de la receta al empezar, o «Prueba rápida», para que el historial no dependa de que la receta siga existiendo), `warnings` (los avisos del sorteo) y `question_total` (para la nota y el historial sin contar las preguntas).
- **Parámetros planos.** El DTO no lleva `config` anidado: sus campos van al nivel de `blueprintId` o `materialId`. `shuffleOptions` y `avoidRecent` se guardan en `settings`. La mezcla de dificultad, el feedback al final y la nota mínima quedan para cuando se usen.
- **`avoid_recent`.** Se juntan las preguntas de las últimas N pruebas cerradas del material (2 por omisión). El sorteo las deja al final y solo las usa si no alcanzan las nuevas, y en ese caso avisa.
- **Banco corto.** Si no alcanza, la prueba empieza con las preguntas disponibles y lo avisa (`quiz_sessions.warnings`). Sin ninguna pregunta aprobada en el alcance, responde 409 y no empieza.
- **Plazo (D13-e).** `deadline_at = started_at + time_limit_seconds`. Una respuesta llega a tiempo hasta 3 s después del plazo, por la red (`DEADLINE_GRACE_MS`). Después se rechaza con 409. No hay un proceso que cierre las pruebas vencidas: se cierran como `expired` al consultarlas, al responder, al abrir **Pruebas** o al retomar la receta. Una prueba vencida queda con `submitted_at = deadline_at`. La interfaz corrige la cuenta regresiva con `serverNow` y, cuando llega a cero, vuelve a pedir la prueba para mostrar el resultado.
- **Cada pregunta se responde una vez**, y la respuesta queda firme: el feedback se ve al instante y no se puede cambiar. La corrección es todo o nada (también en selección múltiple). `time_spent_ms` cuenta desde la respuesta anterior (o desde el inicio), con un tope de una hora.
- **Retomar.** Empezar una receta que ya tiene una prueba en curso devuelve esa misma prueba (el botón dice «Continuar»). Si dos pestañas la empiezan al mismo tiempo, el índice único hace que una de ellas reciba un 409.
- **Al entregar**, las preguntas sin responder quedan como incorrectas (`is_correct = false`) y se calcula `score` (de 0 a 1, con tres decimales). Entregar una prueba que ya está cerrada no cambia nada.
- **La vista no revela la respuesta antes de tiempo.** Mientras una pregunta no se responde y la prueba sigue abierta, sus alternativas van sin `isCorrect` y sin feedback. El orden de las alternativas se sortea al empezar (`option_order`) y se mantiene.
- **Qué repasar.** Cada pregunta da su capítulo, sus páginas (`questions.source_refs`) y los conceptos que evalúa. El resultado agrupa las incorrectas por capítulo.
- **Ajustes del 2026-12-11 (a pedido):**
  - **Feedback al final.** `settings.feedbackMode` puede ser `immediate` (el de antes) o `end`. Con `end`, una pregunta respondida se guarda sin mostrar el resultado, y la respuesta se puede cambiar hasta entregar: el tiempo de la pregunta se suma. La vista oculta `result` y `correctCount` hasta que la prueba se cierra (`revealsResult` en `quiz-rules.ts`).
  - **Sin límite, con cronómetro.** El formulario elige entre «Sin límite (se mide cuánto demoras)» y «Con límite de N minutos». La prueba siempre muestra el tiempo que llevas. El resultado y el historial muestran la duración (`durationSeconds`: de `started_at` a `submitted_at`), y cada pregunta muestra el tiempo que le dedicaste.
  - **Todos los capítulos en el formulario.** «Nueva prueba» lista todos los capítulos del material. Solo se pueden marcar los que tienen preguntas aprobadas; los demás aparecen en gris con su motivo, en este orden: preguntas por aprobar en Revisión, preguntas en la cola, sin preguntas (el texto está listo) en la cola para traducirse, traducido pero con sus preguntas guía en la cola (otro trabajo activo en el mismo texto bloquea `generate_quiz`), o sin traducir ni escribir (en otros materiales, sin texto). El resumen sale de `bankSummary`, el mismo cálculo del recuadro del banco.
  - **Repetir.** `POST /api/quiz-sessions/:id/repeat` crea, a partir de una prueba cerrada, una prueba nueva con las mismas preguntas (las que siguen aprobadas), en otro orden. Usa la misma configuración, salvo el tiempo y el feedback si el cuerpo los cambia. No queda asociada a la receta (`blueprint_id` nulo), para no chocar con una prueba en curso de ella, y se llama «… (repetición)». Desde el 2026-12-12 sí cuenta como intento de la receta en la estadística (ver «Estadística de dominio»). Está en el historial (↻ Repetir) y al final del resultado, donde se pueden cambiar el tiempo y el feedback.
- **Pendiente:** `abandoned` todavía no se usa, y los dos puntos que quedaban de la iteración 1 (editar en **Revisión** y el recuadro del banco en los cursos) ya están hechos: el recuadro está en **Pruebas › Nueva prueba** desde el 2026-12-19.

## Estadística de dominio (adelanto de la iteración 3)

Hecha el 2026-12-12, a pedido: la página de **Pruebas** no dejaba ver de qué capítulos era cada prueba, cuántas veces se había repetido una receta ni qué temas reforzar. Cubre parte de la iteración 3 **sin tablas nuevas**: todo se calcula al pedir la página, a partir de las pruebas cerradas.

| Pieza | Dónde |
|---|---|
| Reglas puras | `quiz-rules.ts`, con sus pruebas: `mastery` (acierto total y reciente de una lista de respuestas), `masteryLevel`, `recipeStats` (intentos, mejor y última nota de cada receta) y `recipeOf` (la receta de una prueba: `blueprint_id` o, en una repetición, `config_snapshot.originBlueprintId`). |
| Servicio | `QuizService.overview` agrega `stats` (`quizStats`): una consulta junta las respuestas de las pruebas `submitted` y `expired` con su pregunta, y las agrupa por capítulo y por concepto (vía `question_concepts`; los conceptos retirados no cuentan). Entran los capítulos con preguntas aprobadas o con respuestas. |
| Contratos | `study.contracts.ts`: `QuizStats` (`closedSessions`, `answered`, `correct`, `chapters`, `concepts`, `recipes`), `MasteryStat`, `MasteryLevel`, `QuizChapterStat` (con `approved` y `seen`), `QuizConceptStat` (con sus páginas) y `QuizRecipeStat`. `QuizSessionSummary` trae `scopeNodeIds` y `recipeId`. |
| Ruta | La misma `GET /api/materials/:id/quizzes`; no hay `GET /api/materials/:id/mastery`. |
| Pantalla | `QuizPages.tsx`, en cuatro pestañas (`?vista=nueva|recetas|historial|dominio`), con una explicación del flujo en tres pasos arriba. |

Las pestañas:

- **Nueva prueba:** solo muestra los capítulos con preguntas aprobadas; los demás, con su motivo, quedan detrás de un enlace. Tiene «Marcar todos» y «Desmarcar», y dos salidas separadas: «Empezar ahora» (prueba rápida) y «Guardar como receta» (que lleva a **Recetas**).
- **Recetas:** cada receta muestra su configuración completa (preguntas, tiempo, feedback, sorteo y capítulos por nombre), los intentos, la mejor y la última nota, y una barra por intento (las últimas 20; un clic abre esa prueba). Acciones: Empezar o Continuar, Editar (abre **Nueva prueba** con sus valores), Ver intentos y Borrar.
- **Historial:** cada prueba muestra cuántas preguntas tuvo y de qué capítulos era. Se filtra por receta o solo las rápidas (`?receta=<id>|rapidas`).
- **Qué reforzar:** totales (pruebas, respuestas, acierto, conceptos débiles); los conceptos débiles con su capítulo y páginas (los 12 primeros, y cuántos más hay) y «Practicar los N capítulos débiles»; y el dominio por capítulo, de peor a mejor, con su acierto, las preguntas vistas de las aprobadas, el nivel y «Practicar». Al abrir un capítulo se ven sus conceptos. El resultado de una prueba enlaza a esta pestaña.

Decisiones:

- **Sin `concept_mastery` ni vistas.** En lugar de la fórmula con α de «Dominio y debilidades», el nivel sale del **acierto de las últimas 10 respuestas** del tema (capítulo o concepto), para que muestre cómo vas ahora y no arrastre los primeros intentos. `weak` si es menor que 60 %; `mastered` si es 80 % o más con al menos 3 respuestas; `improving` entre medio; `unpracticed` sin respuestas. No se pondera por dificultad ni por `weight`. Con pocos datos (un material, una persona) el cálculo al vuelo basta; si se vuelve lento, se pasa a tabla o vista.
- **Las sin responder cuentan como incorrectas**, igual que en la nota. La fecha de cada respuesta es `answered_at` o, si no hay, la entrega de la prueba.
- **Las repeticiones cuentan para la receta.** `repeat` guarda en `config_snapshot.originBlueprintId` la receta de la original (o la que ya traía, si se repite una repetición). Las repeticiones anteriores a este cambio no la tienen y no se cuentan.
- **«Practicar»** arma una prueba rápida de hasta 10 preguntas de esos capítulos, sin límite de tiempo y con feedback inmediato. Desde que existe `weak_first` (abajo), la usa.

### Estrategias `weak_first` y `unseen_first`

Hechas el 2026-12-12. Reglas puras en `quiz-rules.ts` (`questionLevel`, `pickByStrategy` y `strategyWarnings`, con sus pruebas). `QuizService.start` arma el historial de cada candidata (`questionHistory`: sus respuestas en pruebas cerradas y el nivel de sus conceptos, con la misma consulta que la estadística) solo si la estrategia no es `random`. `AVAILABLE_STRATEGIES` las acepta en el DTO; `spaced` sigue fuera.

- **`weak_first`.** Cada pregunta toma el **peor nivel** entre el de sus propias respuestas y el de sus conceptos, así una pregunta que nunca salió pero es de un concepto débil también cuenta como débil. Orden: débiles, sin practicar, en progreso y dominadas. Dentro de cada nivel van primero las que no salieron en las pruebas recientes, al azar. Sin ninguna respuesta en el alcance equivale a `random` y lo avisa.
- **`unseen_first`.** Primero las que nunca te tocaron (en ninguna prueba cerrada), al azar; después las vistas, desde la que respondiste hace más tiempo. Avisa cuántas vistas hubo que usar. `avoidRecent` no se usa: el orden por fecha ya deja al final las recientes.
- **Pantalla.** «Nueva prueba» tiene «Qué preguntas» (Al azar, Mis puntos débiles primero, Las que no he visto primero) y la receta muestra su estrategia en «Sorteo». «Practicar» de **Qué reforzar** usa `weak_first`.

### Mapa de dominio

Hecho el 2026-12-12, en **Qué reforzar**, entre los conceptos para reforzar y el dominio por capítulo (`MasteryMap` en `QuizPages.tsx`).

- **Forma.** Una fila por capítulo (en orden) y un cuadro por concepto, con su acierto reciente escrito dentro. Como cada concepto es de un solo capítulo, una matriz capítulo × concepto quedaría casi vacía. El detalle (nombre, correctas, nivel) aparece al pasar el cursor o con el foco del teclado. La lista «Dominio por capítulo» es la misma información en forma de tabla.
- **Color.** Cinco tramos de un solo tono azul (0–19, 20–39, 40–59, 60–79 y 80–100 %), del claro al oscuro; en modo oscuro la escala se invierte. Los tres primeros quedan bajo el umbral de «reforzar» (60 %). Los conceptos sin practicar van con borde punteado y sin relleno: no son un 0 %. La escala se validó con el script de la skill dataviz como rampa ordinal, sobre blanco y sobre `slate-900`.
- **Datos.** `stats.concepts` trae, además de los conceptos con respuestas, todos los aprobados del material, con nivel `unpracticed`.

### Evolución por semana

Hecha el 2026-12-12, en **Qué reforzar**, sobre el mapa (`WeeklyProgress` en `QuizPages.tsx`).

- **Datos.** `stats.weeks` (`weeklyStats` en `quiz-rules.ts`): por semana, las respuestas (las sin responder, como incorrectas), las correctas, el acierto y las pruebas entregadas. Las semanas van de lunes a domingo en la zona horaria del navegador (`GET /api/materials/:id/quizzes?tz=`, la misma validación que el visor de avance; 400 si no existe). Se muestran desde la primera semana con actividad, o las últimas 26, hasta la actual, sin saltarse las vacías.
- **Gráfico.** Una columna por semana con su acierto, en un solo tono, y la línea del 60 % («reforzar»). Solo la última semana con datos lleva su porcentaje escrito; el resto se ve al pasar el cursor o con el foco. Las semanas sin pruebas quedan vacías. Debajo hay una tabla con lo mismo («Ver como tabla»). En lugar de un solo eje con dos medidas, la cantidad de respuestas va en el detalle y en la tabla.

### Calidad del banco

Hecha el 2026-12-12, como pestaña **Calidad del banco** (`?vista=calidad`, `BankQuality`). Reemplaza la vista `v_question_stats`: se calcula al pedirla.

- **Ruta.** `GET /api/materials/:id/questions/quality` (`QuizService.quality`, mensaje `content.quiz.quality`): las preguntas aprobadas que salieron en pruebas cerradas, cada una con las veces que salió, las respondidas, las correctas, cuántas veces se marcó cada alternativa y sus avisos.
- **Avisos** (`questionQuality` en `quiz-rules.ts`): `too_hard` si salió 3 veces o más y se acierta menos del 30 % (puede estar mal redactada o mal corregida); `too_easy` si salió 5 veces o más y siempre se acertó; `dead_distractor` si, con 5 respuestas o más, una alternativa incorrecta nunca se marcó. Las preguntas con avisos van primero y después las de menor acierto (`byQualityConcern`).
- **Pantalla.** Totales (aprobadas, que ya salieron, para revisar), y las preguntas con avisos (o todas las que salieron), con el capítulo, el acierto, los avisos y una barra por alternativa con las veces que se marcó; la correcta lleva ✓. Desde aquí también se edita o se retira una pregunta (abajo).

Con esto queda cumplida la iteración 3.

### Editar y retirar preguntas

Hecho el 2026-12-12 (pendiente desde la iteración 1). `QuestionEditService`, en `question-bank.service.ts`.

- **Editar** (`GET/PUT /api/questions/:id`): cualquier pregunta del dueño, en borrador, aprobada o retirada. Cambian el enunciado, la dificultad, la explicación, las referencias y, de cada alternativa, el texto, el feedback y si es correcta. **No se agregan ni se quitan alternativas**: `quiz_session_items` guarda sus ids (`option_order`, `selected_option_ids`), y una alternativa nueva o borrada rompería las pruebas ya hechas. Tampoco cambian el tipo ni los conceptos. La validación es la misma de una entrega del agente (`questionEditErrors` llama a `validateQuestionBatch`), sin el prefijo «Pregunta 1». Editar sube `questions.version` y recalcula el checksum; si el enunciado repite el de otra pregunta del material, responde 409. Las pruebas ya hechas muestran el texto nuevo: no se guarda el historial de versiones.
- **Retirar** (`POST /api/questions/:id/retire`): una aprobada pasa a `retired` y deja de salir en las pruebas; sus respuestas siguen en la estadística. **Restaurar** (`…/restore`) la vuelve a aprobar (409 si mientras tanto otra pregunta tomó su enunciado).
- **Pantallas.** `QuestionEditor.tsx`. En **Revisión**, cada pregunta en borrador tiene «Editar» (sigue en borrador al guardar). En **Calidad del banco**, cada pregunta tiene «Editar» y «Retirar», con «Deshacer» en el aviso.
- **Formato.** Los enunciados, alternativas, feedback y explicaciones se muestran con `InlineMarkdown` (cursiva, negrita, código y tachado), en la prueba, en el resultado, en Revisión y en Calidad del banco.

### Repaso por capítulo

Hecho el 2026-12-29: la pestaña **🎯 Repaso** de cada capítulo con contenido (`?vista=repaso`, `ChapterQuiz.tsx`). Reutiliza el banco y las pruebas, sin rutas ni tablas nuevas.

- **Preguntas.** Pide `generate_quiz` solo para ese capítulo (de 1 a 30 preguntas) y muestra cuántas hay aprobadas, por revisar y en la cola.
- **Configuración.** Cantidad, tiempo, feedback, sorteo (por omisión, puntos débiles primero) y barajar. Se guarda como una receta con el capítulo como único alcance y un nombre que empieza con «Repaso: »; por ese prefijo se reconoce, así que renombrarla en **Recetas** la desvincula del capítulo. Empezar también la guarda.
- **Resultados.** Los últimos 10 repasos del capítulo, su nivel y sus conceptos débiles. Cuentan en **Qué reforzar** como cualquier prueba.

Lo pendiente pasa a la iteración 4: `spaced` (repaso espaciado) y lo que ya estaba en ella.

## Riesgos

- **Preguntas malas del agente** (ambiguas, con dos respuestas correctas, distractores absurdos). Mitigación: la validación de `aula_guardar_preguntas`, la revisión humana obligatoria y `v_question_stats` para retirar las que fallan.
- **Banco chico para muchas pruebas**: repetir preguntas infla el dominio porque se memoriza la respuesta. Mitigación: `avoid_recent`, barajar las alternativas y generar más preguntas cuando `unseen_first` se queda sin material.
- **Conceptos demasiado finos o demasiado gruesos** hacen ruido en las estadísticas. Mitigación: entre 4 y 10 conceptos por capítulo, como regla de la plantilla, y editarlos en **Revisión**.
- **Un dominio con pocos intentos no es confiable.** Mitigación: mostrar la cantidad de intentos junto al porcentaje y no marcar debilidad con menos de 3 intentos.
