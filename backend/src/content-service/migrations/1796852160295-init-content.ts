import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migración base de content-service (fase 0).
 *
 * El esquema `content` ya existe: lo crea initContentDataSource antes de correr
 * las migraciones. Aquí solo se habilita pgvector, que exige la imagen
 * pgvector/pgvector. Si se arranca con una imagen sin la extensión, el servicio
 * falla al iniciar con un error claro en lugar de fallar en la fase 6.
 *
 * Las tablas del dominio (cuadernos, estructura, recursos…) llegan en la fase 1.
 */
export class InitContent1796852160295 implements MigrationInterface {
  name = 'InitContent1796852160295';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS vector`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP EXTENSION IF EXISTS vector`);
  }
}
