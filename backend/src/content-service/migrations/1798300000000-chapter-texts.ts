import type { MigrationInterface, QueryRunner } from 'typeorm';

const KINDS = ['formatted_transcript', 'summary', 'overview', 'study_guide', 'guiding_questions', 'glossary', 'mind_map', 'reading_plan', 'lab', 'note', 'notebook_summary'];
const TASKS = [
  'format_and_summarize', 'extract_pdf_outline', 'extract_pdf_text', 'summarize_book_chapter', 'translate_book_chapter', 'discover_docs',
  'capture_doc_page', 'summarize_doc_page', 'generate_study_guide', 'generate_flashcards', 'generate_quiz', 'chunk_and_embed',
  'detect_doc_changes', 'generate_guiding_questions', 'propose_book_outline',
];
const NEW_KINDS = ['translation', 'synthesis', 'digest'];
const NEW_TASKS = ['translate_text', 'synthesize_text', 'digest_text'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * D15 (doc/as-to-be/16-textos-del-capitulo.md): traducción, síntesis y resumen del texto de un
 * capítulo, a pedido. Tres tipos de artefacto y tres tareas de la cola nuevos.
 */
export class ChapterTexts1798300000000 implements MigrationInterface {
  name = 'ChapterTexts1798300000000';

  async up(q: QueryRunner): Promise<void> {
    await check(q, 'artifacts', 'CHK_artifacts_kind', 'kind', [...KINDS, ...NEW_KINDS]);
    await check(q, 'processing_jobs', 'CHK_processing_jobs_task', 'task', [...TASKS, ...NEW_TASKS]);
  }

  /** Solo es posible mientras no haya textos ni trabajos de estos tipos. */
  async down(q: QueryRunner): Promise<void> {
    const [{ count }]: { count: string }[] = await q.query(
      `SELECT (SELECT count(*) FROM "content"."artifacts" WHERE "kind" IN (${list(NEW_KINDS)})) + (SELECT count(*) FROM "content"."processing_jobs" WHERE "task" IN (${list(NEW_TASKS)})) AS count`,
    );
    if (Number(count) > 0) throw new Error(`No se puede revertir: hay ${count} texto(s) o trabajo(s) de traducción, síntesis o resumen.`);
    await check(q, 'artifacts', 'CHK_artifacts_kind', 'kind', KINDS);
    await check(q, 'processing_jobs', 'CHK_processing_jobs_task', 'task', TASKS);
  }
}

async function check(q: QueryRunner, table: string, name: string, column: string, values: string[]): Promise<void> {
  await q.query(`ALTER TABLE "content"."${table}" DROP CONSTRAINT "${name}"`);
  await q.query(`ALTER TABLE "content"."${table}" ADD CONSTRAINT "${name}" CHECK ("${column}" IN (${list(values)}))`);
}
