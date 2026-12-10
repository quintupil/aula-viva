import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import type { ImportCatalogDto, RoadmapItemDto } from '../../contracts/catalog.contracts.js';
import { ContentPatterns, type OwnedPayload } from '../../contracts/content.contracts.js';
import { CatalogService } from './catalog.service.js';
import { ImportService } from './import.service.js';
import { RoadmapService } from './roadmap.service.js';

/**
 * Mensajes del catálogo. El gateway valida los DTOs y pone `ownerId` desde la sesión;
 * content-service no está expuesto fuera de la red interna.
 */
@Controller()
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly importer: ImportService,
    private readonly roadmap: RoadmapService,
  ) {}

  @MessagePattern(ContentPatterns.catalogGet)
  getCatalog(@Payload() { ownerId }: OwnedPayload) {
    return this.catalog.getCatalog(ownerId);
  }

  @MessagePattern(ContentPatterns.importCatalog)
  importCatalog(@Payload() { ownerId, catalog }: OwnedPayload & { catalog: ImportCatalogDto }) {
    return this.importer.importCatalog(ownerId, catalog);
  }

  @MessagePattern(ContentPatterns.roadmapCreate)
  createRoadmapItem(@Payload() { ownerId, item }: OwnedPayload & { item: RoadmapItemDto }) {
    return this.roadmap.create(ownerId, item);
  }

  @MessagePattern(ContentPatterns.roadmapUpdate)
  updateRoadmapItem(@Payload() { ownerId, id, item }: OwnedPayload & { id: string; item: RoadmapItemDto }) {
    return this.roadmap.update(ownerId, id, item);
  }

  @MessagePattern(ContentPatterns.roadmapDelete)
  async deleteRoadmapItem(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    await this.roadmap.remove(ownerId, id);
    return { ok: true };
  }
}
