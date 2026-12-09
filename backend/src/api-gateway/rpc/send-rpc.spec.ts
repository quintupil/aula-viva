import { HttpException, Logger } from '@nestjs/common';
import type { ClientProxy } from '@nestjs/microservices';
import { NEVER, of, throwError } from 'rxjs';
import { sendRpc } from './send-rpc.js';

const clientReturning = (observable: ReturnType<ClientProxy['send']>) =>
  ({ send: vi.fn().mockReturnValue(observable) }) as unknown as ClientProxy;

const options = { serviceName: 'contenido', logger: new Logger('test') };

const httpError = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    return error as HttpException;
  }
  throw new Error('se esperaba un HttpException');
};

describe('sendRpc', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('devuelve la respuesta del microservicio', async () => {
    const send = vi.fn().mockReturnValue(of({ ok: true }));
    const client = { send } as unknown as ClientProxy;

    await expect(sendRpc(client, 'content.health', {}, options)).resolves.toEqual({ ok: true });
    expect(send).toHaveBeenCalledWith('content.health', {});
  });

  it('traduce un RpcErrorPayload al mismo código HTTP', async () => {
    const client = clientReturning(throwError(() => ({ statusCode: 409, message: 'Ya existe' })));

    const error = await httpError(sendRpc(client, 'x', {}, options));

    expect(error.getStatus()).toBe(409);
    expect(error.message).toBe('Ya existe');
  });

  it('responde 503 con el nombre del servicio si no contesta a tiempo', async () => {
    const error = await httpError(sendRpc(clientReturning(NEVER), 'x', {}, { ...options, timeoutMs: 10 }));

    expect(error.getStatus()).toBe(503);
    expect(error.message).toBe('El servicio de contenido no está disponible');
  });

  it('responde 503 si la conexión falla', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

    const error = await httpError(sendRpc(clientReturning(throwError(() => refused)), 'x', {}, options));

    expect(error.getStatus()).toBe(503);
  });

  it('responde 500 ante cualquier otro error', async () => {
    const error = await httpError(sendRpc(clientReturning(throwError(() => new Error('boom'))), 'x', {}, options));

    expect(error.getStatus()).toBe(500);
  });
});
