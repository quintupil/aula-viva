import type { MigrationInterface, QueryRunner } from 'typeorm';

const STRATEGIES = ['random', 'weak_first', 'unseen_first', 'spaced'];
const SESSION_STATUSES = ['in_progress', 'submitted', 'expired', 'abandoned'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Fase 6, iteración 2 (doc/as-to-be/14-pruebas-y-dominio.md, D13-c, D13-d y D13-e): las pruebas.
 *
 * - `quiz_blueprints`: recetas guardadas. Lo que se filtra va en columnas; el resto, en `settings`.
 * - `quiz_sessions`: cada prueba rendida, con la copia de su configuración (`config_snapshot`) y el
 *   plazo que fija el servidor (`deadline_at`). Una sola `in_progress` por persona y receta.
 * - `quiz_session_items`: las preguntas sorteadas, en orden, con la versión mostrada, el orden de
 *   las alternativas y la respuesta.
 *
 * `owner_id` apunta a `auth.users` sin clave foránea, como en el resto del esquema `content`.
 */
export class QuizSessions1797900000000 implements MigrationInterface {
  name = 'QuizSessions1797900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "content"."quiz_blueprints" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "material_id" uuid NOT NULL,
        "name" varchar(120) NOT NULL,
        "question_count" smallint NOT NULL,
        "time_limit_seconds" integer,
        "scope_node_ids" uuid[] NOT NULL DEFAULT '{}',
        "selection_strategy" varchar(20) NOT NULL DEFAULT 'random',
        "settings" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_quiz_blueprints" PRIMARY KEY ("id"),
        CONSTRAINT "FK_quiz_blueprints_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_quiz_blueprints_count" CHECK ("question_count" BETWEEN 1 AND 100),
        CONSTRAINT "CHK_quiz_blueprints_time" CHECK ("time_limit_seconds" IS NULL OR "time_limit_seconds" > 0),
        CONSTRAINT "CHK_quiz_blueprints_strategy" CHECK ("selection_strategy" IN (${list(STRATEGIES)}))
      )`);
    await q.query(`CREATE INDEX "IDX_quiz_blueprints_material" ON "content"."quiz_blueprints" ("material_id", "owner_id")`);

    await q.query(`
      CREATE TABLE "content"."quiz_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "material_id" uuid NOT NULL,
        "blueprint_id" uuid,
        "name" varchar(120) NOT NULL,
        "config_snapshot" jsonb NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'in_progress',
        "warnings" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "started_at" timestamptz NOT NULL DEFAULT now(),
        "deadline_at" timestamptz,
        "submitted_at" timestamptz,
        "question_total" smallint NOT NULL,
        "correct_count" smallint NOT NULL DEFAULT 0,
        "score" real,
        CONSTRAINT "PK_quiz_sessions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_quiz_sessions_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_quiz_sessions_blueprint" FOREIGN KEY ("blueprint_id")
          REFERENCES "content"."quiz_blueprints" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_quiz_sessions_status" CHECK ("status" IN (${list(SESSION_STATUSES)})),
        CONSTRAINT "CHK_quiz_sessions_score" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 1)
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_quiz_sessions_in_progress" ON "content"."quiz_sessions" ("owner_id", "blueprint_id")
        WHERE "status" = 'in_progress' AND "blueprint_id" IS NOT NULL`,
    );
    await q.query(`CREATE INDEX "IDX_quiz_sessions_material" ON "content"."quiz_sessions" ("material_id", "owner_id", "started_at" DESC)`);

    await q.query(`
      CREATE TABLE "content"."quiz_session_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "session_id" uuid NOT NULL,
        "question_id" uuid NOT NULL,
        "question_version" integer NOT NULL,
        "position" smallint NOT NULL,
        "option_order" uuid[] NOT NULL,
        "selected_option_ids" uuid[],
        "is_correct" boolean,
        "answered_at" timestamptz,
        "time_spent_ms" integer,
        CONSTRAINT "PK_quiz_session_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_quiz_session_items_session" FOREIGN KEY ("session_id")
          REFERENCES "content"."quiz_sessions" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_quiz_session_items_question" FOREIGN KEY ("question_id")
          REFERENCES "content"."questions" ("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_quiz_session_items_question" UNIQUE ("session_id", "question_id"),
        CONSTRAINT "UQ_quiz_session_items_position" UNIQUE ("session_id", "position")
      )`);
    await q.query(`CREATE INDEX "IDX_quiz_session_items_question" ON "content"."quiz_session_items" ("question_id")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "content"."quiz_session_items"`);
    await q.query(`DROP TABLE "content"."quiz_sessions"`);
    await q.query(`DROP TABLE "content"."quiz_blueprints"`);
  }
}
