import { createHash } from 'node:crypto';
import { AuthenticationError, type AuthenticationRegistry } from '@nestjs/authentication';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { ApiTokenScope, PublicUser } from '../../contracts/auth.contracts.js';
import { ApiKeyAuth } from './api-key-auth.provider.js';
import type { AuthClient } from './auth-client.service.js';

const user: PublicUser = { id: 'u1', email: 'ana@example.com', name: 'Ana', createdAt: new Date(0).toISOString() };

/** El hash que guarda auth-service (`ApiKeyProvider`: SHA-256 en base64url). */
const sha = (text: string) => createHash('sha256').update(text).digest('base64url');

const httpContext = (method: string, url: string, authorization?: string) => {
  const request = { method, originalUrl: url, url, headers: authorization ? { authorization } : {} };
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
    getArgByIndex: () => undefined,
    getArgs: () => [request],
  } as unknown as ExecutionContext;
};

describe('ApiKeyAuth', () => {
  let findToken: ReturnType<typeof vi.fn>;
  let provider: ApiKeyAuth;
  let key: string;

  const withScopes = (scopes: ApiTokenScope[], hash: string) =>
    findToken.mockResolvedValue({ hash, user, scopes, expiresAt: null });

  beforeEach(() => {
    findToken = vi.fn();
    const registry = { registerProvider: vi.fn() } as unknown as AuthenticationRegistry;
    provider = new ApiKeyAuth({ findToken } as unknown as AuthClient, registry);
    key = provider.generate().key;
  });

  it('genera tokens con el prefijo aula_', () => {
    expect(key).toMatch(/^aula_[0-9a-f]{16}_/);
  });

  it('deja pasar /mcp con jobs:process', async () => {
    const hash = sha(key);
    withScopes(['jobs:process'], hash);
    const result = await provider.authenticate(httpContext('POST', '/mcp', `Bearer ${key}`));
    expect(result?.user).toEqual(user);
  });

  it('rechaza con 403 una ruta para la que el token no tiene permiso', async () => {
    const hash = sha(key);
    withScopes(['jobs:process'], hash);
    await expect(provider.authenticate(httpContext('GET', '/api/catalog', `Bearer ${key}`))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('nunca acepta un token para gestionar tokens', async () => {
    const hash = sha(key);
    withScopes(['content:read', 'content:write', 'jobs:process'], hash);
    await expect(provider.authenticate(httpContext('POST', '/api/tokens', `Bearer ${key}`))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('un token con otro hash es 401', async () => {
    withScopes(['jobs:process'], 'otro-hash');
    await expect(provider.authenticate(httpContext('POST', '/mcp', `Bearer ${key}`))).rejects.toBeInstanceOf(
      AuthenticationError,
    );
  });

  it('sin token de este tipo, deja la petición a los demás proveedores', async () => {
    expect(await provider.authenticate(httpContext('GET', '/api/catalog'))).toBeNull();
    expect(await provider.authenticate(httpContext('GET', '/api/catalog', 'Bearer eyJhbGciOi.x.y'))).toBeNull();
    expect(findToken).not.toHaveBeenCalled();
  });
});
