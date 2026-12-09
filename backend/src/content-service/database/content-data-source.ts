import { DataSource, type DataSourceOptions } from 'typeorm';
import { CONTENT_SCHEMA } from '../../contracts/content.contracts.js';

/**
 * Inicializa la conexión de content-service. TypeORM crea su tabla de
 * migraciones dentro de `schema`, pero no crea el esquema: por eso se crea aquí,
 * antes de correr las migraciones.
 *
 * Se usa como `dataSourceFactory` de TypeOrmModule, con `migrationsRun: false`
 * en las opciones (las corre esta función, después del esquema).
 */
export async function initContentDataSource(options: DataSourceOptions): Promise<DataSource> {
  const dataSource = new DataSource(options);
  await dataSource.initialize();
  try {
    await dataSource.query(`CREATE SCHEMA IF NOT EXISTS "${CONTENT_SCHEMA}"`);
    await dataSource.runMigrations({ transaction: 'each' });
  } catch (error) {
    await dataSource.destroy();
    throw error;
  }
  return dataSource;
}
