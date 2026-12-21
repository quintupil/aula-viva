import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ContentPatterns, type OwnedPayload } from '../../contracts/content.contracts.js';
import type { BulkTodosDto, MoveTodoDto, MoveTodosDto, SaveTodoDto, TodoIdsDto } from '../../contracts/todo.contracts.js';
import { TodoService } from './todo.service.js';

type WithId = OwnedPayload & { id: string };

/** Mensajes del tablero de tareas (D16). */
@Controller()
export class TodoController {
  constructor(private readonly todos: TodoService) {}

  @MessagePattern(ContentPatterns.todosList)
  list(@Payload() { ownerId }: OwnedPayload) {
    return this.todos.list(ownerId);
  }

  @MessagePattern(ContentPatterns.todoCreate)
  create(@Payload() { ownerId, dto }: OwnedPayload & { dto: SaveTodoDto }) {
    return this.todos.create(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.todoBulkCreate)
  createForNodes(@Payload() { ownerId, dto }: OwnedPayload & { dto: BulkTodosDto }) {
    return this.todos.createForNodes(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.todoUpdate)
  update(@Payload() { ownerId, id, dto }: WithId & { dto: SaveTodoDto }) {
    return this.todos.update(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.todoMove)
  move(@Payload() { ownerId, id, dto }: WithId & { dto: MoveTodoDto }) {
    return this.todos.move(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.todoDelete)
  remove(@Payload() { ownerId, id }: WithId) {
    return this.todos.remove(ownerId, id);
  }

  @MessagePattern(ContentPatterns.todoBulkMove)
  moveMany(@Payload() { ownerId, dto }: OwnedPayload & { dto: MoveTodosDto }) {
    return this.todos.moveMany(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.todoBulkDelete)
  removeMany(@Payload() { ownerId, dto }: OwnedPayload & { dto: TodoIdsDto }) {
    return this.todos.removeMany(ownerId, dto);
  }
}
