# 17. Tablero de tareas

Decisión **D16** (2026-12-21). **Estado: implementado.**

## Qué se pide

Una lista de cosas por hacer que pase por estados, con un backlog, donde se puedan agregar cuadernos o capítulos y arrastrar de un estado a otro.

## Decisiones

| # | Decisión | Por qué |
|---|---|---|
| D16-a | Cuatro estados fijos: **Backlog** (`backlog`), **Por hacer** (`todo`), **Haciendo** (`doing`) y **Hecho** (`done`). Se puede pasar de cualquiera a cualquiera. | El backlog separa las ideas de lo próximo. Son decisiones de la persona, no un proceso con reglas. |
| D16-b | Una tarea se refiere, como mucho, a **un** cuaderno, material o capítulo; el enlace es opcional. | El capítulo ya dice de qué material y cuaderno es: guardar los tres se desactualizaría al mover un material. |
| D16-c | El estado de la tarea no cambia nada de lo enlazado, ni al revés. | «Hecho» no siempre es «leído», y el avance ya lo mide el Roadmap ([12](12-visor-de-avance.md)). |
| D16-d | En el código se llaman `todos`. | `task` ya son los trabajos de la cola (`JobTask`). |
| D16-e | El tablero **agrupa** por material y sección; el grupo no se guarda. | Agregar un curso completo crea una tarea por capítulo (más de cien). El material y la sección ya se saben por el capítulo, así que no hay columnas nuevas y las tareas anteriores también se agrupan. Una tarea por sección con una lista adentro no dejaría tener un capítulo en Haciendo y otro en Hecho. |

## Modelo

Tabla `content.todos` (migración `1798400000000-todos`):

- `status` con CHECK y `position`, el orden dentro de su columna.
- `notebook_id`, `material_id` y `node_id`, con `ON DELETE SET NULL`: si se borra lo enlazado, la tarea queda sin enlace. `CHK_todos_target` admite uno como máximo.
- `completed_at` se pone al llegar a Hecho, se conserva mientras siga ahí y se quita al salir (`CHK_todos_completed`).

## API

| Ruta | Qué hace |
|---|---|
| `GET /api/todos` | Todas las tareas, cada columna en su orden. |
| `POST /api/todos` | Crea una, al final de su columna (por omisión, Backlog). |
| `POST /api/todos/bulk` | `{ nodeIds, status?, description? }`: una tarea por capítulo, con su nombre. Omite los que ya tienen una sin terminar y responde `{ created, skipped }`. |
| `PUT /api/todos/:id` | La edita. Se envía completa: el enlace que no viene se quita. Cambiar el estado la deja al final de la columna nueva. |
| `POST /api/todos/:id/move` | `{ status, beforeId }`: la deja en esa columna, delante de `beforeId` (nulo: al final). |
| `DELETE /api/todos/:id` | La borra. |
| `POST /api/todos/bulk/move` | `{ ids, status, beforeId }`: mueve varias (hasta 1000), que quedan juntas y en ese orden. Responde `{ affected }`; omite las que ya no existen. |
| `POST /api/todos/bulk/delete` | `{ ids }`: borra varias. Responde `{ affected }`. |

`TodoService` (`content-service/todo/`) comprueba que lo enlazado sea de la persona. Al mover, bloquea sus tareas y renumera la columna; la regla pura es `placeBefore` (`todo-rules.ts`). Se usa `beforeId` y no un número de posición porque la pantalla puede estar filtrada por cuaderno.

## Interfaz

`TodoPage.tsx`, en `/tareas`, y el formulario en `TodoForm.tsx`:

- **Tablero** (cuatro columnas) o **Tabla** (`?vista=tabla`, agrupada por estado). En las dos se arrastra entre estados y dentro del mismo.
- Cada tarea tiene un selector de estado, para hacer lo mismo con el teclado o en el teléfono: el arrastre del navegador no funciona con el dedo.
- `?de=<cuaderno>` filtra por cuaderno, con sus materiales y capítulos.
- **📋 Agregar a tareas**, en la página del cuaderno, del material y del capítulo, abre el formulario con el enlace puesto (`?cuaderno=`, `?material=` o `?capitulo=`). Sin título, la tarea se llama como lo enlazado.
- **Varios capítulos a la vez:** al crear una tarea sobre un material, sus capítulos aparecen con casillas, agrupados por sección. Con dos o más se crea una tarea por capítulo. Los que ya tienen una sin terminar no se pueden marcar. La página de una sección tiene **📋 Agregar la sección a tareas** (`?material=&seccion=`), que los trae marcados.
- **Grupos** (`groupTodos` y `todoRows`, en `studio/todos.ts`): desde dos tareas del mismo material en una columna, se juntan en un grupo cerrado, con cuántas de las tareas del material están hechas en todo el tablero. Adentro van por sección, si el material tiene más de una. Un grupo o una sección se arrastra, se mueve con su selector y se borra entero (con confirmación). Va donde está su primera tarea y conserva el orden de la columna. Si un grupo tiene otras tareas intercaladas en la columna, al soltar se guarda el orden que se ve (`dropInGroups`). `?agrupar=no` muestra las tareas sueltas. Qué grupos están abiertos no se recuerda al recargar.
- **Cuadernos sin empezar** (`unstartedNotebooks`, en `studio/todos.ts`): al final del Backlog se sugieren los cuadernos con materiales pendientes, según el estado del Roadmap o, si el material no está ahí, el suyo. No son tareas guardadas: al arrastrar el cuaderno o uno de sus materiales, o con «Agregar a…», se crea su tarea. Lo que ya tiene una sin terminar no se sugiere; una tarea enlazada al cuaderno solo cuenta para lo que se llama igual que ella. La casilla del filtro los muestra u oculta y se recuerda en el navegador (`localStorage`).
- `?curso=<material>` filtra por material; su grupo parte abierto.
- Hecho se ordena por fecha de término y muestra las últimas 10 (un grupo cuenta como una).
- El cambio se ve al instante. Si el servidor lo rechaza, se avisa y se vuelve a pedir la lista.

Los nombres y las direcciones de lo enlazado salen del catálogo (`studio/todos.ts`), con claves que llevan el tipo: un cuaderno anterior a la fase 2.5 tiene el mismo id que su material.

## Límites

- Reordenar dentro de una columna solo se puede arrastrando.
- No hay fechas límite, prioridades ni avisos.
