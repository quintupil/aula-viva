import {
  HttpException,
  InternalServerErrorException,
  type Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import type { RpcErrorPayload } from '../../contracts/auth.contracts.js';

export const RPC_TIMEOUT_MS = 5000;

const isRpcErrorPayload = (error: unknown): error is RpcErrorPayload =>
  typeof error === 'object' &&
  error !== null &&
  typeof (error as RpcErrorPayload).statusCode === 'number' &&
  typeof (error as RpcErrorPayload).message === 'string';

export interface SendRpcOptions {
  /** Nombre legible del servicio, para el mensaje del 503. */
  serviceName: string;
  logger: Logger;
  timeoutMs?: number;
}

/**
 * Envía un mensaje request-response a un microservicio y traduce los errores a HTTP.
 *
 * - `send()` no tiene timeout por defecto: se aplica uno.
 * - Los errores del microservicio llegan como el objeto del RpcException
 *   (`RpcErrorPayload`): se convierten en HttpException con el mismo código.
 * - Timeout o error de conexión → 503. Cualquier otro → 500.
 */
export async function sendRpc<T>(
  client: ClientProxy,
  pattern: string,
  payload: unknown,
  { serviceName, logger, timeoutMs = RPC_TIMEOUT_MS }: SendRpcOptions,
): Promise<T> {
  try {
    return await firstValueFrom(client.send<T>(pattern, payload).pipe(timeout(timeoutMs)));
  } catch (error) {
    if (isRpcErrorPayload(error)) {
      throw new HttpException(error.message, error.statusCode);
    }
    logger.error(`Error llamando a ${pattern}`, error instanceof Error ? error.stack : error);
    if (error instanceof Error && (error.name === 'TimeoutError' || 'code' in error)) {
      throw new ServiceUnavailableException(`El servicio de ${serviceName} no está disponible`);
    }
    throw new InternalServerErrorException();
  }
}
