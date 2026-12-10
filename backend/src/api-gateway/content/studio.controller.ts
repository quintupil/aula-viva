import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ContentPatterns } from '../../contracts/content.contracts.js';
import {
  ApproveArtifactDto,
  CreateCategoryDto,
  CreateNodeDto,
  CreateNotebookDto,
  ImportOutlineDto,
  IngestTranscriptDto,
  type JobView,
  JobsQueryDto,
  NotebookQueryDto,
  type OutlineImportResult,
  type OutlineView,
  type ReviewItem,
  type SourceDetail,
  UpdateNodeDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import { ContentClient } from './content-client.service.js';

const P = ContentPatterns;

/**
 * Fase 2: armar cuadernos desde la web, cargar transcripciones, cola y revisión.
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
    return this.content.call<{ id: string; code: string }>(P.notebookCreate, user.id, { dto });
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

  // ── Estructura ──

  @Get('notebooks/:id/outline')
  outline(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<OutlineView>(P.outlineGet, user.id, { id });
  }

  /** Pegar el temario de Udemy. Con `dryRun: true` solo devuelve lo que se leyó. */
  @Post('notebooks/:id/outline/import')
  @HttpCode(200)
  importOutline(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ImportOutlineDto) {
    return this.content.call<OutlineImportResult>(P.outlineImport, user.id, { id, dto });
  }

  @Post('notebooks/:id/nodes')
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
  review(@CurrentUser() user: PublicUser, @Query() { notebookId }: NotebookQueryDto) {
    return this.content.call<ReviewItem[]>(P.reviewList, user.id, { notebookId });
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
