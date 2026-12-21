/**
 * Entidades del esquema `content` (el esquema lo pone la conexión: `schema: 'content'`).
 * Las tablas y restricciones las crea la migración CreateContentTables; aquí solo
 * se describen las columnas para TypeORM (`synchronize: false`).
 */
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { SourceMetadata } from '../contracts/book.contracts.js';
import type { TodoStatus } from '../contracts/todo.contracts.js';
import type {
  ArtifactKind,
  AttachmentKind,
  JobProcessor,
  JobStatus,
  JobTask,
  MaterialStatus,
  NodeKind,
  Priority,
  ReviewStatus,
  SourceChannel,
  SourceKind,
  SourceStatus,
} from '../contracts/content.contracts.js';
import type {
  BankStatus,
  QuestionType,
  QuizConfig,
  QuizSessionStatus,
  QuizSettings,
  SelectionStrategy,
  SourceRef,
} from '../contracts/study.contracts.js';
import type { OutlineImporter, TemplateField, TemplateLevel } from '../contracts/template.contracts.js';

@Entity('categories')
export class Category {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ type: 'varchar', length: 120 }) slug: string;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ type: 'integer', default: 0 }) position: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Fila del roadmap tal como se escribió (textos de la tabla, sin el enlace al curso). */
export interface RoadmapMetadata {
  title: string;
  shortTitle: string;
  author: string;
  url: string;
  category: string;
  priority: string;
  status: string;
  note: string;
}

/**
 * Campos de `materials.metadata`: los de la plantilla (`courseUrl`, `author`...) y, desde la
 * fase 1, los textos originales de los .md, para mostrar exactamente lo mismo que antes
 * aunque un texto no tenga equivalente en los enums (`status`, `started_at`).
 */
export interface MaterialMetadata {
  /** Texto de la columna Estado de `_index.md` (`en curso`, `terminado`...). */
  statusText?: string;
  /** Texto de la columna Inicio cuando no es una fecha `YYYY-MM-DD`. */
  startDateText?: string;
  /** Fila del roadmap, si el material está en el roadmap (`roadmap_position` no es null). */
  roadmap?: RoadmapMetadata;
  [key: string]: unknown;
}

/** El tema que se estudia (fase 2.5, D8): agrupa materiales de cualquier plantilla. */
@Entity('notebooks')
export class Notebook {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'category_id', type: 'uuid', nullable: true }) categoryId: string | null;
  @Column({ type: 'varchar', length: 120 }) slug: string;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'integer', default: 0 }) position: number;
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` }) metadata: Record<string, unknown>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Tipo de material como dato: niveles, recursos, trabajos y campos. `ownerId` null: del sistema. */
@Entity('material_templates')
export class MaterialTemplate {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid', nullable: true }) ownerId: string | null;
  @Column({ type: 'varchar', length: 40 }) key: string;
  @Column({ type: 'varchar', length: 80 }) name: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'varchar', length: 16, nullable: true }) icon: string | null;
  @Column({ name: 'code_prefix', type: 'varchar', length: 8 }) codePrefix: string;
  @Column({ name: 'outline_import', type: 'varchar', length: 20, nullable: true }) outlineImport: OutlineImporter | null;
  @Column({ type: 'jsonb' }) levels: TemplateLevel[];
  @Column({ type: 'jsonb', default: () => `'[]'::jsonb` }) fields: TemplateField[];
  @Column({ type: 'integer', default: 0 }) position: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Una fuente de estudio con estructura propia (curso, libro, documentación) dentro de un cuaderno. */
@Entity('materials')
export class Material {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** Copia del dueño del cuaderno: el código es único por dueño. */
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'notebook_id', type: 'uuid' }) notebookId: string;
  @Column({ name: 'template_id', type: 'uuid' }) templateId: string;
  @Column({ type: 'varchar', length: 120, nullable: true }) code: string | null;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ name: 'short_title', type: 'varchar', length: 120, nullable: true }) shortTitle: string | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'varchar', length: 20 }) status: MaterialStatus;
  @Column({ type: 'varchar', length: 10, nullable: true }) priority: Priority | null;
  /** `date` llega como texto `YYYY-MM-DD` desde pg. */
  @Column({ name: 'started_at', type: 'date', nullable: true }) startedAt: string | null;
  @Column({ name: 'repo_url', type: 'varchar', length: 500, nullable: true }) repoUrl: string | null;
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` }) metadata: MaterialMetadata;
  /** Posición en el roadmap; null si el material no está en el roadmap. */
  @Column({ name: 'roadmap_position', type: 'integer', nullable: true }) roadmapPosition: number | null;
  @Column({ type: 'integer', default: 0 }) position: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('outline_nodes')
export class OutlineNode {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'parent_id', type: 'uuid', nullable: true }) parentId: string | null;
  @Column({ type: 'varchar', length: 20 }) kind: NodeKind;
  @Column({ type: 'varchar', length: 200, nullable: true }) slug: string | null;
  @Column({ type: 'integer', nullable: true }) number: number | null;
  @Column({ type: 'varchar', length: 300 }) title: string;
  @Column({ type: 'integer', default: 0 }) position: number;
  @Column({ name: 'page_start', type: 'integer', nullable: true }) pageStart: number | null;
  @Column({ name: 'page_end', type: 'integer', nullable: true }) pageEnd: number | null;
  @Column({ type: 'varchar', length: 1000, nullable: true }) url: string | null;
  /** D11-a: cuándo se marcó como leído. Se escribe con SQL directo (no es editar la estructura). */
  @Column({ name: 'read_at', type: 'timestamptz', nullable: true }) readAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('sources')
export class Source {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ name: 'parent_source_id', type: 'uuid', nullable: true }) parentSourceId: string | null;
  @Column({ type: 'varchar', length: 20 }) kind: SourceKind;
  @Column({ type: 'varchar', length: 20 }) channel: SourceChannel;
  @Column({ type: 'varchar', length: 300 }) title: string;
  @Column({ name: 'raw_text', type: 'text', nullable: true }) rawText: string | null;
  @Column({ type: 'varchar', length: 1000, nullable: true }) url: string | null;
  @Column({ name: 'origin_path', type: 'varchar', length: 500, nullable: true }) originPath: string | null;
  @Column({ type: 'char', length: 64, nullable: true }) checksum: string | null;
  @Column({ type: 'varchar', length: 20 }) status: SourceStatus;
  @Column({ name: 'status_reason', type: 'text', nullable: true }) statusReason: string | null;
  @Column({ name: 'fetched_at', type: 'timestamptz', nullable: true }) fetchedAt: Date | null;
  /** Archivo de un recurso `pdf` (fase 4, D12-b). */
  @Column({ name: 'file_id', type: 'uuid', nullable: true }) fileId: string | null;
  /** Lo que el worker sabe del archivo: páginas, si trae texto, la estructura propuesta. */
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` }) metadata: SourceMetadata;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('artifacts')
export class Artifact {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** Artefacto de un material; null si es transversal del cuaderno (`notebookId`). */
  @Column({ name: 'material_id', type: 'uuid', nullable: true }) materialId: string | null;
  @Column({ name: 'notebook_id', type: 'uuid', nullable: true }) notebookId: string | null;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ name: 'source_id', type: 'uuid', nullable: true }) sourceId: string | null;
  @Column({ name: 'job_id', type: 'uuid', nullable: true }) jobId: string | null;
  @Column({ type: 'varchar', length: 30 }) kind: ArtifactKind;
  @Column({ type: 'varchar', length: 200, nullable: true }) slug: string | null;
  @Column({ type: 'varchar', length: 300 }) title: string;
  @Column({ name: 'content_md', type: 'text', nullable: true }) contentMd: string | null;
  @Column({ name: 'content_json', type: 'jsonb', nullable: true }) contentJson: unknown;
  @Column({ type: 'integer', default: 1 }) version: number;
  @Column({ name: 'is_current', type: 'boolean', default: true }) isCurrent: boolean;
  @Column({ name: 'review_status', type: 'varchar', length: 20 }) reviewStatus: ReviewStatus;
  @Column({ name: 'generated_by', type: 'varchar', length: 60 }) generatedBy: string;
  @Column({ name: 'source_refs', type: 'jsonb', nullable: true }) sourceRefs: unknown;
  @Column({ name: 'origin_path', type: 'varchar', length: 500, nullable: true }) originPath: string | null;
  @Column({ type: 'char', length: 64, nullable: true }) checksum: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('processing_jobs')
export class ProcessingJob {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'source_id', type: 'uuid', nullable: true }) sourceId: string | null;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ type: 'varchar', length: 40 }) task: JobTask;
  @Column({ type: 'varchar', length: 20 }) processor: JobProcessor;
  @Column({ type: 'varchar', length: 20, default: 'queued' }) status: JobStatus;
  @Column({ type: 'integer', default: 0 }) priority: number;
  @Column({ type: 'integer', default: 0 }) attempts: number;
  @Column({ name: 'max_attempts', type: 'integer', default: 3 }) maxAttempts: number;
  @Column({ name: 'locked_by', type: 'varchar', length: 120, nullable: true }) lockedBy: string | null;
  @Column({ name: 'lease_until', type: 'timestamptz', nullable: true }) leaseUntil: Date | null;
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` }) payload: Record<string, unknown>;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'started_at', type: 'timestamptz', nullable: true }) startedAt: Date | null;
  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true }) finishedAt: Date | null;
}

/** Archivo guardado por el api-gateway con `@nestjs/storage` (D10-c): aquí solo su referencia. */
@Entity({ name: 'files' })
export class StoredFile {
  /** Es también el nombre del archivo en el disco (ver `storageKey`). */
  @Column({ type: 'uuid', primary: true }) id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'storage_key', type: 'varchar', length: 1024 }) storageKey: string;
  /** Nombre original, saneado; solo es un dato, nunca forma una ruta. */
  @Column({ type: 'varchar', length: 255 }) filename: string;
  /** El tipo detectado por sus primeros bytes, o `application/octet-stream`. */
  @Column({ name: 'content_type', type: 'varchar', length: 255 }) contentType: string;
  /** bigint: TypeORM lo entrega como texto. */
  @Column({ name: 'size_bytes', type: 'bigint' }) sizeBytes: string;
  @Column({ type: 'char', length: 64, nullable: true }) sha256: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

/** Archivo o enlace adjunto a un capítulo (o al material, si `nodeId` es null). */
@Entity({ name: 'attachments' })
export class Attachment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ type: 'varchar', length: 10 }) kind: AttachmentKind;
  @Column({ name: 'file_id', type: 'uuid', nullable: true }) fileId: string | null;
  @Column({ type: 'varchar', length: 2000, nullable: true }) url: string | null;
  @Column({ type: 'varchar', length: 300 }) title: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'integer', default: 0 }) position: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Una visita a la página de un capítulo, con su tiempo activo (D11-a). */
@Entity({ name: 'reading_sessions' })
export class ReadingSession {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'node_id', type: 'uuid' }) nodeId: string;
  @CreateDateColumn({ name: 'started_at', type: 'timestamptz' }) startedAt: Date;
  @Column({ name: 'last_seen_at', type: 'timestamptz', default: () => 'now()' }) lastSeenAt: Date;
  @Column({ name: 'active_seconds', type: 'integer', default: 0 }) activeSeconds: number;
  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true }) finishedAt: Date | null;
}

/** Texto de una página de un PDF (D12-b). `page`: índice en el archivo; `label`: número impreso (D12-f). */
@Entity({ name: 'source_pages' })
export class SourcePage {
  @Column({ name: 'source_id', type: 'uuid', primary: true }) sourceId: string;
  @Column({ type: 'integer', primary: true }) page: number;
  @Column({ type: 'varchar', length: 40, nullable: true }) label: string | null;
  @Column({ type: 'text', default: '' }) text: string;
}

/** Imagen de una página de un PDF (fase 4): un PNG en `files`, en su orden dentro de la página. */
@Entity({ name: 'source_page_images' })
export class SourcePageImage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'source_id', type: 'uuid' }) sourceId: string;
  @Column({ type: 'integer' }) page: number;
  @Column({ type: 'integer' }) position: number;
  @Column({ name: 'file_id', type: 'uuid' }) fileId: string;
  @Column({ type: 'integer' }) width: number;
  @Column({ type: 'integer' }) height: number;
}

/** Lo que se mide (fase 6, D13-a): una idea de un capítulo, con las páginas donde se explica. */
@Entity({ name: 'concepts' })
export class Concept {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ name: 'job_id', type: 'uuid', nullable: true }) jobId: string | null;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ name: 'source_refs', type: 'jsonb', default: () => `'[]'::jsonb` }) sourceRefs: SourceRef[];
  @Column({ name: 'review_status', type: 'varchar', length: 20, default: 'draft' }) reviewStatus: BankStatus;
  @Column({ type: 'integer', default: 0 }) position: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

/** Pregunta del banco (fase 6): solo las `approved` entran en las pruebas. */
@Entity({ name: 'questions' })
export class Question {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ name: 'job_id', type: 'uuid', nullable: true }) jobId: string | null;
  @Column({ type: 'varchar', length: 20 }) type: QuestionType;
  @Column({ type: 'text' }) stem: string;
  @Column({ type: 'smallint', default: 2 }) difficulty: number;
  /** El complemento que se muestra siempre, también al acertar. */
  @Column({ type: 'text', default: '' }) explanation: string;
  @Column({ name: 'source_refs', type: 'jsonb', default: () => `'[]'::jsonb` }) sourceRefs: SourceRef[];
  @Column({ name: 'review_status', type: 'varchar', length: 20, default: 'draft' }) reviewStatus: BankStatus;
  @Column({ type: 'integer', default: 1 }) version: number;
  @Column({ type: 'char', length: 64 }) checksum: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Alternativa de una pregunta, con el feedback de elegirla (D13-b). */
@Entity({ name: 'question_options' })
export class QuestionOption {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'question_id', type: 'uuid' }) questionId: string;
  @Column({ type: 'smallint' }) position: number;
  @Column({ type: 'text' }) text: string;
  @Column({ name: 'is_correct', type: 'boolean' }) isCorrect: boolean;
  @Column({ type: 'text' }) feedback: string;
}

@Entity({ name: 'question_concepts' })
export class QuestionConcept {
  @Column({ name: 'question_id', type: 'uuid', primary: true }) questionId: string;
  @Column({ name: 'concept_id', type: 'uuid', primary: true }) conceptId: string;
  @Column({ type: 'real', default: 1 }) weight: number;
}

/** Receta de prueba (fase 6, iteración 2, D13-c): lo que se filtra en columnas, el resto en `settings`. */
@Entity({ name: 'quiz_blueprints' })
export class QuizBlueprint {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ name: 'question_count', type: 'smallint' }) questionCount: number;
  @Column({ name: 'time_limit_seconds', type: 'integer', nullable: true }) timeLimitSeconds: number | null;
  @Column({ name: 'scope_node_ids', type: 'uuid', array: true, default: () => `'{}'` }) scopeNodeIds: string[];
  @Column({ name: 'selection_strategy', type: 'varchar', length: 20, default: 'random' }) selectionStrategy: SelectionStrategy;
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` }) settings: Partial<QuizSettings>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Una prueba rendida (D13-d, D13-e): copia de la configuración y el plazo que fija el servidor. */
@Entity({ name: 'quiz_sessions' })
export class QuizSession {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ name: 'material_id', type: 'uuid' }) materialId: string;
  @Column({ name: 'blueprint_id', type: 'uuid', nullable: true }) blueprintId: string | null;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ name: 'config_snapshot', type: 'jsonb' }) config: QuizConfig;
  @Column({ type: 'varchar', length: 20, default: 'in_progress' }) status: QuizSessionStatus;
  @Column({ type: 'jsonb', default: () => `'[]'::jsonb` }) warnings: string[];
  @Column({ name: 'started_at', type: 'timestamptz', default: () => 'now()' }) startedAt: Date;
  @Column({ name: 'deadline_at', type: 'timestamptz', nullable: true }) deadlineAt: Date | null;
  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true }) submittedAt: Date | null;
  @Column({ name: 'question_total', type: 'smallint' }) questionTotal: number;
  @Column({ name: 'correct_count', type: 'smallint', default: 0 }) correctCount: number;
  @Column({ type: 'real', nullable: true }) score: number | null;
}

/** Pregunta sorteada en una prueba, con el orden de sus alternativas y la respuesta. */
@Entity({ name: 'quiz_session_items' })
export class QuizSessionItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'session_id', type: 'uuid' }) sessionId: string;
  @Column({ name: 'question_id', type: 'uuid' }) questionId: string;
  @Column({ name: 'question_version', type: 'integer' }) questionVersion: number;
  @Column({ type: 'smallint' }) position: number;
  @Column({ name: 'option_order', type: 'uuid', array: true }) optionOrder: string[];
  @Column({ name: 'selected_option_ids', type: 'uuid', array: true, nullable: true }) selectedOptionIds: string[] | null;
  @Column({ name: 'is_correct', type: 'boolean', nullable: true }) isCorrect: boolean | null;
  @Column({ name: 'answered_at', type: 'timestamptz', nullable: true }) answeredAt: Date | null;
  @Column({ name: 'time_spent_ms', type: 'integer', nullable: true }) timeSpentMs: number | null;
}

/** Tarea del tablero (D16). Se refiere, como mucho, a un cuaderno, un material o un capítulo. */
@Entity('todos')
export class Todo {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'text', default: '' }) description: string;
  @Column({ type: 'varchar', length: 20, default: 'backlog' }) status: TodoStatus;
  @Column({ type: 'integer', default: 0 }) position: number;
  @Column({ name: 'notebook_id', type: 'uuid', nullable: true }) notebookId: string | null;
  @Column({ name: 'material_id', type: 'uuid', nullable: true }) materialId: string | null;
  @Column({ name: 'node_id', type: 'uuid', nullable: true }) nodeId: string | null;
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true }) completedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

export const CONTENT_ENTITIES = [
  Todo,
  QuizBlueprint,
  QuizSession,
  QuizSessionItem,
  Concept,
  Question,
  QuestionOption,
  QuestionConcept,
  SourcePage,
  SourcePageImage,
  Category,
  Notebook,
  MaterialTemplate,
  Material,
  OutlineNode,
  Source,
  Artifact,
  ProcessingJob,
  StoredFile,
  Attachment,
  ReadingSession,
];
