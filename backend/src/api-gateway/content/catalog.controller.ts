import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ImportCatalogDto, RoadmapItemDto } from '../../contracts/catalog.contracts.js';
import { ContentClient } from './content-client.service.js';

/**
 * Catálogo de cuadernos del usuario de la sesión. Todas las rutas exigen sesión (guard
 * global) y el dueño sale siempre de la sesión, nunca del cuerpo de la petición.
 */
@Controller()
export class CatalogController {
  constructor(private readonly content: ContentClient) {}

  /** Plataforma → Categoría → Curso, con el Markdown de cada capítulo y nota, y el roadmap. */
  @Get('catalog')
  catalog(@CurrentUser() user: PublicUser) {
    return this.content.catalog(user.id);
  }

  /** Lo usa `aula migrar`: importa el contenido de los .md. Idempotente. */
  @Post('import/catalog')
  @HttpCode(200)
  importCatalog(@CurrentUser() user: PublicUser, @Body() dto: ImportCatalogDto) {
    return this.content.importCatalog(user.id, dto);
  }

  @Post('roadmap')
  createRoadmapItem(@CurrentUser() user: PublicUser, @Body() dto: RoadmapItemDto) {
    return this.content.createRoadmapItem(user.id, dto);
  }

  @Put('roadmap/:id')
  updateRoadmapItem(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RoadmapItemDto,
  ) {
    return this.content.updateRoadmapItem(user.id, id, dto);
  }

  @Delete('roadmap/:id')
  @HttpCode(204)
  async deleteRoadmapItem(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.content.deleteRoadmapItem(user.id, id);
  }
}
