import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D16 (doc/as-to-be/17-tareas.md): tablero de tareas. Una tarea puede referirse a un cuaderno, a
 * un material o a un capítulo; si se borra, la tarea queda sin enlace.
 */
export class Todos1798400000000 implements MigrationInterface {
  name = 'Todos1798400000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "content"."todos" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "title" varchar(200) NOT NULL,
        "description" text NOT NULL DEFAULT '',
        "status" varchar(20) NOT NULL DEFAULT 'backlog',
        "position" integer NOT NULL DEFAULT 0,
        "notebook_id" uuid,
        "material_id" uuid,
        "node_id" uuid,
        "completed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_todos" PRIMARY KEY ("id"),
        CONSTRAINT "FK_todos_notebook" FOREIGN KEY ("notebook_id")
          REFERENCES "content"."notebooks" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_todos_material" FOREIGN KEY ("material_id")
          REFERENCES "content"."materials" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_todos_node" FOREIGN KEY ("node_id")
          REFERENCES "content"."outline_nodes" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_todos_status" CHECK ("status" IN ('backlog', 'todo', 'doing', 'done')),
        CONSTRAINT "CHK_todos_target" CHECK (num_nonnulls("notebook_id", "material_id", "node_id") <= 1),
        CONSTRAINT "CHK_todos_completed" CHECK (("status" = 'done') = ("completed_at" IS NOT NULL))
      )`);
    await q.query(`CREATE INDEX "IDX_todos_board" ON "content"."todos" ("owner_id", "status", "position")`);
    // Para los SET NULL al borrar lo enlazado.
    for (const column of ['notebook_id', 'material_id', 'node_id']) {
      await q.query(`CREATE INDEX "IDX_todos_${column}" ON "content"."todos" ("${column}") WHERE "${column}" IS NOT NULL`);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "content"."todos"`);
  }
}
