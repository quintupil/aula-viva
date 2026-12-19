import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D14 (doc/as-to-be/15-escribir-sin-el-modelo.md): laboratorios escritos por la persona.
 *
 * Un laboratorio (`lab`) se guarda como una nota: varios por capítulo o por material, cada uno
 * con su slug. Los índices y el CHECK de las notas del capítulo pasan a valer para los dos.
 */
export class Labs1798200000000 implements MigrationInterface {
  name = 'Labs1798200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "content"."artifacts" DROP CONSTRAINT "CHK_artifacts_node_note_slug"`);
    await q.query(`DROP INDEX "content"."UQ_artifacts_current_node_note"`);
    await q.query(`DROP INDEX "content"."UQ_artifacts_current_node"`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_node" ON "content"."artifacts" ("node_id", "kind") WHERE "is_current" AND "node_id" IS NOT NULL AND "kind" NOT IN ('note', 'lab')`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_node_note" ON "content"."artifacts" ("node_id", "kind", "slug") WHERE "is_current" AND "node_id" IS NOT NULL AND "kind" IN ('note', 'lab')`,
    );
    await q.query(
      `ALTER TABLE "content"."artifacts" ADD CONSTRAINT "CHK_artifacts_node_note_slug" CHECK ("kind" NOT IN ('note', 'lab') OR "node_id" IS NULL OR "slug" IS NOT NULL)`,
    );
  }

  /** Solo es posible mientras ningún capítulo tenga más de un laboratorio vigente. */
  async down(q: QueryRunner): Promise<void> {
    const [{ count }]: { count: string }[] = await q.query(
      `SELECT count(*) FROM (SELECT "node_id" FROM "content"."artifacts" WHERE "is_current" AND "kind" = 'lab' AND "node_id" IS NOT NULL GROUP BY "node_id" HAVING count(*) > 1) x`,
    );
    if (Number(count) > 0) throw new Error(`No se puede revertir: ${count} capítulo(s) tienen más de un laboratorio vigente.`);
    await q.query(`ALTER TABLE "content"."artifacts" DROP CONSTRAINT "CHK_artifacts_node_note_slug"`);
    await q.query(`DROP INDEX "content"."UQ_artifacts_current_node_note"`);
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
}
