import type { MigrationInterface, QueryRunner } from 'typeorm';

const TASKS_BEFORE = [
  'format_and_summarize',
  'extract_pdf_outline',
  'extract_pdf_text',
  'summarize_book_chapter',
  'translate_book_chapter',
  'discover_docs',
  'capture_doc_page',
  'summarize_doc_page',
  'generate_study_guide',
  'generate_flashcards',
  'generate_quiz',
  'chunk_and_embed',
  'detect_doc_changes',
];
const TASKS_AFTER = [...TASKS_BEFORE, 'generate_guiding_questions', 'propose_book_outline'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Fase 4, iteración 2 (doc/as-to-be/13-libros-pdf.md, «Estudio del libro»): agrega al CHECK de
 * `processing_jobs.task` las preguntas guía de un capítulo ya traducido y el índice que propone
 * Claude Code para un PDF sin bookmarks. `generate_study_guide` ya estaba.
 */
export class BookStudy1797700000000 implements MigrationInterface {
  name = 'BookStudy1797700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.setTasks(queryRunner, TASKS_AFTER);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "content"."processing_jobs" WHERE "task" IN ('generate_guiding_questions', 'propose_book_outline')`,
    );
    await this.setTasks(queryRunner, TASKS_BEFORE);
  }

  private async setTasks(queryRunner: QueryRunner, tasks: string[]) {
    await queryRunner.query(`ALTER TABLE "content"."processing_jobs" DROP CONSTRAINT "CHK_processing_jobs_task"`);
    await queryRunner.query(
      `ALTER TABLE "content"."processing_jobs" ADD CONSTRAINT "CHK_processing_jobs_task" CHECK ("task" IN (${list(tasks)}))`,
    );
  }
}
