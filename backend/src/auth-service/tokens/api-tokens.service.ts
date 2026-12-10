import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  ApiTokenRecord,
  ApiTokenView,
  CreateApiTokenPayload,
  DeleteApiTokenPayload,
  RpcErrorPayload,
} from '../../contracts/auth.contracts.js';
import { UsersRepository } from '../users/users.repository.js';
import { ApiToken } from './api-token.entity.js';

/** Cada cuántos milisegundos, como mucho, se actualiza `last_used_at` (no se escribe en cada petición). */
const LAST_USED_RESOLUTION_MS = 60_000;
const MAX_TOKENS_PER_USER = 20;

export const toTokenView = (t: ApiToken): ApiTokenView => ({
  id: t.id,
  name: t.name,
  keyId: t.keyId,
  scopes: t.scopes,
  createdAt: t.createdAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
  expiresAt: t.expiresAt?.toISOString() ?? null,
});

const rpc = (statusCode: number, message: string) => new RpcException({ statusCode, message } satisfies RpcErrorPayload);

/**
 * Tokens de API. El token lo genera el gateway (`ApiKeyProvider.generate()`) y aquí llegan
 * solo su id público y su hash: el token en claro nunca pasa por este servicio.
 */
@Injectable()
export class ApiTokensService {
  constructor(
    @InjectRepository(ApiToken) private readonly tokens: Repository<ApiToken>,
    private readonly users: UsersRepository,
  ) {}

  async list(userId: string): Promise<ApiTokenView[]> {
    const rows = await this.tokens.find({ where: { userId }, order: { createdAt: 'DESC' } });
    return rows.map(toTokenView);
  }

  async create(payload: CreateApiTokenPayload): Promise<ApiTokenView> {
    if ((await this.tokens.count({ where: { userId: payload.userId } })) >= MAX_TOKENS_PER_USER) {
      throw rpc(409, `Ya tienes ${MAX_TOKENS_PER_USER} tokens; borra alguno antes de crear otro.`);
    }
    const saved = await this.tokens.save(
      this.tokens.create({
        userId: payload.userId,
        name: payload.name,
        keyId: payload.keyId,
        tokenHash: payload.hash,
        scopes: [...new Set(payload.scopes)],
        expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
      }),
    );
    return toTokenView(saved);
  }

  async delete({ userId, id }: DeleteApiTokenPayload): Promise<{ ok: true }> {
    const result = await this.tokens.delete({ id, userId });
    if (!result.affected) throw rpc(404, 'No se encontró el token.');
    return { ok: true };
  }

  /** El token con su usuario, para verificarlo en el gateway; null si no existe o el usuario ya no está. */
  async find(keyId: string): Promise<ApiTokenRecord | null> {
    const token = await this.tokens
      .createQueryBuilder('t')
      .addSelect('t.tokenHash')
      .where('t.keyId = :keyId', { keyId })
      .getOne();
    if (!token) return null;
    const user = await this.users.findById(token.userId);
    if (!user) return null;
    const now = Date.now();
    if (!token.lastUsedAt || now - token.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
      await this.tokens.update({ id: token.id }, { lastUsedAt: new Date(now) });
    }
    return {
      hash: token.tokenHash,
      user,
      scopes: token.scopes,
      expiresAt: token.expiresAt?.toISOString() ?? null,
    };
  }
}
