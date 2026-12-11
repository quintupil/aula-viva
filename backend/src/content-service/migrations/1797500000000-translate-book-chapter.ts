import type { MigrationInterface, QueryRunner } from 'typeorm';

const TASKS_BEFORE = [
  'format_and_summarize',
  'extract_pdf_outline',
  'extract_pdf_text',
  'summarize_book_chapter',
  'discover_docs',
  'capture_doc_page',
  'summarize_doc_page',
  'generate_study_guide',
  'generate_flashcards',
  'generate_quiz',
  'chunk_and_embed',
  'detect_doc_changes',
];
const TASKS_AFTER = [...TASKS_BEFORE.slice(0, 4), 'translate_book_chapter', ...TASKS_BEFORE.slice(4)];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Fase 4: los capítulos de un libro se **traducen** al español en vez de sintetizarse
 * (`translate_book_chapter`, doc/as-to-be/13-libros-pdf.md).
 *
 * - Agrega la tarea al CHECK de `processing_jobs.task`.
 * - La plantilla del sistema `book` encola esa tarea en sus capítulos.
 * - Los trabajos `summarize_book_chapter` que siguen en cola pasan a traducirse.
 */
export class TranslateBookChapter1797500000000 implements MigrationInterface {
  name = 'TranslateBookChapter1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "content"."processing_jobs" DROP CONSTRAINT "CHK_processing_jobs_task"`);
    await queryRunner.query(
      `ALTER TABLE "content"."processing_jobs" ADD CONSTRAINT "CHK_processing_jobs_task" CHECK ("task" IN (${list(TASKS_AFTER)}))`,
    );
    await this.setBookTask(queryRunner, 'summarize_book_chapter', 'translate_book_chapter');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.setBookTask(queryRunner, 'translate_book_chapter', 'summarize_book_chapter');
    await queryRunner.query(`UPDATE "content"."processing_jobs" SET "task" = 'summarize_book_chapter' WHERE "task" = 'translate_book_chapter'`);
    await queryRunner.query(`ALTER TABLE "content"."processing_jobs" DROP CONSTRAINT "CHK_processing_jobs_task"`);
    await queryRunner.query(
      `ALTER TABLE "content"."processing_jobs" ADD CONSTRAINT "CHK_processing_jobs_task" CHECK ("task" IN (${list(TASKS_BEFORE)}))`,
    );
  }

  /** Cambia la tarea de los niveles de la plantilla `book` del sistema y de sus trabajos en cola. */
  private async setBookTask(queryRunner: QueryRunner, from: string, to: string) {
    await queryRunner.query(
      `UPDATE "content"."material_templates"
         SET "levels" = (
           SELECT jsonb_agg(
             CASE WHEN l -> 'tasks' ? $1
               THEN jsonb_set(l, '{tasks}', (SELECT jsonb_agg(CASE WHEN t = to_jsonb($1::text) THEN to_jsonb($2::text) ELSE t END) FROM jsonb_array_elements(l -> 'tasks') t))
               ELSE l END
             ORDER BY i)
           FROM jsonb_array_elements("levels") WITH ORDINALITY AS x(l, i))
       WHERE "key" = 'book' AND "owner_id" IS NULL`,
      [from, to],
    );
    if (to === 'translate_book_chapter') {
      await queryRunner.query(`UPDATE "content"."processing_jobs" SET "task" = $2 WHERE "task" = $1 AND "status" = 'queued'`, [from, to]);
    }
  }
}
