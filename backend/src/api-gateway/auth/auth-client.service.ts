import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  AUTH_SERVICE,
  AuthPatterns,
  type AuthResult,
  type ChangePasswordPayload,
  type LoginDto,
  type PublicUser,
  type RegisterDto,
  type VerifyTokenPayload,
} from '../../contracts/auth.contracts.js';
import type { ServiceHealth } from '../../contracts/health.contracts.js';
import { sendRpc } from '../rpc/send-rpc.js';

/** Envoltorio tipado del ClientProxy TCP hacia auth-service. */
@Injectable()
export class AuthClient {
  private readonly logger = new Logger(AuthClient.name);

  constructor(@Inject(AUTH_SERVICE) private readonly client: ClientProxy) {}

  register(dto: RegisterDto) {
    return this.send<AuthResult>(AuthPatterns.register, dto);
  }

  login(dto: LoginDto) {
    return this.send<AuthResult>(AuthPatterns.login, dto);
  }

  verify(token: string) {
    return this.send<PublicUser>(AuthPatterns.verify, { token } satisfies VerifyTokenPayload);
  }

  changePassword(payload: ChangePasswordPayload) {
    return this.send<{ ok: true }>(AuthPatterns.changePassword, payload);
  }

  health() {
    return this.send<ServiceHealth>(AuthPatterns.health, {});
  }

  private send<T>(pattern: string, payload: unknown): Promise<T> {
    return sendRpc<T>(this.client, pattern, payload, { serviceName: 'autenticación', logger: this.logger });
  }
}
