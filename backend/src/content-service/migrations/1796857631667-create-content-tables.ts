import type { MigrationInterface, QueryRunner } from 'typeorm';

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

// Copias fijas de los enums al momento de esta migración: si los enums cambian,
// se escribe otra migración que reemplace el CHECK (una migración no cambia después).
const NOTEBOOK_TYPES = ['udemy', 'book', 'docs', 'free'];
const NOTEBOOK_STATUSES = ['planned', 'in_progress', 'paused', 'completed', 'archived'];
const PRIORITIES = ['high', 'medium', 'low'];
const NODE_KINDS = ['section', 'chapter', 'part', 'topic', 'page'];
const SOURCE_KINDS = ['transcript', 'markdown', 'pdf', 'url', 'text'];
const SOURCE_CHANNELS = ['web', 'filesystem', 'migration', 'crawler'];
const SOURCE_STATUSES = ['pending', 'processing', 'processed', 'approved', 'failed', 'discarded'];
const ARTIFACT_KINDS = [
  'formatted_transcript',
  'summary',
  'overview',
  'study_guide',
  'guiding_questions',
  'glossary',
  'mind_map',
  'reading_plan',
  'lab',
  'note',
  'notebook_summary',
];
const REVIEW_STATUSES = ['draft', 'approved', 'discarded'];

/**
 * Fase 1: tablas del dominio de cuadernos en el esquema `content`.
 *
 * - Los enums son varchar + CHECK, no tipos ENUM de Postgres: agregar o quitar
 *   un valor es reemplazar el CHECK, sin reescribir la tabla.
 * - Cada cuaderno tiene dueño (`owner_id`, decisión D5). No hay FK a users: la
 *   tabla es de auth-service y cada microservicio es dueño solo de su esquema.
 * - `files` (fase 4) y `processing_jobs` (fase 2) llegan después, con sus FKs.
 */
export class CreateContentTables1796857631667 implements MigrationInterface {
  name = 'CreateContentTables1796857631667';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "content"."categories" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "slug" varchar(120) NOT NULL,
        "name" varchar(120) NOT NULL,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_categories" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_categories_owner_slug" UNIQUE ("owner_id", "slug")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "content"."notebooks" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "category_id" uuid,
        "code" varchar(120),
        "type" varchar(20) NOT NULL,
        "title" varchar(200) NOT NULL,
        "short_title" varchar(120),
        "description" text,
        "status" varchar(20) NOT NULL,
        "priority" varchar(10),
        "started_at" date,
        "repo_url" varchar(500),
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "roadmap_position" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notebooks" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notebooks_category" FOREIGN KEY ("category_id")
          REFERENCES "content"."categories" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_notebooks_type" CHECK ("type" IN (${list(NOTEBOOK_TYPES)})),
        CONSTRAINT "CHK_notebooks_status" CHECK ("status" IN (${list(NOTEBOOK_STATUSES)})),
        CONSTRAINT "CHK_notebooks_priority" CHECK ("priority" IN (${list(PRIORITIES)}))
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_notebooks_owner_code" ON "content"."notebooks" ("owner_id", "code") WHERE "code" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notebooks_owner_roadmap" ON "content"."notebooks" ("owner_id", "roadmap_position") WHERE "roadmap_position" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "content"."outline_nodes" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "notebook_id" uuid NOT NULL,
        "parent_id" uuid,
        "kind" varchar(20) NOT NULL,
        "slug" varchar(200),
        "number" integer,
        "title" varchar(300) NOT NULL,
        "position" integer NOT NULL DEFAULT 0,
        "page_start" integer,
        "page_end" integer,
        "url" varchar(1000),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_outline_nodes" PRIMARY KEY ("id"),
        CONSTRAINT "FK_outline_nodes_notebook" FOREIGN KEY ("notebook_id")
          REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_outline_nodes_parent" FOREIGN KEY ("parent_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_outline_nodes_kind" CHECK ("kind" IN (${list(NODE_KINDS)}))
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_outline_nodes_slug" ON "content"."outline_nodes" ("notebook_id", "kind", "slug") WHERE "slug" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_outline_nodes_tree" ON "content"."outline_nodes" ("notebook_id", "parent_id", "position")`,
    );

    await queryRunner.query(`
      CREATE TABLE "content"."sources" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "notebook_id" uuid NOT NULL,
        "node_id" uuid,
        "parent_source_id" uuid,
        "kind" varchar(20) NOT NULL,
        "channel" varchar(20) NOT NULL,
        "title" varchar(300) NOT NULL,
        "raw_text" text,
        "url" varchar(1000),
        "origin_path" varchar(500),
        "checksum" char(64),
        "status" varchar(20) NOT NULL,
        "status_reason" text,
        "fetched_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sources" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sources_notebook" FOREIGN KEY ("notebook_id")
          REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_sources_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_sources_parent" FOREIGN KEY ("parent_source_id")
          REFERENCES "content"."sources" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_sources_kind" CHECK ("kind" IN (${list(SOURCE_KINDS)})),
        CONSTRAINT "CHK_sources_channel" CHECK ("channel" IN (${list(SOURCE_CHANNELS)})),
        CONSTRAINT "CHK_sources_status" CHECK ("status" IN (${list(SOURCE_STATUSES)}))
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sources_origin_path" ON "content"."sources" ("notebook_id", "origin_path") WHERE "origin_path" IS NOT NULL`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_sources_checksum" ON "content"."sources" ("notebook_id", "checksum")`);
    await queryRunner.query(`CREATE INDEX "IDX_sources_status" ON "content"."sources" ("status")`);

    await queryRunner.query(`
      CREATE TABLE "content"."artifacts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "notebook_id" uuid NOT NULL,
        "node_id" uuid,
        "source_id" uuid,
        "kind" varchar(30) NOT NULL,
        "slug" varchar(200),
        "title" varchar(300) NOT NULL,
        "content_md" text,
        "content_json" jsonb,
        "version" integer NOT NULL DEFAULT 1,
        "is_current" boolean NOT NULL DEFAULT true,
        "review_status" varchar(20) NOT NULL,
        "generated_by" varchar(60) NOT NULL,
        "source_refs" jsonb,
        "origin_path" varchar(500),
        "checksum" char(64),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_artifacts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_artifacts_notebook" FOREIGN KEY ("notebook_id")
          REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_artifacts_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_artifacts_source" FOREIGN KEY ("source_id")
          REFERENCES "content"."sources" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_artifacts_kind" CHECK ("kind" IN (${list(ARTIFACT_KINDS)})),
        CONSTRAINT "CHK_artifacts_review_status" CHECK ("review_status" IN (${list(REVIEW_STATUSES)}))
      )
    `);
    // Una sola versión vigente por nodo y tipo (síntesis de un capítulo)…
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_node" ON "content"."artifacts" ("node_id", "kind") WHERE "is_current" AND "node_id" IS NOT NULL`,
    );
    // …y por slug en artefactos del cuaderno sin nodo (notas, ficha).
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_slug" ON "content"."artifacts" ("notebook_id", "kind", "slug") WHERE "is_current" AND "node_id" IS NULL AND "slug" IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "content"."artifacts"`);
    await queryRunner.query(`DROP TABLE "content"."sources"`);
    await queryRunner.query(`DROP TABLE "content"."outline_nodes"`);
    await queryRunner.query(`DROP TABLE "content"."notebooks"`);
    await queryRunner.query(`DROP TABLE "content"."categories"`);
  }
}
