# Flujos principales (to-be)

## 1. Dos canales de entrada, un solo caso de uso

```mermaid
flowchart LR
    web["🌐 Web<br/>pegar texto · subir archivo · URL"] --> gw["api-gateway"]
    cli["⌨️ CLI<br/>aula importar ruta"] --> gw
    mig["⌨️ CLI<br/>aula migrar raíz-notas"] --> gw
    crawler["⚙️ worker<br/>crawler / extractor PDF"] --> cs
    gw --> cs["content-service<br/><b>IngerirRecurso</b>"]
    cs --> src[("source<br/>estado: pending")]
    cs --> job[("processing_job<br/>estado: queued")]
```

## 2. Carga de una transcripción de Udemy por la web

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA
    participant GW as api-gateway
    participant ST as FileStorage
    participant CS as content-service
    participant DB as PostgreSQL

    U->>SPA: En "Carga de transcripciones" arrastra 05.vtt, 06.vtt, 07.vtt
    SPA->>SPA: Asocia cada archivo a un capítulo por su número<br/>(el usuario confirma o corrige)
    SPA->>GW: POST /api/notebooks/:id/sources/upload (multipart + nodeId por archivo)
    GW->>ST: guardar archivos originales
    GW->>CS: content.sources.ingest [{ fileId, nodeId, kind: transcript, channel: web }]
    CS->>CS: normalizar texto (quitar marcas de tiempo de .vtt/.srt), checksum
    CS->>DB: BEGIN · INSERT sources (pending) · INSERT processing_jobs (format_and_summarize, claude_code) · COMMIT
    CS->>DB: NOTIFY jobs_available
    CS-->>GW: recursos creados
    GW-->>SPA: 201
    SPA-->>U: Capítulos 5 a 7 en "Pendiente de proceso"
```

## 3. Importación desde el filesystem

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant CLI as aula (CLI)
    participant GW as api-gateway
    participant CS as content-service

    U->>CLI: aula importar ./UD-002-x/modulos/05.md
    CLI->>CLI: Resolver destino: frontmatter del .md<br/>o convención de carpetas (UD-*/modulos/NN.md)
    CLI->>CLI: Validar formato con content-format (los parsers de hoy)
    alt Formato inválido
        CLI-->>U: errores con número de línea (como el validador actual)
    else Válido
        CLI->>GW: POST /api/notebooks/{code}/sources (Bearer token)
        GW->>CS: content.sources.ingest { originPath, checksum, … }
        alt Mismo origin_path y mismo checksum
            CS-->>CLI: sin cambios
        else Nuevo o modificado
            CS-->>CLI: recurso en pendiente + trabajo en cola
        end
        CLI-->>U: resumen: creados / actualizados / sin cambios
    end
```

Frontmatter opcional para que un `.md` diga a dónde va:

```markdown
---
aula:
  cuaderno: UD-002-sh-claude-code-01
  seccion: 3
  capitulo: 12
  tipo: transcripcion        # transcripcion | sintesis | nota
---
```

Un `.md` con `tipo: sintesis` entra directo como artefacto `aprobado` y su recurso como `procesado`. Es el caso de la migración.

## 4. Procesamiento con la skill de Claude Code (vía MCP)

Es la evolución de `curso-transcripciones`: **las mismas reglas de formateo y síntesis**, pero lee y escribe en aula-viva en lugar de archivos.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant CC as Claude Code<br/>skill aula-procesar
    participant MCP as api-gateway /mcp
    participant CS as content-service
    participant DB as PostgreSQL

    U->>CC: /aula-procesar (o "procesa los pendientes del curso X")
    CC->>MCP: aula_listar_pendientes { task: format_and_summarize }
    MCP->>CS: content.jobs.list
    CS-->>CC: 3 trabajos: Sección 3 › Cap. 5, 6, 7
    loop por cada trabajo
        CC->>MCP: aula_tomar_trabajo { job_id }
        MCP->>CS: content.jobs.claim
        CS->>DB: UPDATE … WHERE id = ? AND status = queued<br/>(FOR UPDATE SKIP LOCKED) · lease 15 min
        CS-->>CC: texto crudo + contexto + plantilla
        CC->>CC: Paso 1: formatear (limpieza moderada, sin inventar)
        CC->>MCP: aula_guardar_artefacto { kind: formatted_transcript }
        CC->>CC: Paso 2: síntesis (Conceptos clave + Puntos clave)
        CC->>MCP: aula_guardar_artefacto { kind: summary }
        CC->>MCP: aula_completar_trabajo { job_id }
        CS->>DB: job completado · source procesado · artefactos en borrador
    end
    CC-->>U: 3 capítulos procesados, listos para revisar en la web
```

Qué cambia respecto de la skill actual:

| Skill actual (`curso-transcripciones`) | Skill nueva (`aula-procesar`) |
|---|---|
| Busca `modulo/NN.md` con Glob y pregunta si hay ambigüedad | `aula_listar_pendientes` ya trae el destino exacto |
| Sobrescribe la transcripción cruda al formatear | El crudo se conserva; el formateo es otro artefacto |
| Crea `NN_sintesis.md` | Artefacto `sintesis` en `borrador` |
| Inserta la síntesis en el archivo de sección con un script Python | No hace falta: la vista de sección se calcula al leer |
| No deja rastro de qué se procesó | Estados, intentos, errores y versiones en la base de datos |

Las **reglas de redacción** (no inventar, limpieza moderada, 4 a 8 conceptos clave, puntos clave memorables) se mantienen tal cual. Se recomienda que la plantilla viva en el **catálogo de tareas** del `content-service` y que `aula_tomar_trabajo` la devuelva. Así la skill y el worker de la fase 6 usan exactamente el mismo prompt.

## 5. Libro en PDF

Implementado (fase 4). Detalle en [13-libros-pdf.md](13-libros-pdf.md).

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA
    participant GW as api-gateway
    participant CS as content-service
    participant W as worker
    participant CC as Claude Code (skill)

    U->>SPA: Crea un material «Libro» y sube el PDF
    SPA->>GW: POST /api/materials/:id/book/pdf
    GW->>GW: guarda el archivo en el volumen files
    GW->>CS: metadatos → recurso pdf + trabajo extract_pdf_outline (worker_local)
    W->>CS: toma el trabajo (pregunta cada 5 s)
    W->>W: bookmarks, números impresos, texto e imágenes por página
    W->>CS: páginas en lotes (source_pages, source_page_images) y estructura propuesta
    alt El PDF no trae índice
        U->>SPA: Pega el índice, o se lo pide a Claude Code
        CC->>CS: propose_book_outline → aula_proponer_estructura
    end
    U->>SPA: Corrige títulos y páginas, y confirma
    SPA->>CS: POST /api/materials/:id/book/confirm (vía gateway)
    CS->>CS: nodos con page_start/page_end y un recurso hijo por capítulo
    CS->>CS: encola translate_book_chapter (por capítulo) y generate_study_guide
    CC->>CS: procesa como en el flujo 4: traducción + preguntas guía, en borrador
    U->>SPA: Aprueba en Revisión
```

## 6. Documentación oficial desde una URL

🔜 Propuesta de la fase 5: todavía no está implementada.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA
    participant CS as content-service
    participant W as worker
    participant WEB as Sitio de docs
    participant CC as Claude Code (skill)

    U->>SPA: Nuevo cuaderno "documentacion" con https://docs.nestjs.com
    SPA->>CS: ingest { kind: url } → trabajo discover_docs
    W->>WEB: GET /llms.txt → si no hay: /sitemap.xml → si no hay: navegación del HTML
    W->>CS: lista de páginas candidatas (título, URL, sección del sitio)
    CC->>CS: proponer ruta de aprendizaje: agrupa páginas en módulos<br/>(Fundamentos, Conceptos, Guías, Referencia, Avanzado)
    CS-->>SPA: árbol propuesto con casillas
    U->>SPA: Marca qué estudiar y reordena
    loop por página elegida
        W->>WEB: GET página (respetando robots.txt y con pausas)
        W->>CS: snapshot en Markdown + checksum + fetched_at → summarize_doc_page
    end
    CC->>CS: síntesis con la plantilla de documentación (ver 06)
    Note over W,WEB: Periódicamente: detect_doc_changes compara checksums<br/>y marca "la documentación cambió"
```

## 7. Preguntas y pruebas (fase 6)

Implementado. Detalle en [14-pruebas-y-dominio.md](14-pruebas-y-dominio.md).

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA
    participant CS as content-service (vía gateway)
    participant CC as Claude Code (skill)

    U->>SPA: Pide preguntas de unos capítulos
    SPA->>CS: POST /api/materials/:id/questions/generate
    CS->>CS: encola generate_quiz desde el recurso o el texto escrito (el recurso no cambia de estado)
    CC->>CS: aula_tomar_trabajo → texto + conceptos y enunciados que ya existen
    CC->>CS: aula_guardar_preguntas → valida y guarda en draft
    CC->>CS: aula_completar_trabajo
    U->>SPA: Aprueba, edita o descarta en Revisión
    U->>SPA: Empieza una prueba (receta o rápida)
    SPA->>CS: POST /api/quiz-sessions
    CS->>CS: sortea preguntas approved según la estrategia y fija el plazo
    loop por pregunta
        U->>SPA: Responde
        SPA->>CS: PUT /api/quiz-sessions/:id/items/:itemId
        CS-->>SPA: feedback (o al final, si feedbackMode es end)
    end
    SPA->>CS: POST /api/quiz-sessions/:id/submit → nota y qué repasar
    U->>SPA: «Qué reforzar» → practicar los puntos débiles (weak_first)
```

## 8. Flashcards (fase 6)

🔜 Propuesta: todavía no está implementada.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SPA as SPA
    participant CS as content-service
    participant P as Procesador (skill o worker_api)

    U->>SPA: En un capítulo o sección aprobados: "Generar flashcards"
    SPA->>CS: POST /api/notebooks/:id/generate { kind: flashcards, nodeIds }
    CS->>CS: encolar generate_flashcards con las síntesis aprobadas como entrada
    P->>CS: tomar trabajo → crear tarjetas con source_refs (capítulo, página, minuto)
    CS-->>SPA: tarjetas nuevas en estado "nueva"
    U->>SPA: Estudia: el algoritmo FSRS programa el próximo repaso
```
