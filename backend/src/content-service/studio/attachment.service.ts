import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import type {
  AttachmentView,
  CreateLinkDto,
  RegisterFilePayload,
  ResolvedFile,
  UpdateAttachmentDto,
} from '../../contracts/studio.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Attachment, StoredFile } from '../entities.js';
import { isInlineType, sanitizeFilename, titleFromFilename, titleFromUrl } from './attachment-rules.js';
import { ownedNode } from './ownership.js';

/**
 * Archivos y enlaces adjuntos a un capítulo (D10, iteración 2). Los bytes los guarda y los
 * sirve el api-gateway con `@nestjs/storage`; aquí viven la referencia (`files`) y su uso
 * (`attachments`). Cuando un archivo deja de estar adjunto en algún lugar, se devuelve su
 * clave para que el gateway lo borre del disco.
 */
@Injectable()
export class AttachmentService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Adjuntos de un capítulo, en orden. */
  async listForNode(m: EntityManager, nodeId: string): Promise<AttachmentView[]> {
    const rows = await m.find(Attachment, { where: { nodeId }, order: { position: 'ASC', createdAt: 'ASC' } });
    const fileIds = rows.map((a) => a.fileId).filter((id): id is string => id !== null);
    const files = fileIds.length ? await m.find(StoredFile, { where: { id: In(fileIds) } }) : [];
    const fileById = new Map(files.map((f) => [f.id, f]));
    return rows.map((a) => attachmentView(a, a.fileId ? fileById.get(a.fileId) : undefined));
  }

  /** Registra un archivo que el gateway ya guardó en el disco y lo adjunta al capítulo. */
  createFile(ownerId: string, nodeId: string, payload: RegisterFilePayload): Promise<AttachmentView> {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, nodeId);
      const filename = sanitizeFilename(payload.filename);
      const file = await m.save(
        m.create(StoredFile, {
          id: payload.fileId,
          ownerId,
          storageKey: payload.storageKey,
          filename,
          contentType: payload.contentType,
          sizeBytes: String(payload.sizeBytes),
          sha256: null,
        }),
      );
      const attachment = await m.save(
        m.create(Attachment, {
          ownerId,
          materialId: node.materialId,
          nodeId: node.id,
          kind: 'file',
          fileId: file.id,
          url: null,
          title: payload.title?.trim() || titleFromFilename(filename),
          description: null,
          position: await nextPosition(m, node.id),
        }),
      );
      return attachmentView(attachment, file);
    });
  }

  createLink(ownerId: string, nodeId: string, dto: CreateLinkDto): Promise<AttachmentView> {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, nodeId);
      const attachment = await m.save(
        m.create(Attachment, {
          ownerId,
          materialId: node.materialId,
          nodeId: node.id,
          kind: 'link',
          fileId: null,
          url: dto.url,
          title: dto.title?.trim() || titleFromUrl(dto.url),
          description: null,
          position: await nextPosition(m, node.id),
        }),
      );
      return attachmentView(attachment, undefined);
    });
  }

  update(ownerId: string, id: string, dto: UpdateAttachmentDto): Promise<AttachmentView> {
    return this.dataSource.transaction(async (m) => {
      const attachment = await ownedAttachment(m, ownerId, id);
      if (dto.title !== undefined) attachment.title = dto.title;
      if (dto.description !== undefined) attachment.description = dto.description;
      if (dto.position !== undefined) attachment.position = dto.position;
      const saved = await m.save(attachment);
      const file = saved.fileId ? await m.findOne(StoredFile, { where: { id: saved.fileId } }) : null;
      return attachmentView(saved, file ?? undefined);
    });
  }

  /**
   * Quita el adjunto. Si era el último uso de su archivo, borra también la referencia y
   * devuelve la clave para que el gateway borre el archivo del disco.
   */
  remove(ownerId: string, id: string): Promise<{ storageKey: string | null }> {
    return this.dataSource.transaction(async (m) => {
      const attachment = await ownedAttachment(m, ownerId, id);
      await m.delete(Attachment, { id: attachment.id });
      if (!attachment.fileId) return { storageKey: null };
      const stillUsed = await m.exists(Attachment, { where: { fileId: attachment.fileId } });
      if (stillUsed) return { storageKey: null };
      const file = await m.findOne(StoredFile, { where: { id: attachment.fileId } });
      if (!file) return { storageKey: null };
      await m.delete(StoredFile, { id: file.id });
      return { storageKey: file.storageKey };
    });
  }

  /** Para descargar: la clave en el disco, el nombre y si se puede abrir en el navegador. 404 si no es del usuario. */
  async resolve(ownerId: string, id: string): Promise<ResolvedFile> {
    const m = this.dataSource.manager;
    const attachment = await ownedAttachment(m, ownerId, id);
    const file = attachment.fileId ? await m.findOne(StoredFile, { where: { id: attachment.fileId } }) : null;
    if (!file) throw rpcError(404, 'Ese adjunto no es un archivo.');
    return { storageKey: file.storageKey, filename: file.filename, inline: isInlineType(file.contentType) };
  }

  /**
   * Archivos del usuario que ya no están adjuntos en ningún lugar: quedan así cuando se borra
   * un capítulo, un material o un cuaderno (sus adjuntos se borran en cascada). Borra las
   * referencias y devuelve las claves para que el gateway borre los archivos del disco.
   */
  purgeOrphans(ownerId: string): Promise<{ storageKeys: string[] }> {
    return this.dataSource.transaction(async (m) => {
      const orphans: { id: string; storage_key: string }[] = await m.query(
        `SELECT f."id", f."storage_key" FROM "content"."files" f
         WHERE f."owner_id" = $1
           AND NOT EXISTS (SELECT 1 FROM "content"."attachments" a WHERE a."file_id" = f."id")
         FOR UPDATE OF f`,
        [ownerId],
      );
      if (orphans.length) await m.delete(StoredFile, { id: In(orphans.map((o) => o.id)) });
      return { storageKeys: orphans.map((o) => o.storage_key) };
    });
  }
}

async function ownedAttachment(m: EntityManager, ownerId: string, id: string): Promise<Attachment> {
  const attachment = await m.findOne(Attachment, { where: { id, ownerId } });
  if (!attachment) throw rpcError(404, 'No se encontró el adjunto.');
  return attachment;
}

async function nextPosition(m: EntityManager, nodeId: string): Promise<number> {
  const [{ max }]: { max: number | null }[] = await m.query(
    `SELECT max("position") AS max FROM "content"."attachments" WHERE "node_id" = $1`,
    [nodeId],
  );
  return max === null ? 0 : Number(max) + 1;
}

function attachmentView(a: Attachment, file: StoredFile | undefined): AttachmentView {
  return {
    id: a.id,
    kind: a.kind,
    title: a.title,
    description: a.description,
    url: a.url,
    file: file ? { filename: file.filename, contentType: file.contentType, sizeBytes: Number(file.sizeBytes) } : null,
    inline: file ? isInlineType(file.contentType) : false,
    position: a.position,
    createdAt: a.createdAt.toISOString(),
  };
}
