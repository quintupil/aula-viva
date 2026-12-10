import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
} from '@nestjs/authentication';
import { HttpException, Injectable, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { AuthClient } from './auth-client.service.js';

export const SESSION_COOKIE = 'access_token';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: PublicUser;
  }
}

/**
 * Lee el JWT de la cookie httpOnly y le pide a auth-service que lo valide.
 * Lo registra el guard global de @nestjs/authentication: toda ruta exige
 * sesión salvo las marcadas con @Public().
 */
@Injectable()
export class CookieAuth extends AuthenticationProvider<PublicUser> {
  constructor(
    private readonly authClient: AuthClient,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  async authenticate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const token: unknown = request.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || !token) return null; // sin credenciales: el guard responde 401

    try {
      return { user: await this.authClient.verify(token) };
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 401) {
        throw new AuthenticationError('Sesión inválida o expirada');
      }
      throw error; // p. ej. 503 si auth-service no responde
    }
  }
}
