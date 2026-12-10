import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fase 4, iteración 1 (doc/as-to-be/13-libros-pdf.md, D12-b y D12-f): libros en PDF.
 *
 * - `sources.file_id`: el archivo de un recurso `pdf` (lo guarda y lo sirve el gateway, D10-c).
 *   RESTRICT: el archivo se borra del disco solo cuando ya nadie lo usa (`purgeOrphans`).
 * - `sources.metadata`: lo que el worker sabe del PDF (páginas, si trae texto, la estructura
 *   que propone a partir de su índice).
 * - `source_pages`: el texto de cada página, extraído una vez. `page` es el índice en el
 *   archivo (desde 1), el que abre el visor; `label`, el número impreso (`xii`, `47`), el que
 *   se cita. Al confirmar la estructura, el texto de cada capítulo se arma desde aquí.
 */
export class BookPdf1797400000000 implements MigrationInterface {
  name = 'BookPdf1797400000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "content"."sources" ADD "file_id" uuid`);
    await q.query(`ALTER TABLE "content"."sources" ADD "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb`);
    await q.query(`
      ALTER TABLE "content"."sources" ADD CONSTRAINT "FK_sources_file"
        FOREIGN KEY ("file_id") REFERENCES "content"."files" ("id") ON DELETE RESTRICT`);
    await q.query(`CREATE INDEX "IDX_sources_file" ON "content"."sources" ("file_id") WHERE "file_id" IS NOT NULL`);
    await q.query(`
      CREATE TABLE "content"."source_pages" (
        "source_id" uuid NOT NULL,
        "page" integer NOT NULL,
        "label" varchar(40),
        "text" text NOT NULL DEFAULT '',
        CONSTRAINT "PK_source_pages" PRIMARY KEY ("source_id", "page"),
        CONSTRAINT "CHK_source_pages_page" CHECK ("page" >= 1),
        CONSTRAINT "FK_source_pages_source" FOREIGN KEY ("source_id")
          REFERENCES "content"."sources" ("id") ON DELETE CASCADE
      )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "content"."source_pages"`);
    await q.query(`DROP INDEX "content"."IDX_sources_file"`);
    await q.query(`ALTER TABLE "content"."sources" DROP CONSTRAINT "FK_sources_file"`);
    await q.query(`ALTER TABLE "content"."sources" DROP COLUMN "metadata"`);
    await q.query(`ALTER TABLE "content"."sources" DROP COLUMN "file_id"`);
  }
}
