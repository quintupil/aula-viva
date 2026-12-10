import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D10, iteración 2 (doc/as-to-be/11-capitulo-recursos-notas-y-edicion.md): archivos y enlaces
 * adjuntos a un capítulo o a un material.
 *
 * - `files`: la referencia a un archivo guardado por el api-gateway con `@nestjs/storage`
 *   (D10-c). Los bytes no están en la base, solo su clave en el disco.
 * - `attachments`: el uso de un archivo (o de un enlace) en un capítulo o en el material, con
 *   su título y su orden. Un adjunto es `file` (con `file_id`) o `link` (con `url`).
 */
export class FilesAndAttachments1797200000000 implements MigrationInterface {
  name = 'FilesAndAttachments1797200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "content"."files" (
        "id" uuid NOT NULL,
        "owner_id" uuid NOT NULL,
        "storage_key" varchar(1024) NOT NULL,
        "filename" varchar(255) NOT NULL,
        "content_type" varchar(255) NOT NULL,
        "size_bytes" bigint NOT NULL,
        "sha256" char(64),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_files" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_files_storage_key" UNIQUE ("storage_key"),
        CONSTRAINT "CHK_files_size" CHECK ("size_bytes" >= 0)
      )`);
    await q.query(`CREATE INDEX "IDX_files_owner" ON "content"."files" ("owner_id", "created_at")`);

    await q.query(`
      CREATE TABLE "content"."attachments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "material_id" uuid NOT NULL,
        "node_id" uuid,
        "kind" varchar(10) NOT NULL,
        "file_id" uuid,
        "url" varchar(2000),
        "title" varchar(300) NOT NULL,
        "description" text,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_attachments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_attachments_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_attachments_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_attachments_file" FOREIGN KEY ("file_id")
          REFERENCES "content"."files" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_attachments_kind" CHECK ("kind" IN ('file', 'link')),
        CONSTRAINT "CHK_attachments_target" CHECK (
          ("kind" = 'file' AND "file_id" IS NOT NULL AND "url" IS NULL) OR
          ("kind" = 'link' AND "url" IS NOT NULL AND "file_id" IS NULL))
      )`);
    await q.query(`CREATE INDEX "IDX_attachments_place" ON "content"."attachments" ("material_id", "node_id", "position")`);
    await q.query(`CREATE INDEX "IDX_attachments_file" ON "content"."attachments" ("file_id") WHERE "file_id" IS NOT NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "content"."attachments"`);
    await q.query(`DROP TABLE "content"."files"`);
  }
}
