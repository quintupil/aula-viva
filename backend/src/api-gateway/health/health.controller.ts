import { Public } from '@nestjs/authentication';
import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import { AuthClient } from '../auth/auth-client.service.js';
import { ContentClient } from '../content/content-client.service.js';

/**
 * GET /api/health: el gateway está vivo (sin dependencias).
 * GET /api/ready: cada microservicio responde y su base de datos también; 503 si alguno falla.
 */
@Public()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly auth: AuthClient,
    private readonly content: ContentClient,
  ) {}

  @Get('health')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.serviceCheck('auth-service', () => this.auth.health()),
      () => this.serviceCheck('content-service', () => this.content.health()),
    ]);
  }

  // attempt() no debe devolver nada: lo que devuelve se copia en la respuesta.
  private serviceCheck(key: string, ping: () => Promise<unknown>) {
    return this.indicators
      .check(key)
      .attempt(async () => {
        await ping();
      })
      .withTimeout('3s');
  }
}
