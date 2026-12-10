import type { MigrationInterface, QueryRunner } from 'typeorm';

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

// Copias fijas de los enums al momento de esta migración (ver CreateContentTables).
const JOB_TASKS = [
  'format_and_summarize',
  'extract_pdf_outline',
  'extract_pdf_text',
  'summarize_book_chapter',
  'discover_docs',
  'capture_doc_page',
  'summarize_doc_page',
  'generate_study_guide',
  'generate_flashcards',
  'generate_quiz',
  'chunk_and_embed',
  'detect_doc_changes',
];
const JOB_PROCESSORS = ['claude_code', 'worker_local', 'worker_api'];
const JOB_STATUSES = ['queued', 'claimed', 'completed', 'failed', 'cancelled'];

/**
 * Fase 2: cola de trabajos en Postgres (ADR-02).
 *
 * - Un recurso tiene a lo sumo un trabajo activo (`queued` o `claimed`): índice único parcial.
 * - `lease_until` y `locked_by` los usará la fase 3 (tomar con FOR UPDATE SKIP LOCKED).
 * - Los recursos que la migración de la fase 1 dejó en `pending` reciben su trabajo aquí.
 */
export class CreateProcessingJobs1796864975073 implements MigrationInterface {
  name = 'CreateProcessingJobs1796864975073';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "content"."processing_jobs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "notebook_id" uuid NOT NULL,
        "source_id" uuid,
        "node_id" uuid,
        "task" varchar(40) NOT NULL,
        "processor" varchar(20) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'queued',
        "priority" integer NOT NULL DEFAULT 0,
        "attempts" integer NOT NULL DEFAULT 0,
        "max_attempts" integer NOT NULL DEFAULT 3,
        "locked_by" varchar(120),
        "lease_until" timestamptz,
        "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "error" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "started_at" timestamptz,
        "finished_at" timestamptz,
        CONSTRAINT "PK_processing_jobs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_processing_jobs_notebook" FOREIGN KEY ("notebook_id")
          REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_processing_jobs_source" FOREIGN KEY ("source_id")
          REFERENCES "content"."sources" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_processing_jobs_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_processing_jobs_task" CHECK ("task" IN (${list(JOB_TASKS)})),
        CONSTRAINT "CHK_processing_jobs_processor" CHECK ("processor" IN (${list(JOB_PROCESSORS)})),
        CONSTRAINT "CHK_processing_jobs_status" CHECK ("status" IN (${list(JOB_STATUSES)})),
        CONSTRAINT "CHK_processing_jobs_attempts" CHECK ("attempts" >= 0 AND "attempts" <= "max_attempts")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_processing_jobs_active_source" ON "content"."processing_jobs" ("source_id") WHERE "status" IN ('queued', 'claimed')`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_processing_jobs_next" ON "content"."processing_jobs" ("status", "processor", "priority" DESC, "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_processing_jobs_notebook" ON "content"."processing_jobs" ("notebook_id", "created_at" DESC)`,
    );

    await queryRunner.query(`ALTER TABLE "content"."artifacts" ADD "job_id" uuid`);
    await queryRunner.query(`
      ALTER TABLE "content"."artifacts" ADD CONSTRAINT "FK_artifacts_job"
        FOREIGN KEY ("job_id") REFERENCES "content"."processing_jobs" ("id") ON DELETE SET NULL
    `);

    // Transcripciones que quedaron pendientes en la migración de la fase 1: entran a la cola.
    await queryRunner.query(`
      INSERT INTO "content"."processing_jobs" ("notebook_id", "source_id", "node_id", "task", "processor")
      SELECT s."notebook_id", s."id", s."node_id", 'format_and_summarize', 'claude_code'
      FROM "content"."sources" s
      WHERE s."status" = 'pending' AND s."kind" = 'transcript'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "content"."artifacts" DROP CONSTRAINT "FK_artifacts_job"`);
    await queryRunner.query(`ALTER TABLE "content"."artifacts" DROP COLUMN "job_id"`);
    await queryRunner.query(`DROP TABLE "content"."processing_jobs"`);
  }
}
