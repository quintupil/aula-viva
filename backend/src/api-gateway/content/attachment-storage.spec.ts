import { describe, expect, it } from 'vitest';
import { DEFAULT_FILES_MAX_BYTES, fileIdOf, filesMaxBytes, newStorageKey, storageKeyFor } from './attachment-storage.js';

describe('attachment-storage', () => {
  it('la clave reparte los archivos por los dos primeros caracteres del id', () => {
    expect(storageKeyFor('ab12cd34-0000-4000-8000-000000000000')).toBe('ab/ab12cd34-0000-4000-8000-000000000000');
  });

  it('una clave nueva solo tiene caracteres de un uuid y se puede volver al id', () => {
    const key = newStorageKey();
    expect(key).toMatch(/^[0-9a-f]{2}\/[0-9a-f-]{36}$/);
    expect(storageKeyFor(fileIdOf(key))).toBe(key);
  });

  it('el límite es 500 MB salvo que FILES_MAX_BYTES diga otro número válido', () => {
    expect(DEFAULT_FILES_MAX_BYTES).toBe(500 * 1024 * 1024);
    expect(filesMaxBytes(undefined)).toBe(DEFAULT_FILES_MAX_BYTES);
    expect(filesMaxBytes('abc')).toBe(DEFAULT_FILES_MAX_BYTES);
    expect(filesMaxBytes('-5')).toBe(DEFAULT_FILES_MAX_BYTES);
    expect(filesMaxBytes('1048576')).toBe(1_048_576);
  });
});
