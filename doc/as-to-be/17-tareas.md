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
| `PUT /api/todos/:id` | La edita. Se envía completa: el enlace que no viene se quita. Cambiar el estado la deja al final de la columna nueva. |
| `POST /api/todos/:id/move` | `{ status, beforeId }`: la deja en esa columna, delante de `beforeId` (nulo: al final). |
| `DELETE /api/todos/:id` | La borra. |

`TodoService` (`content-service/todo/`) comprueba que lo enlazado sea de la persona. Al mover, bloquea sus tareas y renumera la columna; la regla pura es `placeBefore` (`todo-rules.ts`). Se usa `beforeId` y no un número de posición porque la pantalla puede estar filtrada por cuaderno.

## Interfaz

`TodoPage.tsx`, en `/tareas`, y el formulario en `TodoForm.tsx`:

- **Tablero** (cuatro columnas) o **Tabla** (`?vista=tabla`, agrupada por estado). En las dos se arrastra entre estados y dentro del mismo.
- Cada tarea tiene un selector de estado, para hacer lo mismo con el teclado o en el teléfono: el arrastre del navegador no funciona con el dedo.
- `?de=<cuaderno>` filtra por cuaderno, con sus materiales y capítulos.
- **📋 Agregar a tareas**, en la página del cuaderno, del material y del capítulo, abre el formulario con el enlace puesto (`?cuaderno=`, `?material=` o `?capitulo=`). Sin título, la tarea se llama como lo enlazado.
- Hecho se ordena por fecha de término y muestra las últimas 10.
- El cambio se ve al instante. Si el servidor lo rechaza, se avisa y se vuelve a pedir la lista.

Los nombres y las direcciones de lo enlazado salen del catálogo (`studio/todos.ts`), con claves que llevan el tipo: un cuaderno anterior a la fase 2.5 tiene el mismo id que su material.

## Límites

- Reordenar dentro de una columna solo se puede arrastrando.
- No hay fechas límite, prioridades ni avisos.
