import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fase 4: las imágenes de un PDF (doc/as-to-be/13-libros-pdf.md). El worker las extrae de cada
 * página, las guarda como PNG en el almacén de archivos (`files`) y aquí queda cuál va en qué
 * página y en qué orden. El texto del capítulo las marca junto a su página para que la
 * traducción las ponga al lado de su figura. RESTRICT: el archivo se borra solo cuando ya
 * nadie lo usa (`purgeOrphans`).
 */
export class BookImages1797600000000 implements MigrationInterface {
  name = 'BookImages1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "content"."source_page_images" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "source_id" uuid NOT NULL,
        "page" integer NOT NULL,
        "position" integer NOT NULL,
        "file_id" uuid NOT NULL,
        "width" integer NOT NULL,
        "height" integer NOT NULL,
        CONSTRAINT "PK_source_page_images" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_source_page_images_page" UNIQUE ("source_id", "page", "position"),
        CONSTRAINT "CHK_source_page_images_page" CHECK ("page" >= 1 AND "position" >= 1),
        CONSTRAINT "FK_source_page_images_source" FOREIGN KEY ("source_id") REFERENCES "content"."sources"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_source_page_images_file" FOREIGN KEY ("file_id") REFERENCES "content"."files"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "IDX_source_page_images_file" ON "content"."source_page_images" ("file_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "content"."source_page_images"`);
  }
}
