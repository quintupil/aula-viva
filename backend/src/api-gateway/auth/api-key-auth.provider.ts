import {
  ApiKeyProvider,
  type ApiKeyRecord,
  AuthenticationRegistry,
} from '@nestjs/authentication';
import { ForbiddenException, Injectable, type ExecutionContext } from '@nestjs/common';
import { API_TOKEN_PREFIX, type ApiTokenScope, type PublicUser } from '../../contracts/auth.contracts.js';
import { requiredScope } from './api-token-scopes.js';
import { AuthClient } from './auth-client.service.js';

/** Lo mínimo que se lee de la petición HTTP (la de una ruta o la que trae una llamada MCP). */
interface RequestLike {
  method?: string;
  originalUrl?: string;
  url?: string;
}

/**
 * Tokens de API: `Authorization: Bearer aula_<id>_<secreto>` (fase 3). Para la CLI y para
 * Claude Code en `/mcp`. auth-service guarda el hash; aquí se compara (en tiempo constante,
 * lo hace `ApiKeyProvider`) y se comprueba que el token tenga el scope que pide la ruta.
 * Corre después de `CookieAuth`: una petición con cookie de sesión no llega aquí.
 */
@Injectable()
export class ApiKeyAuth extends ApiKeyProvider<PublicUser> {
  /** Scopes del token que acaba de buscar `findKey`, por el objeto usuario que devolvió (por petición). */
  private readonly scopesByUser = new WeakMap<PublicUser, ApiTokenScope[]>();

  constructor(
    private readonly authClient: AuthClient,
    registry: AuthenticationRegistry,
  ) {
    super({ prefix: API_TOKEN_PREFIX, realm: 'aula-viva' });
    registry.registerProvider(this, { order: 2 });
  }

  protected async findKey(id: string): Promise<ApiKeyRecord<PublicUser> | null> {
    const record = await this.authClient.findToken(id);
    if (!record) return null;
    // Un objeto nuevo por petición: la clave del WeakMap no se comparte entre peticiones.
    const user = { ...record.user };
    this.scopesByUser.set(user, record.scopes);
    return { hash: record.hash, user, expiresAt: record.expiresAt ? new Date(record.expiresAt) : null };
  }

  override async authenticate(context: ExecutionContext) {
    const result = await super.authenticate(context);
    if (!result) return null;
    const request = requestOf(context);
    const path = (request?.originalUrl ?? request?.url ?? '').split('?')[0];
    const needed = requiredScope(request?.method ?? 'GET', path);
    if (needed === null) {
      throw new ForbiddenException('Esta acción necesita la sesión del navegador, no un token de API.');
    }
    const scopes = this.scopesByUser.get(result.user) ?? [];
    if (!scopes.includes(needed)) {
      throw new ForbiddenException(`El token no tiene el permiso «${needed}».`);
    }
    return result;
  }
}

/** La petición HTTP de una ruta o la de una llamada MCP (`[input, { request }]`). */
function requestOf(context: ExecutionContext): RequestLike | undefined {
  if (context.getType() === 'http') return context.switchToHttp().getRequest<RequestLike>();
  const call: unknown = context.getArgByIndex(1);
  if (typeof call === 'object' && call !== null && 'request' in call) {
    return (call as { request?: RequestLike }).request;
  }
  return undefined;
}
