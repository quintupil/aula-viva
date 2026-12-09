import {
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import {
  AUTH_SERVICE,
  AuthPatterns,
  type AuthResult,
  type LoginDto,
  type PublicUser,
  type RegisterDto,
  type RpcErrorPayload,
  type VerifyTokenPayload,
} from '../../contracts/auth.contracts.js';

const RPC_TIMEOUT_MS = 5000;

const isRpcErrorPayload = (error: unknown): error is RpcErrorPayload =>
  typeof error === 'object' &&
  error !== null &&
  typeof (error as RpcErrorPayload).statusCode === 'number' &&
  typeof (error as RpcErrorPayload).message === 'string';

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

  /**
   * send() no tiene timeout por defecto. Además, los errores del microservicio
   * llegan como el objeto del RpcException: se traducen a HttpException.
   */
  private async send<T>(pattern: string, payload: unknown): Promise<T> {
    try {
      return await firstValueFrom(this.client.send<T>(pattern, payload).pipe(timeout(RPC_TIMEOUT_MS)));
    } catch (error) {
      if (isRpcErrorPayload(error)) {
        throw new HttpException(error.message, error.statusCode);
      }
      this.logger.error(`Error llamando a ${pattern}`, error instanceof Error ? error.stack : error);
      if (error instanceof Error && (error.name === 'TimeoutError' || 'code' in error)) {
        throw new ServiceUnavailableException('El servicio de autenticación no está disponible');
      }
      throw new InternalServerErrorException();
    }
  }
}
