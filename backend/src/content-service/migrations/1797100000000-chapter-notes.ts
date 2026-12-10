import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D10-a (doc/as-to-be/11-capitulo-recursos-notas-y-edicion.md): varias notas por capítulo.
 *
 * Hasta ahora `UQ_artifacts_current_node (node_id, kind)` permitía un solo artefacto vigente
 * de cada tipo por nodo. Se divide en dos:
 * - síntesis, transcripción formateada…: uno vigente por nodo y tipo (como antes, sin `note`);
 * - notas del capítulo: una vigente por slug, y siempre con slug.
 */
export class ChapterNotes1797100000000 implements MigrationInterface {
  name = 'ChapterNotes1797100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "content"."UQ_artifacts_current_node"`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_node" ON "content"."artifacts" ("node_id", "kind") WHERE "is_current" AND "node_id" IS NOT NULL AND "kind" <> 'note'`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_node_note" ON "content"."artifacts" ("node_id", "slug") WHERE "is_current" AND "node_id" IS NOT NULL AND "kind" = 'note'`,
    );
    await q.query(
      `ALTER TABLE "content"."artifacts" ADD CONSTRAINT "CHK_artifacts_node_note_slug" CHECK ("kind" <> 'note' OR "node_id" IS NULL OR "slug" IS NOT NULL)`,
    );
  }

  /** Solo es posible mientras ningún capítulo tenga más de una nota vigente. */
  async down(q: QueryRunner): Promise<void> {
    const [{ count }]: { count: string }[] = await q.query(
      `SELECT count(*) FROM (SELECT "node_id" FROM "content"."artifacts" WHERE "is_current" AND "kind" = 'note' AND "node_id" IS NOT NULL GROUP BY "node_id" HAVING count(*) > 1) x`,
    );
    if (Number(count) > 0) throw new Error(`No se puede revertir: ${count} capítulo(s) tienen más de una nota vigente.`);
    await q.query(`ALTER TABLE "content"."artifacts" DROP CONSTRAINT "CHK_artifacts_node_note_slug"`);
    await q.query(`DROP INDEX "content"."UQ_artifacts_current_node_note"`);
    await q.query(`DROP INDEX "content"."UQ_artifacts_current_node"`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_node" ON "content"."artifacts" ("node_id", "kind") WHERE "is_current" AND "node_id" IS NOT NULL`,
    );
  }
}
