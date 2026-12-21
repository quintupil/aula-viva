import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import type { MoveTodoDto, SaveTodoDto, TodoStatus, TodoView } from '../../contracts/todo.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Todo } from '../entities.js';
import { ownedMaterial, ownedNode, ownedNotebook } from '../studio/ownership.js';
import { completedAtFor, placeBefore } from './todo-rules.js';

const ORDER = { position: 'ASC', createdAt: 'ASC' } as const;

/** Tablero de tareas (D16, doc/as-to-be/17-tareas.md). */
@Injectable()
export class TodoService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(ownerId: string): Promise<TodoView[]> {
    return (await this.dataSource.manager.find(Todo, { where: { ownerId }, order: ORDER })).map(view);
  }

  create(ownerId: string, dto: SaveTodoDto): Promise<TodoView> {
    return this.dataSource.transaction(async (m) => {
      const target = await targetOf(m, ownerId, dto);
      const status = dto.status ?? 'backlog';
      const todo = await m.save(
        m.create(Todo, {
          ownerId,
          title: dto.title,
          description: dto.description ?? '',
          status,
          position: await endOf(m, ownerId, status),
          completedAt: completedAtFor(status, null, new Date()),
          ...target,
        }),
      );
      return view(todo);
    });
  }

  /** Cambiar el estado desde el formulario la deja al final de la columna nueva. */
  update(ownerId: string, id: string, dto: SaveTodoDto): Promise<TodoView> {
    return this.dataSource.transaction(async (m) => {
      const todo = await ownedTodo(m, ownerId, id);
      const target = await targetOf(m, ownerId, dto);
      const status = dto.status ?? todo.status;
      if (status !== todo.status) {
        Object.assign(todo, {
          status,
          position: await endOf(m, ownerId, status),
          completedAt: completedAtFor(status, todo.completedAt, new Date()),
        });
      }
      Object.assign(todo, { title: dto.title, description: dto.description ?? '', ...target });
      return view(await m.save(todo));
    });
  }

  move(ownerId: string, id: string, dto: MoveTodoDto): Promise<TodoView> {
    return this.dataSource.transaction(async (m) => {
      // Se bloquean todas las tareas de la persona, siempre en el mismo orden: dos movimientos a
      // la vez no dejan posiciones cruzadas ni se bloquean entre sí.
      const all = await m.find(Todo, { where: { ownerId }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } });
      const todo = all.find((t) => t.id === id);
      if (!todo) throw notFound();
      const column = all
        .filter((t) => t.status === dto.status)
        .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime())
        .map((t) => t.id);
      const positions = new Map(placeBefore(column, id, dto.beforeId).map((x, i) => [x, i]));
      todo.completedAt = completedAtFor(dto.status, todo.completedAt, new Date());
      todo.status = dto.status;
      for (const t of all) t.position = positions.get(t.id) ?? t.position;
      // `save` solo escribe las filas que cambiaron.
      await m.save(all.filter((t) => positions.has(t.id)));
      return view(todo);
    });
  }

  async remove(ownerId: string, id: string): Promise<{ ok: true }> {
    const { affected } = await this.dataSource.manager.delete(Todo, { id, ownerId });
    if (!affected) throw notFound();
    // Una respuesta vacía por TCP llega al gateway como error.
    return { ok: true };
  }
}

const notFound = () => rpcError(404, 'No se encontró la tarea.');

async function ownedTodo(m: EntityManager, ownerId: string, id: string): Promise<Todo> {
  const todo = await m.findOne(Todo, { where: { id, ownerId }, lock: { mode: 'pessimistic_write' } });
  if (!todo) throw notFound();
  return todo;
}

async function endOf(m: EntityManager, ownerId: string, status: TodoStatus): Promise<number> {
  return ((await m.maximum(Todo, 'position', { ownerId, status })) ?? -1) + 1;
}

/** Lo enlazado, comprobando que sea de la persona. */
async function targetOf(m: EntityManager, ownerId: string, dto: SaveTodoDto) {
  const target = { notebookId: dto.notebookId ?? null, materialId: dto.materialId ?? null, nodeId: dto.nodeId ?? null };
  if (Object.values(target).filter(Boolean).length > 1) {
    throw rpcError(400, 'Una tarea se enlaza a un cuaderno, a un material o a un capítulo, no a varios.');
  }
  if (target.notebookId) await ownedNotebook(m, ownerId, target.notebookId);
  if (target.materialId) await ownedMaterial(m, ownerId, target.materialId);
  if (target.nodeId) await ownedNode(m, ownerId, target.nodeId);
  return target;
}

const view = (t: Todo): TodoView => ({
  id: t.id,
  title: t.title,
  description: t.description,
  status: t.status,
  position: t.position,
  notebookId: t.notebookId,
  materialId: t.materialId,
  nodeId: t.nodeId,
  completedAt: t.completedAt?.toISOString() ?? null,
  createdAt: t.createdAt.toISOString(),
});
