import { requiredScope } from './api-token-scopes.js';

describe('requiredScope', () => {
  it('el endpoint MCP exige jobs:process, con cualquier método', () => {
    expect(requiredScope('POST', '/mcp')).toBe('jobs:process');
    expect(requiredScope('GET', '/mcp/')).toBe('jobs:process');
  });

  it('la lectura REST exige content:read y la escritura content:write', () => {
    expect(requiredScope('GET', '/api/catalog')).toBe('content:read');
    expect(requiredScope('POST', '/api/nodes/1/transcript')).toBe('content:write');
    expect(requiredScope('DELETE', '/api/roadmap/1')).toBe('content:write');
    expect(requiredScope('GET', '/api/auth/me')).toBe('content:read');
  });

  it('los tokens y la cuenta no se gestionan con un token', () => {
    expect(requiredScope('GET', '/api/tokens')).toBeNull();
    expect(requiredScope('POST', '/api/tokens')).toBeNull();
    expect(requiredScope('DELETE', '/api/tokens/abc')).toBeNull();
    expect(requiredScope('PATCH', '/api/auth/password')).toBeNull();
    expect(requiredScope('POST', '/api/auth/logout')).toBeNull();
  });

  it('no confunde rutas que solo empiezan igual', () => {
    expect(requiredScope('GET', '/api/tokensx')).toBe('content:read');
    expect(requiredScope('POST', '/mcpx')).toBe('content:write');
  });
});
