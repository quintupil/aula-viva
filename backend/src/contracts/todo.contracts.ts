import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';

/**
 * Tablero de tareas (D16, doc/as-to-be/17-tareas.md): lo que la persona quiere hacer. No tiene
 * relación con `JobTask`, que son los trabajos de la cola.
 */

/** Columnas del tablero, en orden. Etiquetas: Backlog, Por hacer, Haciendo y Hecho. */
export const TODO_STATUSES = ['backlog', 'todo', 'doing', 'done'] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

export interface TodoView {
  id: string;
  title: string;
  description: string;
  status: TodoStatus;
  /** Orden dentro de su columna. */
  position: number;
  /** A qué se refiere: como mucho uno de los tres. */
  notebookId: string | null;
  materialId: string | null;
  nodeId: string | null;
  /** Cuándo pasó a Hecho; null en las demás columnas. */
  completedAt: string | null;
  createdAt: string;
}

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const present = (_o: unknown, value: unknown) => value !== null && value !== undefined;

/** Crear o editar (el formulario se envía completo: lo que no viene se quita, salvo el estado). */
export class SaveTodoDto {
  @Transform(trim) @IsString() @MinLength(1, { message: 'Escribe qué hay que hacer' }) @MaxLength(200) title: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(5000) description?: string;
  /** Al crear, por omisión `backlog`; al editar, el que tenía. */
  @IsOptional() @IsIn(TODO_STATUSES) status?: TodoStatus;
  @ValidateIf(present) @IsUUID() notebookId?: string | null;
  @ValidateIf(present) @IsUUID() materialId?: string | null;
  @ValidateIf(present) @IsUUID() nodeId?: string | null;
}

/** Arrastrar: a qué columna y delante de qué tarea. */
export class MoveTodoDto {
  @IsIn(TODO_STATUSES) status: TodoStatus;
  /** null o ausente: al final de la columna. */
  @ValidateIf(present) @IsUUID() beforeId?: string | null;
}
