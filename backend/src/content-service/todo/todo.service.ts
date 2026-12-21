import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Not } from 'typeorm';
import type { BulkTodosDto, BulkTodosResult, MoveTodoDto, MoveTodosDto, SaveTodoDto, TodoIdsDto, TodosAffected, TodoStatus, TodoView } from '../../contracts/todo.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Material, OutlineNode, Todo } from '../entities.js';
import { ownedMaterial, ownedNode, ownedNotebook } from '../studio/ownership.js';
import { chapterTodoTitle, completedAtFor, placeBefore } from './todo-rules.js';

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

  /**
   * Una tarea por capítulo, en el orden recibido. Los que ya tienen una sin terminar se omiten:
   * así se puede volver a agregar una sección completa sin repetir nada.
   */
  createForNodes(ownerId: string, dto: BulkTodosDto): Promise<BulkTodosResult> {
    return this.dataSource.transaction(async (m) => {
      const nodes = new Map((await m.find(OutlineNode, { where: { id: In(dto.nodeIds) } })).map((n) => [n.id, n]));
      const materialIds = [...new Set([...nodes.values()].map((n) => n.materialId))];
      const owned = await m.count(Material, { where: { id: In(materialIds), ownerId } });
      if (nodes.size !== dto.nodeIds.length || owned !== materialIds.length) throw rpcError(404, 'No se encontró alguno de los capítulos.');

      const open = new Set((await m.find(Todo, { where: { ownerId, nodeId: In(dto.nodeIds), status: Not('done') } })).map((t) => t.nodeId));
      const status = dto.status ?? 'backlog';
      const position = await endOf(m, ownerId, status);
      const completedAt = completedAtFor(status, null, new Date());
      const todos = dto.nodeIds
        .flatMap((id) => (open.has(id) ? [] : (nodes.get(id) ?? [])))
        .map((node, i) =>
          m.create(Todo, { ownerId, title: chapterTodoTitle(node), description: dto.description ?? '', status, position: position + i, completedAt, nodeId: node.id }),
        );
      await m.save(todos);
      return { created: todos.length, skipped: dto.nodeIds.length - todos.length };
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

  move(ownerId: string, id: string, { status, beforeId }: MoveTodoDto): Promise<TodoView> {
    return this.dataSource.transaction(async (m) => {
      const [todo] = await place(m, ownerId, [id], status, beforeId);
      if (!todo) throw notFound();
      return view(todo);
    });
  }

  /** Un grupo del tablero. Las que se borraron en otra pestaña se omiten. */
  moveMany(ownerId: string, { ids, status, beforeId }: MoveTodosDto): Promise<TodosAffected> {
    return this.dataSource.transaction(async (m) => ({ affected: (await place(m, ownerId, ids, status, beforeId)).length }));
  }

  async remove(ownerId: string, id: string): Promise<{ ok: true }> {
    const { affected } = await this.dataSource.manager.delete(Todo, { id, ownerId });
    if (!affected) throw notFound();
    // Una respuesta vacía por TCP llega al gateway como error.
    return { ok: true };
  }

  async removeMany(ownerId: string, { ids }: TodoIdsDto): Promise<TodosAffected> {
    const { affected } = await this.dataSource.manager.delete(Todo, { id: In(ids), ownerId });
    return { affected: affected ?? 0 };
  }
}

const notFound = () => rpcError(404, 'No se encontró la tarea.');

async function ownedTodo(m: EntityManager, ownerId: string, id: string): Promise<Todo> {
  const todo = await m.findOne(Todo, { where: { id, ownerId }, lock: { mode: 'pessimistic_write' } });
  if (!todo) throw notFound();
  return todo;
}

/** Deja las tareas en esa columna, juntas y en ese orden, delante de `beforeId`; devuelve las que existen. */
async function place(m: EntityManager, ownerId: string, ids: string[], status: TodoStatus, beforeId?: string | null): Promise<Todo[]> {
  // Se bloquean todas las tareas de la persona, siempre en el mismo orden: dos movimientos a
  // la vez no dejan posiciones cruzadas ni se bloquean entre sí.
  const all = await m.find(Todo, { where: { ownerId }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } });
  const byId = new Map(all.map((t) => [t.id, t]));
  const moving = ids.flatMap((id) => byId.get(id) ?? []);
  if (moving.length === 0) return [];
  const column = all
    .filter((t) => t.status === status)
    .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime())
    .map((t) => t.id);
  const now = new Date();
  for (const t of moving) Object.assign(t, { status, completedAt: completedAtFor(status, t.completedAt, now) });
  const positions = new Map(placeBefore(column, moving.map((t) => t.id), beforeId).map((x, i) => [x, i]));
  for (const t of all) t.position = positions.get(t.id) ?? t.position;
  // `save` solo escribe las filas que cambiaron.
  await m.save(all.filter((t) => positions.has(t.id)));
  return moving;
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
