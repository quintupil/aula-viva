import type { MigrationInterface, QueryRunner } from 'typeorm';

// Copias fijas al momento de esta migración (una migración no cambia después).
const MATERIAL_STATUSES = ['planned', 'in_progress', 'paused', 'completed', 'archived'];
const PRIORITIES = ['high', 'medium', 'low'];
const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

/** Plantillas del sistema (owner_id nulo). Ver doc/as-to-be/09-cuadernos-materiales-y-plantillas.md. */
const SYSTEM_TEMPLATES = [
  {
    key: 'udemy',
    name: 'Curso de Udemy',
    description: 'Secciones y capítulos, con una transcripción por capítulo.',
    icon: '🎓',
    codePrefix: 'UD',
    outlineImport: 'udemy',
    levels: [
      { kind: 'section', label: 'Sección', plural: 'Secciones', numbered: true },
      {
        kind: 'chapter',
        label: 'Capítulo',
        plural: 'Capítulos',
        numbered: true,
        sources: ['transcript'],
        tasks: ['format_and_summarize'],
      },
    ],
    fields: [
      { key: 'courseUrl', label: 'URL del curso en Udemy', type: 'url' },
      { key: 'instructor', label: 'Instructor', type: 'text' },
    ],
  },
  {
    key: 'book',
    name: 'Libro',
    description: 'Partes y capítulos de un libro, con el texto de cada capítulo.',
    icon: '📘',
    codePrefix: 'LB',
    outlineImport: null,
    levels: [
      { kind: 'part', label: 'Parte', plural: 'Partes', numbered: true },
      {
        kind: 'chapter',
        label: 'Capítulo',
        plural: 'Capítulos',
        numbered: true,
        sources: ['text', 'markdown', 'pdf'],
        tasks: ['summarize_book_chapter'],
      },
    ],
    fields: [
      { key: 'author', label: 'Autor', type: 'text' },
      { key: 'publisher', label: 'Editorial', type: 'text' },
      { key: 'year', label: 'Año', type: 'number' },
      { key: 'isbn', label: 'ISBN', type: 'text' },
      { key: 'totalPages', label: 'Páginas', type: 'number' },
    ],
  },
  {
    key: 'docs',
    name: 'Documentación oficial',
    description: 'Secciones y páginas de un sitio de documentación.',
    icon: '🌐',
    codePrefix: 'DOC',
    outlineImport: null,
    levels: [
      { kind: 'section', label: 'Sección', plural: 'Secciones', numbered: true },
      {
        kind: 'page',
        label: 'Página',
        plural: 'Páginas',
        numbered: true,
        sources: ['markdown', 'text', 'url'],
        tasks: ['summarize_doc_page'],
      },
    ],
    fields: [
      { key: 'baseUrl', label: 'URL de la documentación', type: 'url' },
      { key: 'docVersion', label: 'Versión', type: 'text' },
    ],
  },
  {
    key: 'free',
    name: 'Material libre',
    description: 'Temas sueltos con cualquier recurso de texto.',
    icon: '🗒️',
    codePrefix: 'MAT',
    outlineImport: null,
    levels: [
      {
        kind: 'topic',
        label: 'Tema',
        plural: 'Temas',
        numbered: true,
        sources: ['transcript', 'text', 'markdown'],
        tasks: ['format_and_summarize'],
      },
    ],
    fields: [],
  },
];

const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '') || 'cuaderno';

/**
 * Fase 2.5 (decisión D8): el cuaderno pasa a ser un tema con varios materiales, y cada tipo
 * de material es una plantilla.
 *
 * Cada cuaderno existente se convierte en un cuaderno con un solo material que conserva su
 * `id`. El material recibe ese mismo `id`, así que en las tablas hijas basta con renombrar
 * `notebook_id` a `material_id` y apuntar la clave foránea a `materials`.
 */
export class NotebooksMaterialsTemplates1796880000000 implements MigrationInterface {
  name = 'NotebooksMaterialsTemplates1796880000000';

  async up(q: QueryRunner): Promise<void> {
    // ── Plantillas ──
    await q.query(`
      CREATE TABLE "content"."material_templates" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid,
        "key" varchar(40) NOT NULL,
        "name" varchar(80) NOT NULL,
        "description" text,
        "icon" varchar(16),
        "code_prefix" varchar(8) NOT NULL,
        "outline_import" varchar(20),
        "levels" jsonb NOT NULL,
        "fields" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_material_templates" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_material_templates_levels"
          CHECK (jsonb_typeof("levels") = 'array' AND jsonb_array_length("levels") BETWEEN 1 AND 4),
        CONSTRAINT "CHK_material_templates_fields" CHECK (jsonb_typeof("fields") = 'array'),
        CONSTRAINT "CHK_material_templates_outline_import" CHECK ("outline_import" IN ('udemy'))
      )`);
    // Único por dueño; las del sistema (owner_id nulo) comparten un mismo espacio de claves.
    await q.query(
      `CREATE UNIQUE INDEX "UQ_material_templates_key" ON "content"."material_templates" (COALESCE("owner_id", '00000000-0000-0000-0000-000000000000'::uuid), "key")`,
    );
    for (const [position, t] of SYSTEM_TEMPLATES.entries()) {
      await q.query(
        `INSERT INTO "content"."material_templates"
           ("key", "name", "description", "icon", "code_prefix", "outline_import", "levels", "fields", "position")
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
        [t.key, t.name, t.description, t.icon, t.codePrefix, t.outlineImport, JSON.stringify(t.levels), JSON.stringify(t.fields), position],
      );
    }

    // ── Materiales: uno por cada cuaderno existente, con su mismo id ──
    await q.query(`
      CREATE TABLE "content"."materials" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "notebook_id" uuid NOT NULL,
        "template_id" uuid NOT NULL,
        "code" varchar(120),
        "title" varchar(200) NOT NULL,
        "short_title" varchar(120),
        "description" text,
        "status" varchar(20) NOT NULL,
        "priority" varchar(10),
        "started_at" date,
        "repo_url" varchar(500),
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "roadmap_position" integer,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_materials" PRIMARY KEY ("id"),
        CONSTRAINT "FK_materials_notebook" FOREIGN KEY ("notebook_id")
          REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_materials_template" FOREIGN KEY ("template_id")
          REFERENCES "content"."material_templates" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_materials_status" CHECK ("status" IN (${list(MATERIAL_STATUSES)})),
        CONSTRAINT "CHK_materials_priority" CHECK ("priority" IN (${list(PRIORITIES)}))
      )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_materials_owner_code" ON "content"."materials" ("owner_id", "code") WHERE "code" IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_materials_notebook" ON "content"."materials" ("notebook_id", "position")`);
    await q.query(
      `CREATE INDEX "IDX_materials_owner_roadmap" ON "content"."materials" ("owner_id", "roadmap_position") WHERE "roadmap_position" IS NOT NULL`,
    );
    await q.query(`
      INSERT INTO "content"."materials"
        ("id", "owner_id", "notebook_id", "template_id", "code", "title", "short_title", "description", "status",
         "priority", "started_at", "repo_url", "metadata", "roadmap_position", "position", "created_at", "updated_at")
      SELECT n."id", n."owner_id", n."id", t."id", n."code", n."title", n."short_title", n."description", n."status",
             n."priority", n."started_at", n."repo_url", n."metadata", n."roadmap_position", 0, n."created_at", n."updated_at"
      FROM "content"."notebooks" n
      JOIN "content"."material_templates" t ON t."owner_id" IS NULL AND t."key" = n."type"`);

    // ── Tablas hijas: notebook_id → material_id ──
    for (const table of ['outline_nodes', 'sources', 'processing_jobs']) {
      await q.query(`ALTER TABLE "content"."${table}" DROP CONSTRAINT "FK_${table}_notebook"`);
      await q.query(`ALTER TABLE "content"."${table}" RENAME COLUMN "notebook_id" TO "material_id"`);
      await q.query(
        `ALTER TABLE "content"."${table}" ADD CONSTRAINT "FK_${table}_material" FOREIGN KEY ("material_id") REFERENCES "content"."materials" ("id") ON DELETE CASCADE`,
      );
    }
    await q.query(`ALTER INDEX "content"."IDX_processing_jobs_notebook" RENAME TO "IDX_processing_jobs_material"`);
    // Los niveles de la estructura los define la plantilla: el CHECK fijo pasa a ser de formato.
    await q.query(`ALTER TABLE "content"."outline_nodes" DROP CONSTRAINT "CHK_outline_nodes_kind"`);
    await q.query(
      `ALTER TABLE "content"."outline_nodes" ADD CONSTRAINT "CHK_outline_nodes_kind" CHECK ("kind" ~ '^[a-z][a-z0-9_]{0,19}$')`,
    );

    // Artefactos: del material o, si es transversal, del cuaderno (exactamente uno).
    await q.query(`ALTER TABLE "content"."artifacts" DROP CONSTRAINT "FK_artifacts_notebook"`);
    await q.query(`ALTER TABLE "content"."artifacts" RENAME COLUMN "notebook_id" TO "material_id"`);
    await q.query(`ALTER TABLE "content"."artifacts" ALTER COLUMN "material_id" DROP NOT NULL`);
    await q.query(`ALTER TABLE "content"."artifacts" ADD COLUMN "notebook_id" uuid`);
    await q.query(`
      ALTER TABLE "content"."artifacts"
        ADD CONSTRAINT "FK_artifacts_material" FOREIGN KEY ("material_id") REFERENCES "content"."materials" ("id") ON DELETE CASCADE,
        ADD CONSTRAINT "FK_artifacts_notebook" FOREIGN KEY ("notebook_id") REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE,
        ADD CONSTRAINT "CHK_artifacts_owner" CHECK (num_nonnulls("material_id", "notebook_id") = 1)`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_artifacts_current_notebook_slug" ON "content"."artifacts" ("notebook_id", "kind", "slug") WHERE "is_current" AND "notebook_id" IS NOT NULL AND "slug" IS NOT NULL`,
    );

    // ── Cuadernos: solo el tema ──
    await q.query(`ALTER TABLE "content"."notebooks" ADD COLUMN "slug" varchar(120)`);
    await q.query(`ALTER TABLE "content"."notebooks" ADD COLUMN "position" integer NOT NULL DEFAULT 0`);
    const rows: { id: string; owner_id: string; title: string }[] = await q.query(
      `SELECT "id", "owner_id", "title" FROM "content"."notebooks" ORDER BY "created_at", "id"`,
    );
    const taken = new Map<string, Set<string>>();
    for (const row of rows) {
      const used = taken.get(row.owner_id) ?? new Set<string>();
      taken.set(row.owner_id, used);
      const base = slug(row.title);
      let value = base;
      for (let i = 2; used.has(value); i++) value = `${base}-${i}`;
      used.add(value);
      await q.query(`UPDATE "content"."notebooks" SET "slug" = $1 WHERE "id" = $2`, [value, row.id]);
    }
    await q.query(`ALTER TABLE "content"."notebooks" ALTER COLUMN "slug" SET NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_notebooks_owner_slug" ON "content"."notebooks" ("owner_id", "slug")`);
    await q.query(`
      ALTER TABLE "content"."notebooks"
        DROP COLUMN "type", DROP COLUMN "code", DROP COLUMN "short_title", DROP COLUMN "status",
        DROP COLUMN "priority", DROP COLUMN "started_at", DROP COLUMN "repo_url", DROP COLUMN "roadmap_position"`);
    // Los textos de la migración (statusText, roadmap...) quedaron en materials.metadata.
    await q.query(`UPDATE "content"."notebooks" SET "metadata" = '{}'::jsonb`);
  }

  /** Solo es posible mientras cada cuaderno tenga un material y no haya artefactos del cuaderno. */
  async down(q: QueryRunner): Promise<void> {
    const [{ count }]: { count: string }[] = await q.query(
      `SELECT count(*) FROM (SELECT "notebook_id" FROM "content"."materials" GROUP BY "notebook_id" HAVING count(*) <> 1 OR bool_or("id" <> "notebook_id")) x`,
    );
    const [{ cross }]: { cross: string }[] = await q.query(
      `SELECT count(*) AS cross FROM "content"."artifacts" WHERE "notebook_id" IS NOT NULL`,
    );
    if (Number(count) > 0 || Number(cross) > 0) {
      throw new Error('No se puede revertir: hay cuadernos con varios materiales, materiales movidos o artefactos del cuaderno.');
    }

    await q.query(`
      ALTER TABLE "content"."notebooks"
        ADD COLUMN "type" varchar(20), ADD COLUMN "code" varchar(120), ADD COLUMN "short_title" varchar(120),
        ADD COLUMN "status" varchar(20), ADD COLUMN "priority" varchar(10), ADD COLUMN "started_at" date,
        ADD COLUMN "repo_url" varchar(500), ADD COLUMN "roadmap_position" integer`);
    await q.query(`
      UPDATE "content"."notebooks" n SET
        "type" = t."key", "code" = m."code", "title" = m."title", "short_title" = m."short_title", "status" = m."status",
        "priority" = m."priority", "started_at" = m."started_at", "repo_url" = m."repo_url", "metadata" = m."metadata",
        "roadmap_position" = m."roadmap_position", "description" = m."description"
      FROM "content"."materials" m JOIN "content"."material_templates" t ON t."id" = m."template_id"
      WHERE m."notebook_id" = n."id"`);
    await q.query(`ALTER TABLE "content"."notebooks" ALTER COLUMN "type" SET NOT NULL, ALTER COLUMN "status" SET NOT NULL`);
    await q.query(`
      ALTER TABLE "content"."notebooks"
        ADD CONSTRAINT "CHK_notebooks_type" CHECK ("type" IN ('udemy', 'book', 'docs', 'free')),
        ADD CONSTRAINT "CHK_notebooks_status" CHECK ("status" IN (${list(MATERIAL_STATUSES)})),
        ADD CONSTRAINT "CHK_notebooks_priority" CHECK ("priority" IN (${list(PRIORITIES)}))`);
    await q.query(`CREATE UNIQUE INDEX "UQ_notebooks_owner_code" ON "content"."notebooks" ("owner_id", "code") WHERE "code" IS NOT NULL`);
    await q.query(
      `CREATE INDEX "IDX_notebooks_owner_roadmap" ON "content"."notebooks" ("owner_id", "roadmap_position") WHERE "roadmap_position" IS NOT NULL`,
    );
    await q.query(`DROP INDEX "content"."UQ_notebooks_owner_slug"`);
    await q.query(`ALTER TABLE "content"."notebooks" DROP COLUMN "slug", DROP COLUMN "position"`);

    await q.query(`DROP INDEX "content"."UQ_artifacts_current_notebook_slug"`);
    await q.query(`
      ALTER TABLE "content"."artifacts"
        DROP CONSTRAINT "CHK_artifacts_owner", DROP CONSTRAINT "FK_artifacts_notebook", DROP CONSTRAINT "FK_artifacts_material"`);
    await q.query(`ALTER TABLE "content"."artifacts" DROP COLUMN "notebook_id"`);
    await q.query(`ALTER TABLE "content"."artifacts" RENAME COLUMN "material_id" TO "notebook_id"`);
    await q.query(`ALTER TABLE "content"."artifacts" ALTER COLUMN "notebook_id" SET NOT NULL`);
    await q.query(
      `ALTER TABLE "content"."artifacts" ADD CONSTRAINT "FK_artifacts_notebook" FOREIGN KEY ("notebook_id") REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE`,
    );

    await q.query(`ALTER TABLE "content"."outline_nodes" DROP CONSTRAINT "CHK_outline_nodes_kind"`);
    await q.query(
      `ALTER TABLE "content"."outline_nodes" ADD CONSTRAINT "CHK_outline_nodes_kind" CHECK ("kind" IN ('section', 'chapter', 'part', 'topic', 'page'))`,
    );
    await q.query(`ALTER INDEX "content"."IDX_processing_jobs_material" RENAME TO "IDX_processing_jobs_notebook"`);
    for (const table of ['outline_nodes', 'sources', 'processing_jobs']) {
      await q.query(`ALTER TABLE "content"."${table}" DROP CONSTRAINT "FK_${table}_material"`);
      await q.query(`ALTER TABLE "content"."${table}" RENAME COLUMN "material_id" TO "notebook_id"`);
      await q.query(
        `ALTER TABLE "content"."${table}" ADD CONSTRAINT "FK_${table}_notebook" FOREIGN KEY ("notebook_id") REFERENCES "content"."notebooks" ("id") ON DELETE CASCADE`,
      );
    }
    await q.query(`DROP TABLE "content"."materials"`);
    await q.query(`DROP TABLE "content"."material_templates"`);
  }
}
