import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CreateApiTokenDto, type PublicUser } from '../../contracts/auth.contracts.js';
import { ApiKeyAuth } from './api-key-auth.provider.js';
import { AuthClient } from './auth-client.service.js';
import { CookieAuth } from './cookie-auth.provider.js';

/**
 * Tokens de API (fase 3). Solo con la sesión del navegador: `ApiKeyAuth` rechaza estas rutas
 * con un token. El token en claro se devuelve una sola vez, al crearlo.
 */
// Solo la cookie: un token filtrado no puede crear otros (además, ApiKeyAuth rechaza estas rutas).
@Authenticate({ providers: [CookieAuth] })
@Controller('tokens')
export class TokensController {
  constructor(
    private readonly authClient: AuthClient,
    private readonly apiKeys: ApiKeyAuth,
  ) {}

  @Get()
  list(@CurrentUser() user: PublicUser) {
    return this.authClient.listTokens(user.id);
  }

  @Post()
  async create(@CurrentUser() user: PublicUser, @Body() dto: CreateApiTokenDto) {
    const { key, id, hash } = this.apiKeys.generate();
    const expiresAt = dto.expiresInDays ? new Date(Date.now() + dto.expiresInDays * 86_400_000).toISOString() : null;
    const view = await this.authClient.createToken({
      userId: user.id,
      name: dto.name,
      keyId: id,
      hash,
      scopes: dto.scopes,
      expiresAt,
    });
    return { ...view, token: key };
  }

  @Delete(':id')
  @HttpCode(204)
  async delete(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.authClient.deleteToken(user.id, id);
  }
}
