import { CurrentUser } from '@nestjs/authentication';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { serveFile, StorageDisk, type StoredUpload, uploadToDisk } from '@nestjs/storage';
import type { Request, Response } from 'express';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ContentPatterns } from '../../contracts/content.contracts.js';
import {
  type AttachmentView,
  CreateLinkDto,
  ReorderAttachmentsDto,
  type ResolvedFile,
  UpdateAttachmentDto,
  UploadAttachmentDto,
} from '../../contracts/studio.contracts.js';
import { fileIdOf, filesMaxBytes, newStorageKey } from './attachment-storage.js';
import { ContentClient } from './content-client.service.js';
import { FileJanitor } from './file-janitor.service.js';

const P = ContentPatterns;

/** Límite por archivo (D10-d: cualquier tipo, hasta 500 MB). Más grande: 413, sin guardar nada. */
const MAX_BYTES = filesMaxBytes(process.env.FILES_MAX_BYTES);

/** Subida en streaming al disco por omisión de `@nestjs/storage`; la clave la arma el gateway. */
const UPLOAD = FileInterceptor('file', {
  storage: uploadToDisk({ key: () => newStorageKey() }),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 5 },
});

/** Dónde se adjunta: un capítulo o el material (mismo tipo que en content-service). */
type AttachmentScope = { node: string } | { material: string };

/**
 * Archivos y enlaces adjuntos a un capítulo (D10, iteración 2). El gateway guarda y sirve los
 * bytes con `@nestjs/storage` (D10-c); content-service guarda los metadatos y decide quién es
 * el dueño. Todas las rutas exigen sesión (guard global).
 */
@Controller()
export class AttachmentsController {
  constructor(
    private readonly content: ContentClient,
    private readonly disk: StorageDisk,
    private readonly janitor: FileJanitor,
  ) {}

  /** El tamaño máximo por archivo, para que la interfaz avise antes de subir (`FILES_MAX_BYTES`). */
  @Get('attachments/limits')
  limits(): { maxBytes: number } {
    return { maxBytes: MAX_BYTES };
  }

  /** Archivos y enlaces de un capítulo o del material (D10, iteración 3: también del material). */
  @Get('nodes/:id/attachments')
  listForNode(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<AttachmentView[]>(P.attachmentList, user.id, { scope: { node: id } });
  }

  @Get('materials/:id/attachments')
  listForMaterial(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<AttachmentView[]>(P.attachmentList, user.id, { scope: { material: id } });
  }

  /**
   * Sube un archivo (campo `file` del multipart; `title` opcional). Se escribe en el disco en
   * streaming mientras llega; el tipo se detecta por sus primeros bytes. Si content-service lo
   * rechaza (el capítulo no existe o no es del usuario), el archivo se borra.
   */
  @Post('nodes/:id/attachments')
  @UseInterceptors(UPLOAD)
  uploadToNode(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: StoredUpload | undefined,
    @Body() dto: UploadAttachmentDto,
  ): Promise<AttachmentView> {
    return this.register(user.id, { node: id }, file, dto);
  }

  @Post('materials/:id/attachments')
  @UseInterceptors(UPLOAD)
  uploadToMaterial(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: StoredUpload | undefined,
    @Body() dto: UploadAttachmentDto,
  ): Promise<AttachmentView> {
    return this.register(user.id, { material: id }, file, dto);
  }

  @Post('nodes/:id/links')
  linkToNode(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateLinkDto) {
    return this.content.call<AttachmentView>(P.attachmentLinkCreate, user.id, { scope: { node: id }, dto });
  }

  @Post('materials/:id/links')
  linkToMaterial(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateLinkDto) {
    return this.content.call<AttachmentView>(P.attachmentLinkCreate, user.id, { scope: { material: id }, dto });
  }

  /** Orden nuevo: la lista completa de ids (409 si no coincide con los adjuntos actuales). */
  @Put('nodes/:id/attachments/order')
  reorderNode(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReorderAttachmentsDto) {
    return this.content.call<AttachmentView[]>(P.attachmentReorder, user.id, { scope: { node: id }, dto });
  }

  @Put('materials/:id/attachments/order')
  reorderMaterial(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReorderAttachmentsDto) {
    return this.content.call<AttachmentView[]>(P.attachmentReorder, user.id, { scope: { material: id }, dto });
  }

  @Patch('attachments/:id')
  update(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAttachmentDto) {
    return this.content.call<AttachmentView>(P.attachmentUpdate, user.id, { id, dto });
  }

  @Delete('attachments/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    const { storageKey } = await this.content.call<{ storageKey: string | null }>(P.attachmentDelete, user.id, { id });
    await this.janitor.delete(storageKey);
  }

  /** Registra en content-service el archivo ya guardado; si lo rechaza, lo borra del disco. */
  private async register(
    ownerId: string,
    scope: AttachmentScope,
    file: StoredUpload | undefined,
    dto: UploadAttachmentDto,
  ): Promise<AttachmentView> {
    if (!file) throw new BadRequestException('Falta el archivo (campo «file»).');
    try {
      return await this.content.call<AttachmentView>(P.attachmentFileCreate, ownerId, {
        scope,
        file: {
          fileId: fileIdOf(file.key),
          storageKey: file.key,
          filename: file.originalname,
          contentType: file.contentType,
          sizeBytes: file.size,
          title: dto.title,
        },
      });
    } catch (error) {
      await this.janitor.delete(file.key);
      throw error;
    }
  }

  /**
   * Descarga el archivo. Siempre como adjunto, salvo `?inline=1` en un PDF o una imagen
   * (`serveFile` manda igual como adjunto lo que podría ejecutar código, como HTML o SVG).
   * Admite `Range` (206) y `If-None-Match` (304).
   */
  @Get('attachments/:id/download')
  async download(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('inline') inline: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.content.call<ResolvedFile>(P.attachmentResolve, user.id, { id });
    return serveFile(this.disk, file.storageKey, {
      req,
      res,
      filename: file.filename,
      disposition: inline === '1' && file.inline ? 'inline' : 'attachment',
    });
  }
}
