import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fase 3: tokens de API para la CLI y Claude Code (MCP). Solo se guarda el SHA-256 del token;
 * `key_id` es su parte pública (`aula_<key_id>_<secreto>`), por la que se busca.
 * Sin esquema en los nombres: search_path=auth (ver initAuthDataSource).
 */
export class CreateApiTokens1797000000000 implements MigrationInterface {
  name = 'CreateApiTokens1797000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "api_tokens" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "name" varchar(60) NOT NULL,
        "key_id" varchar(32) NOT NULL,
        "token_hash" varchar(64) NOT NULL,
        "scopes" text[] NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "last_used_at" timestamptz,
        "expires_at" timestamptz,
        CONSTRAINT "PK_api_tokens" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_api_tokens_key_id" UNIQUE ("key_id"),
        CONSTRAINT "UQ_api_tokens_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "FK_api_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_api_tokens_user" ON "api_tokens" ("user_id", "created_at")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "api_tokens"`);
  }
}
