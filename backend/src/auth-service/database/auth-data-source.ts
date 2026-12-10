import { DataSource, type DataSourceOptions } from 'typeorm';

/** Esquema de auth-service. Hasta la fase 1, `users` y su historial de migraciones estaban en public. */
export const AUTH_SCHEMA = 'auth';

/** Tablas que se trasladan de public a auth: primero el historial, para que TypeORM lo encuentre. */
const LEGACY_TABLES = ['migrations', 'users'] as const;

/**
 * Abre la conexión de auth-service y deja su esquema listo antes de las migraciones:
 *
 * 1. crea el esquema `auth` (TypeORM no lo crea);
 * 2. en una base anterior a la fase 1, traslada `public.migrations` y `public.users` a `auth`.
 *    `ALTER TABLE ... SET SCHEMA` mueve también índices, restricciones y secuencias, sin copiar
 *    filas. Es idempotente: si la tabla ya está en `auth` (o nunca existió), no hace nada;
 * 3. corre las migraciones pendientes, que ya ven el historial en `auth.migrations`.
 *
 * El traslado no puede ser una migración: TypeORM busca la tabla de migraciones en `auth`
 * antes de correr ninguna, y sin este paso volvería a ejecutar CreateUsers.
 */
export async function initAuthDataSource(options: DataSourceOptions): Promise<DataSource> {
  const dataSource = new DataSource(options);
  await dataSource.initialize();
  try {
    await dataSource.query(`CREATE SCHEMA IF NOT EXISTS "${AUTH_SCHEMA}"`);
    for (const table of LEGACY_TABLES) {
      await dataSource.query(
        `DO $$ BEGIN
           IF to_regclass('public.${table}') IS NOT NULL AND to_regclass('${AUTH_SCHEMA}.${table}') IS NULL THEN
             ALTER TABLE public."${table}" SET SCHEMA "${AUTH_SCHEMA}";
           END IF;
         END $$`,
      );
    }
    await dataSource.runMigrations({ transaction: 'each' });
  } catch (error) {
    await dataSource.destroy();
    throw error;
  }
  return dataSource;
}
