import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ContentPatterns, TEXT_KINDS, type TextKind } from '../../contracts/content.contracts.js';
import {
  ApproveArtifactDto,
  CHAPTER_EDITABLE_KINDS,
  type ChapterDetail,
  type ChapterOriginalView,
  type ChapterTextsView,
  type ComparisonView,
  RequestTextDto,
  SaveComparisonDto,
  type ChapterArtifactVersionView,
  type ChapterReadingView,
  type ChapterEditableKind,
  MarkReadDto,
  type MaterialReadingView,
  ReadingBeatDto,
  type ReadingSessionView,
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
  SaveChapterArtifactDto,
  type SourceDetail,
  StartMaterialDto,
  UpdateMaterialDto,
  UpdateNodeDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import { CreateTemplateDto, type TemplateView, UpdateTemplateDto } from '../../contracts/template.contracts.js';
import { ProgressQueryDto, type ProgressView } from '../../contracts/progress.contracts.js';
import { ContentClient } from './content-client.service.js';
import { FileJanitor } from './file-janitor.service.js';

const P = ContentPatterns;

/** Los textos editables del capítulo: cualquier otro tipo en la ruta responde 400. */
const CHAPTER_KINDS = Object.fromEntries(CHAPTER_EDITABLE_KINDS.map((k) => [k, k])) as Record<ChapterEditableKind, ChapterEditableKind>;

const CHAPTER_TEXTS = Object.fromEntries(TEXT_KINDS.map((k) => [k, k])) as Record<TextKind, TextKind>;

/**
 * Edición desde la web: cuadernos, materiales y plantillas (fase 2.5), estructura,
 * transcripciones, cola y revisión (fase 2).
 * Todas las rutas exigen sesión (guard global); el dueño sale de la sesión.
 */
@Controller()
export class StudioController {
  constructor(
    private readonly content: ContentClient,
    private readonly janitor: FileJanitor,
  ) {}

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
    // Sus adjuntos se borraron en cascada: sus archivos se borran del disco.
    await this.janitor.purgeOrphans(user.id);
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
    await this.janitor.purgeOrphans(user.id);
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

  // ── Laboratorios de un material (D14): como las notas, en su propia lista ──

  @Post('materials/:id/labs')
  createLab(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string }>(P.noteCreate, user.id, { id, dto, kind: 'lab' });
  }

  @Put('materials/:id/labs/:slug')
  updateLab(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string; version: number }>(P.noteUpdate, user.id, { id, slug, dto, kind: 'lab' });
  }

  @Delete('materials/:id/labs/:slug')
  @HttpCode(204)
  async deleteLab(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string) {
    await this.content.call(P.noteDelete, user.id, { id, slug, kind: 'lab' });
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
    await this.janitor.purgeOrphans(user.id);
  }

  // ── El capítulo como espacio de trabajo (D10) ──

  /** Todo lo del capítulo para su página: síntesis, transcripción formateada, notas y recurso crudo. */
  @Get('nodes/:id')
  chapter(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<ChapterDetail>(P.chapterGet, user.id, { id });
  }

  /** Texto original del capítulo en Markdown, sin guardarlo: para escribir desde él (D14). */
  @Get('nodes/:id/original')
  chapterOriginal(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<ChapterOriginalView>(P.chapterOriginal, user.id, { id });
  }

  // ── Formatear, traducir, sintetizar y resumir a pedido (D15) ──

  @Get('nodes/:id/texts')
  chapterTexts(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<ChapterTextsView>(P.chapterTexts, user.id, { id });
  }

  /** Pone en la cola `formatted_text`, `translation`, `synthesis` o `digest` para que lo procese Claude Code. */
  @Post('nodes/:id/texts/:kind')
  requestChapterText(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', new ParseEnumPipe(CHAPTER_TEXTS)) kind: TextKind,
    @Body() dto: RequestTextDto,
  ) {
    return this.content.call<{ jobId: string }>(P.chapterTextRequest, user.id, { id, kind, dto });
  }

  /** El original y su traducción, párrafo a párrafo. */
  @Get('nodes/:id/comparison')
  chapterComparison(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<ComparisonView>(P.chapterComparison, user.id, { id });
  }

  /** Guarda lo editado en la comparación: una versión nueva de cada lado que cambió. */
  @Put('nodes/:id/comparison')
  saveChapterComparison(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveComparisonDto) {
    return this.content.call<{ baseVersion: number | null; translationVersion: number }>(P.chapterComparisonSave, user.id, { id, dto });
  }

  /** Síntesis o transcripción formateada editadas a mano: versión nueva, aprobada. */
  @Put('nodes/:id/artifacts/:kind')
  saveChapterArtifact(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', new ParseEnumPipe(CHAPTER_KINDS)) kind: ChapterEditableKind,
    @Body() dto: SaveChapterArtifactDto,
  ) {
    return this.content.call<{ id: string; version: number; action: string }>(P.chapterArtifactSave, user.id, { id, kind, dto });
  }

  // ── Leído y tiempo de lectura (D11-a) ──

  /** Abre una visita a la página del capítulo: el inicio es ahora. */
  @Post('nodes/:id/reading-sessions')
  startReading(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<ReadingSessionView>(P.readingStart, user.id, { id });
  }

  /** Segundos activos de la visita; la página lo manda cada minuto y al salir (sendBeacon: POST). */
  @Post('reading-sessions/:id/beat')
  @HttpCode(200)
  readingBeat(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReadingBeatDto) {
    return this.content.call<ReadingSessionView>(P.readingBeat, user.id, { id, dto });
  }

  /** Marca el capítulo como leído ahora y cierra la visita con su tiempo. */
  @Put('nodes/:id/read')
  markRead(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MarkReadDto) {
    return this.content.call<ChapterReadingView>(P.chapterMarkRead, user.id, { id, dto });
  }

  /** Quita la marca de leído (el tiempo registrado se conserva). */
  @Delete('nodes/:id/read')
  unmarkRead(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<ChapterReadingView>(P.chapterUnmarkRead, user.id, { id });
  }

  /** Visor de avance del roadmap (D11): el avance de cada material empezado. `tz`: zona del navegador. */
  @Get('progress')
  progress(@CurrentUser() user: PublicUser, @Query() query: ProgressQueryDto) {
    return this.content.call<ProgressView>(P.progressGet, user.id, { tz: query.tz });
  }

  /** Capítulos leídos y horas de lectura del material. */
  @Get('materials/:id/reading')
  materialReading(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<MaterialReadingView>(P.materialReading, user.id, { id });
  }

  /** Historial de la síntesis o de la transcripción formateada (D10, iteración 3). */
  @Get('nodes/:id/artifacts/:kind/versions')
  chapterArtifactVersions(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', new ParseEnumPipe(CHAPTER_KINDS)) kind: ChapterEditableKind,
  ) {
    return this.content.call<ChapterArtifactVersionView[]>(P.chapterArtifactVersions, user.id, { id, kind });
  }

  /** Restaura una versión: su contenido pasa a ser una versión nueva y aprobada. */
  @Post('nodes/:id/artifacts/:kind/versions/:version/restore')
  @HttpCode(200)
  restoreChapterArtifact(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', new ParseEnumPipe(CHAPTER_KINDS)) kind: ChapterEditableKind,
    @Param('version', new ParseIntPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND })) version: number,
  ) {
    return this.content.call<{ id: string; version: number; action: string }>(P.chapterArtifactRestore, user.id, { id, kind, version });
  }

  /** Nota del capítulo (D10-a: varias por capítulo); el título es su primer `# `. */
  @Post('nodes/:id/notes')
  createChapterNote(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string }>(P.chapterNoteCreate, user.id, { id, dto });
  }

  @Put('nodes/:id/notes/:slug')
  updateChapterNote(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string; version: number }>(P.chapterNoteUpdate, user.id, { id, slug, dto });
  }

  @Delete('nodes/:id/notes/:slug')
  @HttpCode(204)
  async deleteChapterNote(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string) {
    await this.content.call(P.chapterNoteDelete, user.id, { id, slug });
  }

  // ── Laboratorios del capítulo (D14) ──

  @Post('nodes/:id/labs')
  createChapterLab(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string }>(P.chapterNoteCreate, user.id, { id, dto, kind: 'lab' });
  }

  @Put('nodes/:id/labs/:slug')
  updateChapterLab(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string, @Body() dto: NoteDto) {
    return this.content.call<{ slug: string; title: string; version: number }>(P.chapterNoteUpdate, user.id, { id, slug, dto, kind: 'lab' });
  }

  @Delete('nodes/:id/labs/:slug')
  @HttpCode(204)
  async deleteChapterLab(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Param('slug') slug: string) {
    await this.content.call(P.chapterNoteDelete, user.id, { id, slug, kind: 'lab' });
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
