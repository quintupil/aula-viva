import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import type { PersonalKind } from '../../contracts/content.contracts.js';
import type { NoteDto } from '../../contracts/studio.contracts.js';
import { rpcError, sha256 } from '../catalog/catalog-rules.js';
import { Artifact } from '../entities.js';
import { ownedMaterial, ownedNode } from './ownership.js';
import { freeSlugAmong } from './template-rules.js';
import { noteTitle, RESERVED_NOTE_SLUGS, slugify } from './text-rules.js';

/**
 * Dónde vive una nota: en el material (sin nodo, las de `notas/*.md`, que la interfaz llama
 * «Recursos») o en un capítulo (D10-a: varias por capítulo, cada una con su título).
 */
export type NoteScope = { material: string } | { node: string };

interface ResolvedScope {
  materialId: string;
  nodeId: string | null;
  kind: PersonalKind;
}

/** Cómo se nombra cada tipo en los mensajes de error. */
const NOUNS: Record<PersonalKind, { one: string; the: string }> = {
  note: { one: 'La nota', the: 'la nota' },
  lab: { one: 'El laboratorio', the: 'el laboratorio' },
};

/**
 * Notas y laboratorios (D14) escritos desde la web: artefactos `note` o `lab` identificados por su slug dentro de su
 * alcance (el material o el capítulo). El título es el primer `# ` y el slug sale del título
 * al crearla; después no cambia, aunque cambie el título. Editar crea una versión nueva;
 * borrar deja la versión vigente descartada (el historial se conserva).
 */
@Injectable()
export class NoteService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  create(ownerId: string, scope: NoteScope, dto: NoteDto, kind: PersonalKind = 'note') {
    return this.dataSource.transaction(async (m) => {
      const where = await resolveScope(m, ownerId, scope, kind);
      const title = titleOf(dto.contentMd, where);
      // Todas las versiones, también las descartadas: un slug no se reutiliza.
      const notes = await m.find(Artifact, {
        where: { materialId: where.materialId, kind: where.kind, nodeId: where.nodeId ?? IsNull() },
        select: { slug: true },
      });
      const taken = new Set([...RESERVED_NOTE_SLUGS, ...notes.map((n) => n.slug ?? '')]);
      const slug = freeSlugAmong(slugify(title), taken);
      await m.save(
        m.create(Artifact, {
          materialId: where.materialId,
          nodeId: where.nodeId,
          kind,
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

  update(ownerId: string, scope: NoteScope, slug: string, dto: NoteDto, kind: PersonalKind = 'note') {
    return this.dataSource.transaction(async (m) => {
      const where = await resolveScope(m, ownerId, scope, kind);
      const current = await currentNote(m, where, slug);
      const title = titleOf(dto.contentMd, where);
      const checksum = sha256(dto.contentMd);
      if (current.checksum === checksum && current.title === title) return { slug, title, version: current.version };
      await m.update(Artifact, { id: current.id }, { isCurrent: false });
      const saved = await m.save(
        m.create(Artifact, {
          materialId: current.materialId,
          nodeId: current.nodeId,
          kind,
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

  /** Quita la nota: la versión vigente queda descartada y fuera de la vista (el historial se conserva). */
  remove(ownerId: string, scope: NoteScope, slug: string, kind: PersonalKind = 'note') {
    return this.dataSource.transaction(async (m) => {
      const where = await resolveScope(m, ownerId, scope, kind);
      const current = await currentNote(m, where, slug);
      await m.update(Artifact, { id: current.id }, { isCurrent: false, reviewStatus: 'discarded' });
      return { ok: true };
    });
  }
}

async function resolveScope(m: EntityManager, ownerId: string, scope: NoteScope, kind: PersonalKind): Promise<ResolvedScope> {
  if ('node' in scope) {
    const { node } = await ownedNode(m, ownerId, scope.node);
    return { materialId: node.materialId, nodeId: node.id, kind };
  }
  const material = await ownedMaterial(m, ownerId, scope.material);
  return { materialId: material.id, nodeId: null, kind };
}

const titleOf = (markdown: string, where: ResolvedScope) => {
  const title = noteTitle(markdown);
  if (!title) throw rpcError(400, `${NOUNS[where.kind].one} necesita un título: una línea que empiece con «# ».`);
  return title;
};

async function currentNote(m: EntityManager, where: ResolvedScope, slug: string): Promise<Artifact> {
  const note = await m.findOne(Artifact, {
    where: { materialId: where.materialId, kind: where.kind, nodeId: where.nodeId ?? IsNull(), slug, isCurrent: true },
  });
  if (!note) throw rpcError(404, `No se encontró ${NOUNS[where.kind].the}.`);
  return note;
}
