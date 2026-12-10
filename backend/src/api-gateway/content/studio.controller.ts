import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ContentPatterns } from '../../contracts/content.contracts.js';
import {
  ApproveArtifactDto,
  CreateCategoryDto,
  CreateMaterialDto,
  CreateNodeDto,
  CreateNotebookDto,
  ImportOutlineDto,
  IngestTranscriptDto,
  type JobView,
  JobsQueryDto,
  NoteDto,
  type OutlineImportResult,
  type OutlineView,
  type ReviewItem,
  ReviewQueryDto,
  type SourceDetail,
  StartMaterialDto,
  UpdateMaterialDto,
  UpdateNodeDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import { CreateTemplateDto, type TemplateView, UpdateTemplateDto } from '../../contracts/template.contracts.js';
import { ContentClient } from './content-client.service.js';

const P = ContentPatterns;

/**
 * Edición desde la web: cuadernos, materiales y plantillas (fase 2.5), estructura,
 * transcripciones, cola y revisión (fase 2).
 * Todas las rutas exigen sesión (guard global); el dueño sale de la sesión.
 */
@Controller()
export class StudioController {
  constructor(private readonly content: ContentClient) {}

  // ── Categorías y cuadernos ──

  @Post('categories')
  createCategory(@CurrentUser() user: PublicUser, @Body() dto: CreateCategoryDto) {
    return this.content.call(P.categoryCreate, user.id, { dto });
  }

  @Post('notebooks')
  createNotebook(@CurrentUser() user: PublicUser, @Body() dto: CreateNotebookDto) {
    return this.content.call<{ id: string; slug: string }>(P.notebookCreate, user.id, { dto });
  }

  @Patch('notebooks/:id')
  updateNotebook(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNotebookDto) {
    return this.content.call(P.notebookUpdate, user.id, { id, dto });
  }

  @Delete('notebooks/:id')
  @HttpCode(204)
  async deleteNotebook(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.content.call(P.notebookDelete, user.id, { id });
  }

  // ── Materiales ──

  @Post('materials')
  createMaterial(@CurrentUser() user: PublicUser, @Body() dto: CreateMaterialDto) {
    return this.content.call<{ id: string; code: string; notebookId: string; notebookSlug: string }>(P.materialCreate, user.id, {
      dto,
    });
  }

  @Patch('materials/:id')
  updateMaterial(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMaterialDto) {
    return this.content.call(P.materialUpdate, user.id, { id, dto });
  }

  /** Empieza un material planificado: recibe su código y pasa a «en curso». */
  @Post('materials/:id/start')
  startMaterial(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StartMaterialDto) {
    return this.content.call(P.materialStart, user.id, { id, dto });
  }

  @Delete('materials/:id')
  @HttpCode(204)
  async deleteMaterial(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.content.call(P.materialDelete, user.id, { id });
  }

  // ── Notas de un material ──

  /** Crea una nota en Markdown; el título es su primer `# ` y el slug sale de él. */
  @Post('materials/:id/notes')
  createNote(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string }>(P.noteCreate, user.id, { id, dto });
  }

  /** Reemplaza el contenido de una nota (versión nueva); el slug no cambia. */
  @Put('materials/:id/notes/:slug')
  updateNote(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string; version: number }>(P.noteUpdate, user.id, { id, slug, dto });
  }

  @Delete('materials/:id/notes/:slug')
  @HttpCode(204)
  async deleteNote(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string) {
    await this.content.call(P.noteDelete, user.id, { id, slug });
  }

  // ── Plantillas de material ──

  @Get('material-templates')
  templates(@CurrentUser() user: PublicUser) {
    return this.content.call<TemplateView[]>(P.templatesList, user.id, {});
  }

  @Post('material-templates')
  createTemplate(@CurrentUser() user: PublicUser, @Body() dto: CreateTemplateDto) {
    return this.content.call(P.templateCreate, user.id, { dto });
  }

  @Patch('material-templates/:id')
  updateTemplate(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTemplateDto) {
    return this.content.call(P.templateUpdate, user.id, { id, dto });
  }

  @Delete('material-templates/:id')
  @HttpCode(204)
  async deleteTemplate(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.content.call(P.templateDelete, user.id, { id });
  }

  // ── Estructura ──

  @Get('materials/:id/outline')
  outline(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<OutlineView>(P.outlineGet, user.id, { id });
  }

  /** Pegar el temario (plantillas con `outlineImport`). Con `dryRun: true` solo devuelve lo que se leyó. */
  @Post('materials/:id/outline/import')
  @HttpCode(200)
  importOutline(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ImportOutlineDto) {
    return this.content.call<OutlineImportResult>(P.outlineImport, user.id, { id, dto });
  }

  @Post('materials/:id/nodes')
  createNode(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateNodeDto) {
    return this.content.call(P.nodeCreate, user.id, { id, dto });
  }

  @Patch('nodes/:id')
  updateNode(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNodeDto) {
    return this.content.call(P.nodeUpdate, user.id, { id, dto });
  }

  @Delete('nodes/:id')
  @HttpCode(204)
  async deleteNode(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.content.call(P.nodeDelete, user.id, { id });
  }

  // ── Transcripciones (recursos) ──

  /** Carga o reemplaza la transcripción de un capítulo: queda pendiente, con su trabajo en cola. */
  @Post('nodes/:id/transcript')
  ingestTranscript(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: IngestTranscriptDto) {
    return this.content.call(P.transcriptIngest, user.id, { id, dto });
  }

  @Get('sources/:id')
  source(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<SourceDetail>(P.sourceGet, user.id, { id });
  }

  @Post('sources/:id/reprocess')
  @HttpCode(200)
  reprocess(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call(P.sourceReprocess, user.id, { id });
  }

  @Post('sources/:id/discard')
  @HttpCode(200)
  discardSource(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call(P.sourceDiscard, user.id, { id });
  }

  // ── Cola ──

  @Get('jobs')
  jobs(@CurrentUser() user: PublicUser, @Query() query: JobsQueryDto) {
    return this.content.call<JobView[]>(P.jobsList, user.id, { query });
  }

  @Post('jobs/:id/retry')
  @HttpCode(200)
  retryJob(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call(P.jobRetry, user.id, { id });
  }

  @Post('jobs/:id/cancel')
  @HttpCode(200)
  cancelJob(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call(P.jobCancel, user.id, { id });
  }

  // ── Revisión ──

  @Get('review')
  review(@CurrentUser() user: PublicUser, @Query() query: ReviewQueryDto) {
    return this.content.call<ReviewItem[]>(P.reviewList, user.id, { query });
  }

  @Post('artifacts/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveArtifactDto) {
    return this.content.call(P.artifactApprove, user.id, { id, dto });
  }

  @Post('artifacts/:id/discard')
  @HttpCode(200)
  discardArtifact(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call(P.artifactDiscard, user.id, { id });
  }
}
