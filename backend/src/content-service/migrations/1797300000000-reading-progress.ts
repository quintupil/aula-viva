import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D11-a (doc/as-to-be/12-visor-de-avance.md): el avance es lo que la persona marca como leído,
 * y se mide el tiempo que le dedica a cada capítulo.
 *
 * - `outline_nodes.read_at`: cuándo marcó el capítulo como leído (null: sin leer).
 * - `reading_sessions`: una fila por cada vez que abre la página del capítulo. `started_at` es
 *   cuando se cargó la página; `active_seconds`, el tiempo con la página visible y en uso, que
 *   la interfaz informa cada minuto y al salir; `finished_at`, cuando pulsó «Leído» en esa sesión.
 */
export class ReadingProgress1797300000000 implements MigrationInterface {
  name = 'ReadingProgress1797300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "content"."outline_nodes" ADD "read_at" timestamptz`);
    await q.query(`
      CREATE TABLE "content"."reading_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "material_id" uuid NOT NULL,
        "node_id" uuid NOT NULL,
        "started_at" timestamptz NOT NULL DEFAULT now(),
        "last_seen_at" timestamptz NOT NULL DEFAULT now(),
        "active_seconds" integer NOT NULL DEFAULT 0,
        "finished_at" timestamptz,
        CONSTRAINT "PK_reading_sessions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_reading_sessions_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reading_sessions_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_reading_sessions_seconds" CHECK ("active_seconds" >= 0)
      )`);
    await q.query(`CREATE INDEX "IDX_reading_sessions_node" ON "content"."reading_sessions" ("node_id")`);
    await q.query(`CREATE INDEX "IDX_reading_sessions_material" ON "content"."reading_sessions" ("material_id", "started_at")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "content"."reading_sessions"`);
    await q.query(`ALTER TABLE "content"."outline_nodes" DROP COLUMN "read_at"`);
  }
}
