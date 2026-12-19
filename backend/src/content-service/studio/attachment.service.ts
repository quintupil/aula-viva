import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull } from 'typeorm';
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
import { ownedMaterial, ownedNode } from './ownership.js';

/** Dónde cuelga un adjunto: un capítulo (nodo) o el material entero (D10, iteración 3). */
export type AttachmentScope = { node: string } | { material: string };

interface Place {
  materialId: string;
  /** null: adjunto del material. */
  nodeId: string | null;
}

/**
 * Archivos y enlaces adjuntos a un capítulo o a un material (D10). Los bytes los guarda y los
 * sirve el api-gateway con `@nestjs/storage`; aquí viven la referencia (`files`) y su uso
 * (`attachments`). Cuando un archivo deja de estar adjunto en algún lugar, se devuelve su
 * clave para que el gateway lo borre del disco.
 */
@Injectable()
export class AttachmentService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Adjuntos de un capítulo, en orden (para el detalle del capítulo). */
  listForNode(m: EntityManager, node: { id: string; materialId: string }): Promise<AttachmentView[]> {
    return listAt(m, { materialId: node.materialId, nodeId: node.id });
  }

  /** Adjuntos de un capítulo o del material, en orden. */
  async list(ownerId: string, scope: AttachmentScope): Promise<AttachmentView[]> {
    const m = this.dataSource.manager;
    return listAt(m, await resolvePlace(m, ownerId, scope));
  }

  /** Registra un archivo que el gateway ya guardó en el disco y lo adjunta. */
  createFile(ownerId: string, scope: AttachmentScope, payload: RegisterFilePayload): Promise<AttachmentView> {
    return this.dataSource.transaction(async (m) => {
      const place = await resolvePlace(m, ownerId, scope);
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
          ...place,
          kind: 'file',
          fileId: file.id,
          url: null,
          title: payload.title?.trim() || titleFromFilename(filename),
          description: null,
          position: await nextPosition(m, place),
        }),
      );
      return attachmentView(attachment, file, false);
    });
  }

  createLink(ownerId: string, scope: AttachmentScope, dto: CreateLinkDto): Promise<AttachmentView> {
    return this.dataSource.transaction(async (m) => {
      const place = await resolvePlace(m, ownerId, scope);
      const attachment = await m.save(
        m.create(Attachment, {
          ownerId,
          ...place,
          kind: 'link',
          fileId: null,
          url: dto.url,
          title: dto.title?.trim() || titleFromUrl(dto.url),
          description: null,
          position: await nextPosition(m, place),
        }),
      );
      return attachmentView(attachment, undefined, false);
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
      return attachmentView(saved, file ?? undefined, (await embeddedIds(m, saved.materialId, [saved])).has(saved.id));
    });
  }

  /**
   * Ordena los adjuntos de un lugar: `ids` es la lista completa, en el orden nuevo. 409 si no
   * coincide con los adjuntos actuales (otra pestaña agregó o quitó uno).
   */
  reorder(ownerId: string, scope: AttachmentScope, ids: string[]): Promise<AttachmentView[]> {
    return this.dataSource.transaction(async (m) => {
      const place = await resolvePlace(m, ownerId, scope);
      const rows = await m.find(Attachment, { where: placeWhere(place), lock: { mode: 'pessimistic_write' } });
      const known = new Set(rows.map((a) => a.id));
      if (ids.length !== rows.length || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
        throw rpcError(409, 'Los adjuntos cambiaron mientras los ordenabas. Recarga la página y vuelve a intentarlo.');
      }
      for (const [position, id] of ids.entries()) await m.update(Attachment, { id }, { position });
      return listAt(m, place);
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
           AND NOT EXISTS (SELECT 1 FROM "content"."sources" s WHERE s."file_id" = f."id")
           AND NOT EXISTS (SELECT 1 FROM "content"."source_page_images" i WHERE i."file_id" = f."id")
         FOR UPDATE OF f`,
        [ownerId],
      );
      if (orphans.length) await m.delete(StoredFile, { id: In(orphans.map((o) => o.id)) });
      return { storageKeys: orphans.map((o) => o.storage_key) };
    });
  }
}

async function resolvePlace(m: EntityManager, ownerId: string, scope: AttachmentScope): Promise<Place> {
  if ('node' in scope) {
    const { node } = await ownedNode(m, ownerId, scope.node);
    return { materialId: node.materialId, nodeId: node.id };
  }
  const material = await ownedMaterial(m, ownerId, scope.material);
  return { materialId: material.id, nodeId: null };
}

const placeWhere = (place: Place) => ({ materialId: place.materialId, nodeId: place.nodeId ?? IsNull() });

async function listAt(m: EntityManager, place: Place): Promise<AttachmentView[]> {
  const rows = await m.find(Attachment, { where: placeWhere(place), order: { position: 'ASC', createdAt: 'ASC' } });
  const fileIds = rows.map((a) => a.fileId).filter((id): id is string => id !== null);
  const files = fileIds.length ? await m.find(StoredFile, { where: { id: In(fileIds) } }) : [];
  const fileById = new Map(files.map((f) => [f.id, f]));
  const embedded = await embeddedIds(m, place.materialId, rows);
  return rows.map((a) => attachmentView(a, a.fileId ? fileById.get(a.fileId) : undefined, embedded.has(a.id)));
}

/**
 * Adjuntos que algún texto del material muestra (`/api/attachments/<id>/download`, D14). Cuentan
 * todas las versiones: restaurar una anterior también necesita su imagen.
 */
async function embeddedIds(m: EntityManager, materialId: string, rows: Attachment[]): Promise<Set<string>> {
  const ids = rows.filter((a) => a.kind === 'file').map((a) => a.id);
  if (ids.length === 0) return new Set();
  const used: { id: string }[] = await m.query(
    `SELECT DISTINCT x[1] AS id
     FROM "content"."artifacts" a, regexp_matches(a."content_md", '/api/attachments/([0-9a-f-]{36})/', 'g') AS x
     WHERE a."material_id" = $1 AND x[1] = ANY($2)`,
    [materialId, ids],
  );
  return new Set(used.map((r) => r.id));
}

async function ownedAttachment(m: EntityManager, ownerId: string, id: string): Promise<Attachment> {
  const attachment = await m.findOne(Attachment, { where: { id, ownerId } });
  if (!attachment) throw rpcError(404, 'No se encontró el adjunto.');
  return attachment;
}

async function nextPosition(m: EntityManager, place: Place): Promise<number> {
  const [{ max }]: { max: number | null }[] = await m.query(
    `SELECT max("position") AS max FROM "content"."attachments"
     WHERE "material_id" = $1 AND "node_id" IS NOT DISTINCT FROM $2`,
    [place.materialId, place.nodeId],
  );
  return max === null ? 0 : Number(max) + 1;
}

function attachmentView(a: Attachment, file: StoredFile | undefined, embedded: boolean): AttachmentView {
  return {
    id: a.id,
    kind: a.kind,
    title: a.title,
    description: a.description,
    url: a.url,
    file: file ? { filename: file.filename, contentType: file.contentType, sizeBytes: Number(file.sizeBytes) } : null,
    inline: file ? isInlineType(file.contentType) : false,
    embedded,
    position: a.position,
    createdAt: a.createdAt.toISOString(),
  };
}
