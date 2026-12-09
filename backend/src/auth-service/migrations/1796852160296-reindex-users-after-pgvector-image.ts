import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fase 0: la imagen de PostgreSQL pasó de postgres:17-alpine (musl) a
 * pgvector/pgvector:pg17 (Debian, glibc). Las dos ordenan el texto distinto con
 * la intercalación en_US.utf8, así que los índices sobre texto creados con la
 * imagen anterior quedan desordenados (amcheck: "item order invariant violated")
 * y una búsqueda por email puede no encontrar una fila que sí existe.
 *
 * Reconstruir los índices de `users` lo corrige. En una base nueva no hace daño.
 */
export class ReindexUsersAfterPgvectorImage1796852160296 implements MigrationInterface {
  name = 'ReindexUsersAfterPgvectorImage1796852160296';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`REINDEX TABLE "users"`);
  }

  async down(): Promise<void> {
    // Nada que deshacer: reconstruir un índice no cambia datos.
  }
}
