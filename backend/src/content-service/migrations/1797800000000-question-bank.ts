import type { MigrationInterface, QueryRunner } from 'typeorm';

const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'true_false', 'open'];
const BANK_STATUSES = ['draft', 'approved', 'retired'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Fase 6, iteración 1 (doc/as-to-be/14-pruebas-y-dominio.md, D13-a, D13-b y D13-g): el banco
 * de preguntas.
 *
 * - `concepts`: lo que se mide, por capítulo. Único por nombre (sin mayúsculas) en su capítulo.
 * - `questions`: el banco. Solo las `approved` se sortean (iteración 2). `checksum` es el del
 *   enunciado normalizado: no se repite en el material entre las no retiradas.
 * - `question_options`: alternativas, cada una con su feedback.
 * - `question_concepts`: qué conceptos evalúa cada pregunta (n:m).
 *
 * `job_id` es el trabajo `generate_quiz` que las guardó: si el trabajo se libera sin terminar,
 * se borran sus borradores. La tarea `generate_quiz` ya estaba en el CHECK de `processing_jobs`.
 */
export class QuestionBank1797800000000 implements MigrationInterface {
  name = 'QuestionBank1797800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "content"."concepts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "material_id" uuid NOT NULL,
        "node_id" uuid,
        "job_id" uuid,
        "name" varchar(120) NOT NULL,
        "description" text,
        "source_refs" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "review_status" varchar(20) NOT NULL DEFAULT 'draft',
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_concepts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_concepts_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_concepts_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_concepts_job" FOREIGN KEY ("job_id")
          REFERENCES "content"."processing_jobs" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_concepts_review_status" CHECK ("review_status" IN (${list(BANK_STATUSES)}))
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_concepts_name" ON "content"."concepts" ("material_id", "node_id", lower("name")) NULLS NOT DISTINCT`,
    );

    await q.query(`
      CREATE TABLE "content"."questions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "material_id" uuid NOT NULL,
        "node_id" uuid,
        "job_id" uuid,
        "type" varchar(20) NOT NULL,
        "stem" text NOT NULL,
        "difficulty" smallint NOT NULL DEFAULT 2,
        "explanation" text NOT NULL DEFAULT '',
        "source_refs" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "review_status" varchar(20) NOT NULL DEFAULT 'draft',
        "version" integer NOT NULL DEFAULT 1,
        "checksum" char(64) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_questions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_questions_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_questions_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_questions_job" FOREIGN KEY ("job_id")
          REFERENCES "content"."processing_jobs" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_questions_type" CHECK ("type" IN (${list(QUESTION_TYPES)})),
        CONSTRAINT "CHK_questions_review_status" CHECK ("review_status" IN (${list(BANK_STATUSES)})),
        CONSTRAINT "CHK_questions_difficulty" CHECK ("difficulty" BETWEEN 1 AND 3)
      )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_questions_checksum" ON "content"."questions" ("material_id", "checksum") WHERE "review_status" <> 'retired'`,
    );
    await q.query(`CREATE INDEX "IDX_questions_node" ON "content"."questions" ("node_id", "review_status")`);
    await q.query(`CREATE INDEX "IDX_questions_job" ON "content"."questions" ("job_id")`);

    await q.query(`
      CREATE TABLE "content"."question_options" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "question_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "text" text NOT NULL,
        "is_correct" boolean NOT NULL,
        "feedback" text NOT NULL,
        CONSTRAINT "PK_question_options" PRIMARY KEY ("id"),
        CONSTRAINT "FK_question_options_question" FOREIGN KEY ("question_id")
          REFERENCES "content"."questions" ("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_question_options_position" UNIQUE ("question_id", "position")
      )`);

    await q.query(`
      CREATE TABLE "content"."question_concepts" (
        "question_id" uuid NOT NULL,
        "concept_id" uuid NOT NULL,
        "weight" real NOT NULL DEFAULT 1,
        CONSTRAINT "PK_question_concepts" PRIMARY KEY ("question_id", "concept_id"),
        CONSTRAINT "FK_question_concepts_question" FOREIGN KEY ("question_id")
          REFERENCES "content"."questions" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_question_concepts_concept" FOREIGN KEY ("concept_id")
          REFERENCES "content"."concepts" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_question_concepts_weight" CHECK ("weight" > 0 AND "weight" <= 1)
      )`);
    await q.query(`CREATE INDEX "IDX_question_concepts_concept" ON "content"."question_concepts" ("concept_id")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "content"."question_concepts"`);
    await q.query(`DROP TABLE "content"."question_options"`);
    await q.query(`DROP TABLE "content"."questions"`);
    await q.query(`DROP TABLE "content"."concepts"`);
  }
}
