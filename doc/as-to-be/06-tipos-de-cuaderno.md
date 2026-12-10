# Tipos de material: cómo estudiar y documentar cada uno

Desde la decisión [D8](09-cuadernos-materiales-y-plantillas.md), un cuaderno agrupa materiales y cada tipo de material es una **plantilla**: un curso de Udemy, un libro y una documentación pueden convivir en el mismo cuaderno. Los cuatro tipos de este documento son las plantillas del sistema; puedes crear otras.

Todos comparten el mismo modelo (material → estructura → recursos → artefactos). Lo que cambia por tipo es:

1. cómo se **arma la estructura**;
2. qué **recursos** entran;
3. qué **plantillas** usa el agente;
4. qué **pantalla especial** tiene.

```mermaid
flowchart LR
    subgraph udemy ["🎓 Udemy"]
        u1["Temario pegado<br/>o manual"] --> u2["Transcripción<br/>por capítulo"] --> u3["Formateo +<br/>síntesis"]
    end
    subgraph libro ["📘 Libro PDF"]
        l1["Índice del PDF<br/>o deducido"] --> l2["Texto por<br/>capítulo"] --> l3["Guía de lectura +<br/>notas por capítulo"]
    end
    subgraph doc ["🌐 Documentación"]
        d1["llms.txt / sitemap<br/>→ ruta propuesta"] --> d2["Snapshot<br/>por página"] --> d3["Síntesis práctica +<br/>laboratorio"]
    end
    u3 --> study["Flashcards · pruebas · chat"]
    l3 --> study
    d3 --> study
```

---

## 🎓 Curso de Udemy

### Estructura

- **Opción rápida**: en Udemy, despliegas el temario del curso, lo copias y lo pegas en aula-viva. `POST /outline/import` lo convierte en secciones y capítulos con su número y título; luego lo ajustas en el editor de árbol.
- **Opción manual**: creas secciones y capítulos en el editor.

### Pantalla especial: carga de transcripciones

| Sección | Capítulo | Transcripción | Estado | Acción |
|---|---|---|---|---|
| 3. Hooks | 12. PreToolUse | `12.vtt` | 🟡 Pendiente de proceso | Ver crudo |
| 3. Hooks | 13. PostToolUse | — | ⚪ Sin transcripción | Pegar / subir |
| 3. Hooks | 14. Validación | `14.md` | 🟢 Aprobado | Ver síntesis |

- Admite `.txt`, `.md`, `.vtt` y `.srt`. Al ingerir se quitan las marcas de tiempo, pero el archivo original se guarda.
- Si arrastras varios archivos, se asocian a capítulos por el número del nombre (`12.vtt`, `12-preToolUse.txt`) y tú confirmas.
- También se puede pegar el texto directamente en un capítulo.

### Plantilla de procesamiento

La de la skill actual, sin cambios: transcripción formateada + síntesis (`Conceptos clave` + `Puntos clave`).

---

## 📘 Libro en PDF

Un libro no se "consume" como un curso: requiere **lectura activa**. La propuesta combina técnicas con buena evidencia:

- **SQ3R**: inspeccionar, preguntar, leer, recitar, repasar.
- **Técnica de Feynman**: explicarlo con palabras simples.
- **Recuperación activa**: responder preguntas sin mirar.
- **Repetición espaciada**: flashcards.
- **Elaboración**: conectar con lo que ya sabes.

La clave: **la IA prepara y verifica, pero las notas que más fijan son las tuyas.** Por eso cada capítulo tiene espacio para tu propia nota y la IA te hace preguntas, en lugar de solo resumir.

### Flujo de estudio de un libro

```mermaid
flowchart TB
    subgraph antes ["1. Antes de leer (inspección)"]
        a1["Ficha del libro<br/>autor, tesis central, público"]
        a2["Mapa de la obra<br/>partes y capítulos con páginas"]
        a3["Para qué lo leo<br/>objetivo personal"]
        a4["Plan de lectura<br/>sesiones con rango de páginas"]
    end
    subgraph durante ["2. Por cada capítulo"]
        c1["Preguntas guía<br/>generadas ANTES de leer"]
        c2["Lees en el visor PDF<br/>y tomas tus notas"]
        c3["Explícalo simple<br/>tu versión (Feynman)"]
        c4["Síntesis del agente<br/>con páginas citadas"]
        c5["Comparación<br/>tu versión vs. la del libro"]
        c6["Flashcards del capítulo"]
    end
    subgraph despues ["3. Al terminar"]
        e1["Síntesis del libro<br/>ideas principales en 1 página"]
        e2["Mapa conceptual global<br/>(Mermaid)"]
        e3["Qué voy a aplicar<br/>acciones concretas"]
        e4["Prueba final"]
    end
    antes --> durante --> despues
    c1 --> c2 --> c3 --> c4 --> c5 --> c6
```

### Artefactos

| Nivel | Artefacto (`artifact_kind`) | Quién lo genera |
|---|---|---|
| Libro | `study_guide` (ficha + mapa + tesis), `reading_plan` (JSON: sesiones, páginas, fechas), `notebook_summary`, `mind_map` | Agente; el plan lo ajustas tú |
| Capítulo | `guiding_questions` | Agente, **antes** de que leas |
| Capítulo | `nota` ("explícalo simple") | **Tú** |
| Capítulo | `sintesis` con citas de página | Agente |
| Capítulo | `glosario` | Agente |
| Capítulo | flashcards y preguntas | Agente, a partir de lo aprobado |

### Plantilla de síntesis de capítulo de libro

```markdown
# Capítulo {N}: {Título}  (págs. {inicio}–{fin})

## Idea central
Una o dos frases: qué sostiene el autor en este capítulo.

## Conceptos clave
**{Concepto}** (p. {n}): definición breve en palabras del libro, sin inventar.

## Argumento paso a paso
1. {premisa o paso} (p. {n})
2. …

## Ejemplos y casos que usa el autor
- {ejemplo} (p. {n})

## Citas para recordar
> "{cita textual corta}" (p. {n})

## Preguntas para repasar
- {pregunta de recuperación activa, sin la respuesta}

## Conexiones
- Con el capítulo {M}: {relación}
- Con otros cuadernos: {tema} (lo sugiere el agente cuando haya búsqueda semántica)

## Para aplicar
- {acción concreta, si el capítulo la permite}
```

Regla clave: **toda afirmación lleva página**. Así es verificable y luego el chat puede citar.

### Pantalla especial: lector de libro

- Visor PDF a la izquierda y, a la derecha, el capítulo actual con pestañas (Preguntas guía · Mis notas · Síntesis · Flashcards).
- Barra de avance según el plan de lectura (páginas leídas / sesión de hoy).
- Seleccionar texto en el PDF → "agregar a mis notas" con la página.

### Consideraciones técnicas

- Si el PDF trae índice (*bookmarks*), la estructura sale sola. Si no, el agente la deduce del texto de las primeras páginas.
- Si el PDF es escaneado (sin texto), hace falta OCR: déjalo para después y márcalo como `error` con el motivo.
- Libros largos: el agente lee por tramos (`aula_leer_paginas_pdf`), un capítulo por trabajo, para no exceder su contexto.
- Derechos: el PDF queda en tu almacén privado. No lo expongas fuera del login.

---

## 🌐 Documentación oficial

La documentación técnica cambia de versión y es enorme. Lo valioso no es copiarla: es **armar una ruta de aprendizaje** y **practicar**.

### Flujo

```mermaid
flowchart LR
    url["URL base"] --> disc["Descubrir<br/>llms.txt › sitemap › nav"]
    disc --> route["Ruta propuesta por el agente<br/>Fundamentos → Conceptos →<br/>Guías → Avanzado<br/>(Referencia: solo indexar)"]
    route --> pick["Eliges y ordenas"]
    pick --> snap["Snapshot por página<br/>Markdown + fecha + versión"]
    snap --> synth["Síntesis práctica<br/>+ laboratorio"]
    synth --> watch["Vigilar cambios<br/>checksum periódico"]
```

- **`llms.txt`**: muchos sitios técnicos lo publican (NestJS, por ejemplo: `docs.nestjs.com/llms.txt`) y da un índice limpio para LLM. Es la primera opción.
- **Referencia de API**: no se sintetiza página por página (es consulta, no aprendizaje). Se guarda el snapshot y se fragmenta para búsqueda.
- **Versión**: se guarda `docVersion` en el cuaderno y `fetched_at` en cada snapshot. Si cambia el checksum, la página se marca "desactualizada" y puedes reprocesarla.

### Plantilla de síntesis de página de documentación

```markdown
# {Tema}

> Fuente: {URL} · versión {docVersion} · capturada {fecha}

## Qué problema resuelve
Una o dos frases.

## Conceptos clave
**{Concepto}**: definición breve.

## Cómo se usa
El ejemplo mínimo que funciona, sacado de la documentación (no inventado).

## Opciones y variantes importantes
- {opción}: cuándo usarla.

## Errores comunes y advertencias
- {gotcha que la documentación menciona}

## Laboratorio
Ejercicio práctico de 15 a 30 minutos para hacer en tu máquina, con criterio de "terminado".

## Relacionado
- {otras páginas del cuaderno}
```

### Pantalla especial: explorador de documentación

- Árbol de páginas descubiertas con casillas, la sección del sitio a la que pertenecen y una marca de "referencia".
- Contador de páginas elegidas y estimación de trabajos.
- Indicador de páginas desactualizadas.

### Consideraciones técnicas

- Respetar `robots.txt`, identificarse con un User-Agent genérico, pausar entre peticiones y descargar solo las páginas elegidas.
- HTML → Markdown con Readability y Turndown, conservando los bloques de código.
- Sitios que se renderizan solo con JS: déjalo como limitación conocida al inicio.

---

## 🗒️ Cuaderno libre (base para el futuro "NotebookLM")

Un cuaderno sin plantilla fija. Le agregas recursos de cualquier tipo (PDF, URL, texto, transcripciones) y le pides al agente:

- guía de estudio;
- glosario;
- mapa mental;
- flashcards;
- prueba;
- chat con citas a los recursos.

Es el mismo motor: los otros tres tipos son, en el fondo, cuadernos con una estructura y plantillas predefinidas.

## Material de estudio común a todos los tipos

| Material | Cómo se genera | Cómo se usa |
|---|---|---|
| **Flashcards** | Desde síntesis **aprobadas**; cada tarjeta guarda su `source_refs` | Repaso diario con **FSRS** (algoritmo moderno de repetición espaciada; hay implementación en TS: `ts-fsrs`) |
| **Pruebas** | Opción múltiple, verdadero/falso y abiertas; con explicación y cita | Por capítulo, sección o cuaderno; se guardan los intentos para ver qué temas fallas |
| **Mapa mental** | Mermaid `mindmap` generado desde la estructura y las síntesis | Vista general del cuaderno |
| **Chat con citas** | RAG sobre `chunks` (pgvector) + API de Claude | Preguntar al cuaderno; cada respuesta enlaza al capítulo, página o URL |
| **Resumen del cuaderno** | Síntesis de síntesis | Repaso final, onboarding de un tema |
