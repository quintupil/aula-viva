import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ContentPatterns as P } from '../../contracts/content.contracts.js';
import { BulkTodosDto, type BulkTodosResult, MoveTodoDto, MoveTodosDto, SaveTodoDto, TodoIdsDto, type TodosAffected, type TodoView } from '../../contracts/todo.contracts.js';
import { ContentClient } from './content-client.service.js';

/** Tablero de tareas (D16, doc/as-to-be/17-tareas.md). */
@Controller('todos')
export class TodoController {
  constructor(private readonly content: ContentClient) {}

  @Get()
  list(@CurrentUser() user: PublicUser) {
    return this.content.call<TodoView[]>(P.todosList, user.id);
  }

  @Post()
  create(@CurrentUser() user: PublicUser, @Body() dto: SaveTodoDto) {
    return this.content.call<TodoView>(P.todoCreate, user.id, { dto });
  }

  /** Una tarea por capítulo; omite los que ya tienen una sin terminar. */
  @Post('bulk')
  createForNodes(@CurrentUser() user: PublicUser, @Body() dto: BulkTodosDto) {
    return this.content.call<BulkTodosResult>(P.todoBulkCreate, user.id, { dto });
  }

  /** Mueve un grupo: un material o una sección del tablero. */
  @Post('bulk/move')
  @HttpCode(200)
  moveMany(@CurrentUser() user: PublicUser, @Body() dto: MoveTodosDto) {
    return this.content.call<TodosAffected>(P.todoBulkMove, user.id, { dto });
  }

  /** `POST` y no `DELETE`: los ids van en el cuerpo. */
  @Post('bulk/delete')
  @HttpCode(200)
  removeMany(@CurrentUser() user: PublicUser, @Body() dto: TodoIdsDto) {
    return this.content.call<TodosAffected>(P.todoBulkDelete, user.id, { dto });
  }

  @Put(':id')
  update(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveTodoDto) {
    return this.content.call<TodoView>(P.todoUpdate, user.id, { id, dto });
  }

  /** Cambia de columna o de lugar: es lo que hace arrastrar. */
  @Post(':id/move')
  @HttpCode(200)
  move(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveTodoDto) {
    return this.content.call<TodoView>(P.todoMove, user.id, { id, dto });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.content.call(P.todoDelete, user.id, { id });
  }
}
