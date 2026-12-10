import type { ApiTokenScope } from '../../contracts/auth.contracts.js';

/**
 * Qué scope necesita un token de API para una petición HTTP. `null`: la ruta no admite
 * tokens (gestión de tokens y de la cuenta), solo la sesión del navegador.
 *
 * `path` es la ruta sin la cadena de consulta, con el prefijo global (`/api/...`); el
 * endpoint MCP queda fuera del prefijo, en `/mcp`.
 */
export function requiredScope(method: string, path: string): ApiTokenScope | null {
  const clean = path.replace(/\/+$/, '') || '/';
  if (clean === '/mcp' || clean.startsWith('/mcp/')) return 'jobs:process';
  if (clean === '/api/tokens' || clean.startsWith('/api/tokens/')) return null;
  if (clean.startsWith('/api/auth/') && clean !== '/api/auth/me') return null;
  return ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) ? 'content:read' : 'content:write';
}
