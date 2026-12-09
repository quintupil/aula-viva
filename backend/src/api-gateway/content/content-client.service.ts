import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { CONTENT_SERVICE, ContentPatterns } from '../../contracts/content.contracts.js';
import type { ServiceHealth } from '../../contracts/health.contracts.js';
import { sendRpc } from '../rpc/send-rpc.js';

/** Envoltorio tipado del ClientProxy TCP hacia content-service. Crece en la fase 1. */
@Injectable()
export class ContentClient {
  private readonly logger = new Logger(ContentClient.name);

  constructor(@Inject(CONTENT_SERVICE) private readonly client: ClientProxy) {}

  health() {
    return this.send<ServiceHealth>(ContentPatterns.health, {});
  }

  private send<T>(pattern: string, payload: unknown): Promise<T> {
    return sendRpc<T>(this.client, pattern, payload, { serviceName: 'contenido', logger: this.logger });
  }
}
