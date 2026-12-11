import { CurrentUser } from '@nestjs/authentication';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { serveFile, StorageDisk, type StoredUpload, uploadToDisk } from '@nestjs/storage';
import type { Request, Response } from 'express';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import {
  type BookConfirmResult,
  type BookQueueResult,
  type BookView,
  ConfirmBookDto,
  GuidingQuestionsDto,
  type ParsedToc,
  ParseTocDto,
  RebuildBookDto,
} from '../../contracts/book.contracts.js';
import { ContentPatterns } from '../../contracts/content.contracts.js';
import type { ResolvedFile } from '../../contracts/studio.contracts.js';
import { fileIdOf, filesMaxBytes, newStorageKey } from './attachment-storage.js';
import { ContentClient } from './content-client.service.js';
import { FileJanitor } from './file-janitor.service.js';

const P = ContentPatterns;
const MAX_BYTES = filesMaxBytes(process.env.FILES_MAX_BYTES);

const UPLOAD = FileInterceptor('file', {
  storage: uploadToDisk({ key: () => newStorageKey() }),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 2 },
});

/**
 * Libros en PDF (fase 4, doc/as-to-be/13-libros-pdf.md). El gateway guarda y sirve el PDF
 * (D10-c); content-service lleva el recurso, la extracción (worker) y la estructura.
 */
@Controller('materials/:id/book')
export class BookController {
  constructor(
    private readonly content: ContentClient,
    private readonly disk: StorageDisk,
    private readonly janitor: FileJanitor,
  ) {}

  /** Estado del libro: PDF, extracción, propuesta desde el índice y estructura actual. */
  @Get()
  view(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<BookView>(P.bookGet, user.id, { materialId: id });
  }

  /**
   * Sube el PDF del libro (campo `file`). Solo PDF: el tipo se detecta por sus primeros bytes.
   * Si ya tenía uno, lo reemplaza y el anterior se borra del disco.
   */
  @Post('pdf')
  @UseInterceptors(UPLOAD)
  async upload(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: StoredUpload | undefined) {
    if (!file) throw new BadRequestException('Falta el archivo (campo «file»).');
    if (file.contentType !== 'application/pdf') {
      await this.janitor.delete(file.key);
      throw new UnsupportedMediaTypeException('El archivo no es un PDF.');
    }
    try {
      const result = await this.content.call<{ sourceId: string; jobId: string; replacedStorageKeys: string[] }>(P.bookAttachPdf, user.id, {
        materialId: id,
        file: { fileId: fileIdOf(file.key), storageKey: file.key, filename: file.originalname, contentType: file.contentType, sizeBytes: file.size },
      });
      for (const key of result.replacedStorageKeys) await this.janitor.delete(key);
      return { sourceId: result.sourceId, jobId: result.jobId };
    } catch (error) {
      await this.janitor.delete(file.key);
      throw error;
    }
  }

  /** El PDF, para el visor (`?inline=1`) o para descargarlo. Admite `Range`. */
  @Get('pdf')
  async download(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('inline') inline: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.content.call<ResolvedFile>(P.bookResolvePdf, user.id, { materialId: id });
    return serveFile(this.disk, file.storageKey, { req, res, filename: file.filename, disposition: inline === '1' ? 'inline' : 'attachment' });
  }

  /** Una imagen de una página del PDF (las que la traducción pone junto a su figura). */
  @Get('images/:imageId')
  async image(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.content.call<ResolvedFile>(P.bookResolveImage, user.id, { materialId: id, imageId });
    return serveFile(this.disk, file.storageKey, { req, res, filename: file.filename, disposition: 'inline' });
  }

  /** Vuelve a leer el PDF con el worker (texto e imágenes); la estructura no cambia. */
  @Post('reextract')
  @HttpCode(202)
  reextract(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<{ jobId: string }>(P.bookReextract, user.id, { materialId: id });
  }

  /** Rearma el texto de los capítulos indicados (o de todos) y los vuelve a poner en cola. */
  @Post('rebuild')
  @HttpCode(200)
  rebuild(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RebuildBookDto) {
    return this.content.call<BookConfirmResult>(P.bookRebuild, user.id, { materialId: id, dto });
  }

  /** Iteración 2: vuelve a armar la guía de estudio desde la estructura y la pone en cola. */
  @Post('study-guide')
  @HttpCode(202)
  studyGuide(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<BookQueueResult>(P.bookStudyGuide, user.id, { materialId: id });
  }

  /** Iteración 2: preguntas guía de capítulos ya procesados (por número; vacío = los que no tienen). */
  @Post('guiding-questions')
  @HttpCode(202)
  guidingQuestions(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidingQuestionsDto) {
    return this.content.call<BookQueueResult>(P.bookGuidingQuestions, user.id, { materialId: id, dto });
  }

  /** Iteración 2 (D12-d, opción 2): pide a Claude Code que proponga el índice de un PDF sin bookmarks. */
  @Post('outline-request')
  @HttpCode(202)
  requestOutline(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<{ jobId: string }>(P.bookOutlineRequest, user.id, { materialId: id });
  }

  /** Índice pegado (D12-d) → estructura propuesta; no guarda nada. */
  @Post('toc')
  @HttpCode(200)
  parseToc(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ParseTocDto) {
    return this.content.call<ParsedToc>(P.bookParseToc, user.id, { materialId: id, dto });
  }

  /** Confirma la estructura (D12-c): nodos con páginas, texto de cada capítulo y cola. */
  @Post('confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmBookDto) {
    return this.content.call<BookConfirmResult>(P.bookConfirm, user.id, { materialId: id, dto });
  }
}
