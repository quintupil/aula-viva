import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import type {
  CatalogView,
  ImportCatalogDto,
  ImportReport,
  RoadmapItemDto,
} from '../../contracts/catalog.contracts.js';
import { CONTENT_SERVICE, ContentPatterns } from '../../contracts/content.contracts.js';
import type { ServiceHealth } from '../../contracts/health.contracts.js';
import { sendRpc } from '../rpc/send-rpc.js';

/** Envoltorio tipado del ClientProxy TCP hacia content-service. */
const IMPORT_TIMEOUT_MS = 120_000;

@Injectable()
export class ContentClient {
  private readonly logger = new Logger(ContentClient.name);

  constructor(@Inject(CONTENT_SERVICE) private readonly client: ClientProxy) {}

  health() {
    return this.send<ServiceHealth>(ContentPatterns.health, {});
  }

  catalog(ownerId: string) {
    return this.send<CatalogView>(ContentPatterns.catalogGet, { ownerId });
  }

  /** Una importación escribe muchas filas en una transacción: tiene más tiempo que el resto. */
  importCatalog(ownerId: string, catalog: ImportCatalogDto) {
    return this.send<ImportReport>(ContentPatterns.importCatalog, { ownerId, catalog }, IMPORT_TIMEOUT_MS);
  }

  createRoadmapItem(ownerId: string, item: RoadmapItemDto) {
    return this.send<{ id: string }>(ContentPatterns.roadmapCreate, { ownerId, item });
  }

  updateRoadmapItem(ownerId: string, id: string, item: RoadmapItemDto) {
    return this.send<{ id: string }>(ContentPatterns.roadmapUpdate, { ownerId, id, item });
  }

  deleteRoadmapItem(ownerId: string, id: string) {
    return this.send<{ ok: true }>(ContentPatterns.roadmapDelete, { ownerId, id });
  }

  /** Mensaje de la fase 2 con el dueño de la sesión. */
  call<T>(pattern: string, ownerId: string, payload: object = {}): Promise<T> {
    return this.send<T>(pattern, { ownerId, ...payload });
  }

  private send<T>(pattern: string, payload: unknown, timeoutMs?: number): Promise<T> {
    return sendRpc<T>(this.client, pattern, payload, { serviceName: 'contenido', logger: this.logger, timeoutMs });
  }
}
