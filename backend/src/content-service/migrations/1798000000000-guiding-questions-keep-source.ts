import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Las preguntas guía (`generate_guiding_questions`) ya no cambian el estado del recurso del
 * capítulo: solo leen su texto traducido (`keepsSourceStatus`). Antes, encolarlas lo devolvía a
 * `pending`, y un capítulo traducido y aprobado se veía «sin traducir» (en el avance, en el banco
 * de preguntas y en Pruebas).
 *
 * Repara esos recursos: los que están en `pending` con unas preguntas guía en la cola (o tomadas)
 * vuelven a `approved` si tienen un artefacto vigente aprobado, o a `processed` si tienen uno en
 * borrador. Los que no tienen ninguno no se tocan.
 */
export class GuidingQuestionsKeepSource1798000000000 implements MigrationInterface {
  name = 'GuidingQuestionsKeepSource1798000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      UPDATE "content"."sources" s
         SET "status" = CASE
               WHEN EXISTS (SELECT 1 FROM "content"."artifacts" a
                             WHERE a."source_id" = s."id" AND a."is_current" AND a."review_status" = 'approved') THEN 'approved'
               ELSE 'processed'
             END,
             "status_reason" = NULL
       WHERE s."status" = 'pending'
         AND EXISTS (SELECT 1 FROM "content"."processing_jobs" j
                      WHERE j."source_id" = s."id" AND j."task" = 'generate_guiding_questions' AND j."status" IN ('queued', 'claimed'))
         AND NOT EXISTS (SELECT 1 FROM "content"."processing_jobs" j
                      WHERE j."source_id" = s."id" AND j."task" <> 'generate_guiding_questions' AND j."status" IN ('queued', 'claimed'))
         AND EXISTS (SELECT 1 FROM "content"."artifacts" a
                      WHERE a."source_id" = s."id" AND a."is_current" AND a."review_status" IN ('approved', 'draft'))`);
  }

  async down(): Promise<void> {
    // Sin vuelta atrás: el estado anterior (`pending`) era el error que esta migración corrige.
  }
}
