import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import type { NoteDto } from '../../contracts/studio.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact } from '../entities.js';
import { ownedMaterial } from './ownership.js';
import { freeSlugAmong } from './template-rules.js';
import { noteTitle, RESERVED_NOTE_SLUGS, slugify } from './text-rules.js';

/**
 * Notas de un material escritas desde la web: artefactos `note` del material, sin nodo, que
 * se identifican por su slug (como las de `notas/*.md` que trae la migración). El título es
 * el primer `# `. Editar crea una versión nueva; borrar deja la nota fuera de la vigente.
 */
@Injectable()
export class NoteService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  create(ownerId: string, materialId: string, dto: NoteDto) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const title = titleOf(dto.contentMd);
      const notes = await m.find(Artifact, { where: { materialId: material.id, kind: 'note', nodeId: IsNull() }, select: { slug: true } });
      const taken = new Set([...RESERVED_NOTE_SLUGS, ...notes.map((n) => n.slug ?? '')]);
      const slug = freeSlugAmong(slugify(title), taken);
      await m.save(
        m.create(Artifact, {
          materialId: material.id,
          kind: 'note',
          slug,
          title,
          contentMd: dto.contentMd,
          checksum: sha256(dto.contentMd),
          version: 1,
          isCurrent: true,
          reviewStatus: 'approved',
          generatedBy: 'user',
        }),
      );
      return { slug, title };
    });
  }

  update(ownerId: string, materialId: string, slug: string, dto: NoteDto) {
    return this.dataSource.transaction(async (m) => {
      const current = await currentNote(m, ownerId, materialId, slug);
      const title = titleOf(dto.contentMd);
      const checksum = sha256(dto.contentMd);
      if (current.checksum === checksum && current.title === title) return { slug, title, version: current.version };
      await m.update(Artifact, { id: current.id }, { isCurrent: false });
      const saved = await m.save(
        m.create(Artifact, {
          materialId: current.materialId,
          kind: 'note',
          slug,
          title,
          contentMd: dto.contentMd,
          checksum,
          version: current.version + 1,
          isCurrent: true,
          reviewStatus: 'approved',
          generatedBy: 'user',
          originPath: current.originPath,
        }),
      );
      return { slug, title, version: saved.version };
    });
  }

  /** Quita la nota: la versión vigente queda descartada y fuera del catálogo (el historial se conserva). */
  remove(ownerId: string, materialId: string, slug: string) {
    return this.dataSource.transaction(async (m) => {
      const current = await currentNote(m, ownerId, materialId, slug);
      await m.update(Artifact, { id: current.id }, { isCurrent: false, reviewStatus: 'discarded' });
      return { ok: true };
    });
  }
}

const titleOf = (markdown: string) => {
  const title = noteTitle(markdown);
  if (!title) throw rpcError(400, 'El recurso necesita un título: una línea que empiece con «# ».');
  return title;
};

async function currentNote(m: EntityManager, ownerId: string, materialId: string, slug: string): Promise<Artifact> {
  const material = await ownedMaterial(m, ownerId, materialId);
  const note = await m.findOne(Artifact, { where: { materialId: material.id, kind: 'note', nodeId: IsNull(), slug, isCurrent: true } });
  if (!note) throw rpcError(404, 'No se encontró el recurso.');
  return note;
}
