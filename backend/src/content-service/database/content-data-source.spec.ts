import type { DataSourceOptions } from 'typeorm';

const calls: string[] = [];
const dataSource = {
  initialize: vi.fn(async () => {
    calls.push('initialize');
  }),
  query: vi.fn(async (sql: string) => {
    calls.push(sql);
  }),
  runMigrations: vi.fn(async () => {
    calls.push('runMigrations');
  }),
  destroy: vi.fn(async () => {
    calls.push('destroy');
  }),
};

vi.mock('typeorm', () => ({
  DataSource: vi.fn(function DataSource() {
    return dataSource;
  }),
}));

const { initContentDataSource } = await import('./content-data-source.js');

const options = { type: 'postgres', schema: 'content' } as DataSourceOptions;

describe('initContentDataSource', () => {
  beforeEach(() => {
    calls.length = 0;
    vi.clearAllMocks();
  });

  it('crea el esquema content antes de correr las migraciones', async () => {
    await expect(initContentDataSource(options)).resolves.toBe(dataSource);

    expect(calls).toEqual(['initialize', 'CREATE SCHEMA IF NOT EXISTS "content"', 'runMigrations']);
    expect(dataSource.runMigrations).toHaveBeenCalledWith({ transaction: 'each' });
  });

  it('cierra la conexión y propaga el error si una migración falla', async () => {
    dataSource.runMigrations.mockRejectedValueOnce(new Error('extension "vector" is not available'));

    await expect(initContentDataSource(options)).rejects.toThrow('extension "vector" is not available');

    expect(dataSource.destroy).toHaveBeenCalledOnce();
  });
});
