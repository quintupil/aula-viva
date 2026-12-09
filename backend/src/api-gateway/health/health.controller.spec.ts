import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TerminusModule } from '@nestjs/terminus';
import { AuthClient } from '../auth/auth-client.service.js';
import { ContentClient } from '../content/content-client.service.js';
import { HealthController } from './health.controller.js';

const up = { service: 'x', database: 'up' };

describe('HealthController (gateway)', () => {
  const auth = { health: vi.fn() };
  const content = { health: vi.fn() };
  let controller: HealthController;

  beforeEach(async () => {
    auth.health.mockReset().mockResolvedValue(up);
    content.health.mockReset().mockResolvedValue(up);
    const moduleRef = await Test.createTestingModule({
      imports: [TerminusModule.forRoot({ logger: false })],
      controllers: [HealthController],
      providers: [
        { provide: AuthClient, useValue: auth },
        { provide: ContentClient, useValue: content },
      ],
    }).compile();
    controller = moduleRef.get(HealthController);
  });

  it('health no depende de nadie', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
  });

  it('ready está ok cuando ambos microservicios responden', async () => {
    const result = await controller.ready();

    expect(result.status).toBe('ok');
    expect(Object.keys(result.info ?? {})).toEqual(['auth-service', 'content-service']);
  });

  it('ready responde 503 y marca el servicio caído', async () => {
    content.health.mockRejectedValue(new ServiceUnavailableException('El servicio de contenido no está disponible'));

    const error = await controller.ready().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    const body = (error as ServiceUnavailableException).getResponse() as {
      info: Record<string, unknown>;
      error: Record<string, { status: string }>;
    };
    expect(body.error['content-service'].status).toBe('down');
    expect(body.info['auth-service']).toBeDefined();
  });
});
