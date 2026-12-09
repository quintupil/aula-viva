import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsers1764072000000 implements MigrationInterface {
  name = 'CreateUsers1764072000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // gen_random_uuid() viene incluido en PostgreSQL 13+.
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "email" varchar(254) NOT NULL,
        "name" varchar(100) NOT NULL,
        "password_hash" varchar NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_users_email" UNIQUE ("email")
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "users"`);
  }
}
