import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, IsNull, Not } from 'typeorm';
import type { RoadmapItemDto } from '../../contracts/catalog.contracts.js';
import { Category, Notebook, type RoadmapMetadata } from '../entities.js';
import {
  priorityFromText,
  rpcError,
  type RoadmapRow,
  sameTitle,
  sameUrl,
  statusFromText,
  validateRoadmapRow,
} from './catalog-rules.js';

/**
 * El roadmap son cuadernos con `roadmap_position`:
 *
 * - Fila con Avance (`courseId`): se enlaza al cuaderno de ese curso, que guarda la fila en
 *   `metadata.roadmap`. Quitarla del roadmap no borra el curso.
 * - Fila sin Avance: un cuaderno `planned` sin código, que solo existe por el roadmap.
 *   Quitarla del roadmap lo borra.
 */
@Injectable()
export class RoadmapService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  create(ownerId: string, item: RoadmapItemDto): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const row = validateRoadmapRow(item, await this.known(m, ownerId));
      const entries = await roadmapEntries(m, ownerId);
      assertNoDuplicate(entries, row, null);
      const position = entries.reduce((max, e) => Math.max(max, e.roadmapPosition ?? 0), 0) + 1;
      const saved = await writeRoadmapEntry(m, ownerId, row, position, null, entries);
      return { id: saved.id };
    });
  }

  update(ownerId: string, id: string, item: RoadmapItemDto): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const row = validateRoadmapRow(item, await this.known(m, ownerId));
      const entries = await roadmapEntries(m, ownerId);
      const current = entries.find((e) => e.id === id);
      if (!current) throw rpcError(404, 'Ese curso ya no está en el roadmap.');
      assertNoDuplicate(entries, row, current.id);
      const saved = await writeRoadmapEntry(m, ownerId, row, current.roadmapPosition ?? 0, current, entries);
      return { id: saved.id };
    });
  }

  remove(ownerId: string, id: string): Promise<void> {
    return this.dataSource.transaction(async (m) => {
      const current = await m.findOne(Notebook, { where: { id, ownerId, roadmapPosition: Not(IsNull()) } });
      if (!current) throw rpcError(404, 'Ese curso ya no está en el roadmap.');
      await releaseRoadmapEntry(m, current);
    });
  }

  private async known(m: EntityManager, ownerId: string) {
    const categories = await m.find(Category, { where: { ownerId }, select: { slug: true } });
    const courses = await m.find(Notebook, { where: { ownerId, code: Not(IsNull()) }, select: { code: true } });
    return { categories: categories.map((c) => c.slug), courseIds: courses.map((c) => c.code ?? '') };
  }
}

export const roadmapEntries = (m: EntityManager, ownerId: string) =>
  m.find(Notebook, { where: { ownerId, roadmapPosition: Not(IsNull()) }, order: { roadmapPosition: 'ASC' } });

const assertNoDuplicate = (entries: Notebook[], row: RoadmapRow, exceptId: string | null) => {
  const duplicate = entries.some((e) => {
    const other = e.metadata.roadmap;
    return e.id !== exceptId && !!other && (sameTitle(other.title, row.title) || sameUrl(other.url, row.url));
  });
  if (duplicate) throw rpcError(409, 'Ya hay un curso con ese nombre o esa URL en el roadmap.');
};

/** Saca un cuaderno del roadmap: borra el cuaderno `planned` sin código, o desenlaza el curso. */
export async function releaseRoadmapEntry(m: EntityManager, entry: Notebook): Promise<void> {
  if (entry.code === null) {
    await m.delete(Notebook, { id: entry.id });
    return;
  }
  const { roadmap: _removed, ...metadata } = entry.metadata;
  entry.roadmapPosition = null;
  entry.metadata = metadata;
  await m.save(entry);
}

/**
 * Escribe una fila del roadmap en el cuaderno que le corresponde y devuelve ese cuaderno.
 * `current` es el cuaderno que tenía la fila (null si es nueva): si la fila pasa a otro
 * cuaderno (cambió el Avance), el anterior se libera.
 */
export async function writeRoadmapEntry(
  m: EntityManager,
  ownerId: string,
  row: RoadmapRow,
  position: number,
  current: Notebook | null,
  entries: Notebook[],
): Promise<Notebook> {
  const { courseId, ...texts } = row;
  const roadmap: RoadmapMetadata = texts;

  let target: Notebook;
  if (courseId) {
    const course = await m.findOne(Notebook, { where: { ownerId, code: courseId } });
    if (!course) throw rpcError(400, `El curso «${courseId}» no existe en la app.`);
    const taken = entries.find((e) => e.id === course.id);
    if (taken && taken.id !== current?.id) {
      throw rpcError(409, `El curso «${courseId}» ya está en el roadmap.`);
    }
    target = course;
  } else if (current && current.code === null) {
    target = current;
  } else {
    target = m.create(Notebook, { ownerId, code: null, type: 'udemy', metadata: {} });
  }

  if (current && current.id !== target.id) await releaseRoadmapEntry(m, current);

  target.roadmapPosition = position;
  target.metadata = { ...target.metadata, roadmap };
  if (target.code === null) {
    // Cuaderno que solo existe por el roadmap: sus columnas salen de la fila.
    const category = row.category ? await m.findOne(Category, { where: { ownerId, slug: row.category } }) : null;
    target.title = row.title.slice(0, 200);
    target.shortTitle = row.shortTitle || null;
    target.status = statusFromText(row.status, 'planned');
    target.priority = priorityFromText(row.priority);
    target.categoryId = category?.id ?? null;
  }
  return m.save(target);
}
