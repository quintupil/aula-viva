import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Volver a leer un PDF (`…/book/reextract`) borraba sus imágenes y las creaba con ids nuevos, y
 * las URL `/api/materials/:id/book/images/:imageId` que ya estaban en los textos de los
 * capítulos y en sus traducciones quedaban rotas. Desde ahora la lectura nueva reutiliza los ids
 * (`previousImageIds` en `BookService`); esta migración repara lo que ya se rompió.
 *
 * El texto de cada capítulo (recurso hijo del PDF) conserva sus marcas
 * `[imagen N de la p. X: URL]`: con la página impresa X (dentro de las páginas del capítulo) y
 * la posición N se encuentra la imagen actual. Solo se cambian los ids que ya no existen y que
 * corresponden a una sola imagen actual. Se reemplazan en los textos de los recursos y en todas
 * las versiones de los artefactos del material.
 */
export class RelinkBookImages1798100000000 implements MigrationInterface {
  name = 'RelinkBookImages1798100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TEMP TABLE "relink_book_images" AS
      WITH marks AS (
        SELECT s."material_id", s."parent_source_id" AS pdf_id, s."node_id", m[1]::int AS n, m[2] AS label, m[3]::uuid AS old_id
          FROM "content"."sources" s,
               regexp_matches(s."raw_text", '\\[imagen (\\d+) de la p\\. ([^:\\]]+): /api/materials/[^/]+/book/images/([0-9a-f-]{36})\\]', 'g') m
         WHERE s."parent_source_id" IS NOT NULL
      ),
      broken AS (
        SELECT k.* FROM marks k
         WHERE NOT EXISTS (SELECT 1 FROM "content"."source_page_images" i WHERE i."id" = k.old_id)
      ),
      candidates AS (
        SELECT b."material_id", b.old_id,
               (SELECT i."id" FROM "content"."source_page_images" i
                 WHERE i."source_id" = p."source_id" AND i."page" = p."page"
                 ORDER BY i."position" OFFSET b.n - 1 LIMIT 1) AS new_id
          FROM broken b
          LEFT JOIN "content"."outline_nodes" o ON o."id" = b."node_id"
          JOIN "content"."source_pages" p
            ON p."source_id" = b.pdf_id AND p."label" = b.label
           AND (o."id" IS NULL OR p."page" BETWEEN o."page_start" AND o."page_end")
      )
      SELECT "material_id", old_id, min(new_id::text)::uuid AS new_id
        FROM candidates
       WHERE new_id IS NOT NULL
       GROUP BY "material_id", old_id
      HAVING count(DISTINCT new_id) = 1
    `);
    await q.query(`
      DO $$
      DECLARE r record;
      BEGIN
        FOR r IN SELECT * FROM "relink_book_images" LOOP
          UPDATE "content"."sources"
             SET "raw_text" = replace("raw_text", '/book/images/' || r.old_id, '/book/images/' || r.new_id)
           WHERE "material_id" = r."material_id" AND "raw_text" LIKE '%' || r.old_id || '%';
          UPDATE "content"."artifacts"
             SET "content_md" = replace("content_md", '/book/images/' || r.old_id, '/book/images/' || r.new_id)
           WHERE "material_id" = r."material_id" AND "content_md" LIKE '%' || r.old_id || '%';
        END LOOP;
      END $$
    `);
    await q.query(`DROP TABLE "relink_book_images"`);
  }

  async down(): Promise<void> {
    // No se vuelve a romper: las URL antiguas no apuntan a nada.
  }
}
