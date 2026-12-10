import type { DataSourceOptions } from 'typeorm';

const calls: string[] = [];
const dataSource = {
  initialize: vi.fn(async () => {
    calls.push('initialize');
  }),
  query: vi.fn(async (sql: string) => {
    calls.push(sql.replace(/\s+/g, ' ').trim());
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

const { initAuthDataSource } = await import('./auth-data-source.js');

const options = { type: 'postgres', schema: 'auth' } as DataSourceOptions;

describe('initAuthDataSource', () => {
  beforeEach(() => {
    calls.length = 0;
    vi.clearAllMocks();
  });

  it('crea el esquema y traslada el historial antes que users, y después migra', async () => {
    await expect(initAuthDataSource(options)).resolves.toBe(dataSource);

    expect(calls[0]).toBe('initialize');
    expect(calls[1]).toBe('CREATE SCHEMA IF NOT EXISTS "auth"');
    expect(calls[2]).toContain(`ALTER TABLE public."migrations" SET SCHEMA "auth"`);
    expect(calls[2]).toContain(`to_regclass('auth.migrations') IS NULL`);
    expect(calls[3]).toContain(`ALTER TABLE public."users" SET SCHEMA "auth"`);
    expect(calls[4]).toBe('runMigrations');
  });

  it('cierra la conexión y propaga el error si algo falla', async () => {
    dataSource.runMigrations.mockRejectedValueOnce(new Error('falló'));

    await expect(initAuthDataSource(options)).rejects.toThrow('falló');

    expect(dataSource.destroy).toHaveBeenCalledOnce();
  });
});
