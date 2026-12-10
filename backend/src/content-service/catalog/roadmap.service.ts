import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, IsNull, Not } from 'typeorm';
import type { RoadmapItemDto } from '../../contracts/catalog.contracts.js';
import { Category, Material, Notebook, type RoadmapMetadata } from '../entities.js';
import { createNotebookRow } from '../studio/notebook.service.js';
import { ownedNotebook } from '../studio/ownership.js';
import { templateByKey } from '../studio/template.service.js';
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
 * El roadmap son materiales con `roadmap_position` (D9, doc/as-to-be/10-roadmap.md):
 *
 * - Fila con Avance (`courseId`): se enlaza al material con ese código, que guarda la fila en
 *   `metadata.roadmap`. Quitarla del roadmap no borra el material.
 * - Fila sin Avance: un material `planned` sin código, de cualquier plantilla, en un cuaderno
 *   real (elegido o creado). Quitarla del roadmap lo borra; el cuaderno queda. «Empezar» le da
 *   su código (NotebookService.startMaterial).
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
      const saved = await writeRoadmapEntry(m, ownerId, row, position, null, entries, placementOf(item));
      return { id: saved.id };
    });
  }

  update(ownerId: string, id: string, item: RoadmapItemDto): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const row = validateRoadmapRow(item, await this.known(m, ownerId));
      const entries = await roadmapEntries(m, ownerId);
      const current = entries.find((e) => e.id === id);
      if (!current) throw rpcError(404, 'Esa fila ya no está en el roadmap.');
      assertNoDuplicate(entries, row, current.id);
      const saved = await writeRoadmapEntry(m, ownerId, row, current.roadmapPosition ?? 0, current, entries, placementOf(item));
      return { id: saved.id };
    });
  }

  remove(ownerId: string, id: string): Promise<void> {
    return this.dataSource.transaction(async (m) => {
      const current = await m.findOne(Material, { where: { id, ownerId, roadmapPosition: Not(IsNull()) } });
      if (!current) throw rpcError(404, 'Esa fila ya no está en el roadmap.');
      await releaseRoadmapEntry(m, current);
    });
  }

  private async known(m: EntityManager, ownerId: string) {
    const categories = await m.find(Category, { where: { ownerId }, select: { slug: true } });
    const courses = await m.find(Material, { where: { ownerId, code: Not(IsNull()) }, select: { code: true } });
    return { categories: categories.map((c) => c.slug), courseIds: courses.map((c) => c.code ?? '') };
  }
}

/** Plantilla y cuaderno de un material planificado, como los pide el formulario. */
export interface RoadmapPlacement {
  templateKey?: string;
  notebookId?: string;
  notebookTitle?: string;
}

const placementOf = (item: RoadmapItemDto): RoadmapPlacement => ({
  templateKey: item.templateKey?.trim() || undefined,
  notebookId: item.notebookId || undefined,
  notebookTitle: item.notebookTitle?.trim() || undefined,
});

export const roadmapEntries = (m: EntityManager, ownerId: string) =>
  m.find(Material, { where: { ownerId, roadmapPosition: Not(IsNull()) }, order: { roadmapPosition: 'ASC' } });

const assertNoDuplicate = (entries: Material[], row: RoadmapRow, exceptId: string | null) => {
  const duplicate = entries.some((e) => {
    const other = e.metadata.roadmap;
    return e.id !== exceptId && !!other && (sameTitle(other.title, row.title) || sameUrl(other.url, row.url));
  });
  if (duplicate) throw rpcError(409, 'Ya hay un material con ese nombre o esa URL en el roadmap.');
};

/** Saca un material del roadmap: borra el material planificado (sin código; el cuaderno queda) o desenlaza el que tiene código. */
export async function releaseRoadmapEntry(m: EntityManager, entry: Material): Promise<void> {
  if (entry.code === null) {
    await m.delete(Material, { id: entry.id });
    return;
  }
  const { roadmap: _removed, ...metadata } = entry.metadata;
  entry.roadmapPosition = null;
  entry.metadata = metadata;
  await m.save(entry);
}

/**
 * Escribe una fila del roadmap en el material que le corresponde y devuelve ese material.
 * `current` es el material que tenía la fila (null si es nueva): si la fila pasa a otro
 * material (cambió el Avance), el anterior se libera.
 *
 * `placement` elige la plantilla y el cuaderno de un material planificado. Sin él (la
 * importación de `_roadmap.md`), uno nuevo va al cuaderno con el mismo título o a uno nuevo,
 * y uno que ya existe no se mueve.
 */
export async function writeRoadmapEntry(
  m: EntityManager,
  ownerId: string,
  row: RoadmapRow,
  position: number,
  current: Material | null,
  entries: Material[],
  placement: RoadmapPlacement | null = null,
): Promise<Material> {
  const { courseId, ...texts } = row;
  const roadmap: RoadmapMetadata = texts;

  let target: Material;
  if (courseId) {
    const course = await m.findOne(Material, { where: { ownerId, code: courseId } });
    if (!course) throw rpcError(400, `El material «${courseId}» no existe en la app.`);
    const taken = entries.find((e) => e.id === course.id);
    if (taken && taken.id !== current?.id) {
      throw rpcError(409, `El material «${courseId}» ya está en el roadmap.`);
    }
    target = course;
  } else if (current && current.code === null) {
    target = current;
  } else {
    target = m.create(Material, {
      ownerId,
      code: null,
      templateId: (await templateByKey(m, ownerId, placement?.templateKey ?? 'udemy')).id,
      metadata: {},
      position: 0,
    });
  }

  if (current && current.id !== target.id) await releaseRoadmapEntry(m, current);

  target.roadmapPosition = position;
  target.metadata = { ...target.metadata, roadmap };
  if (target.code === null) {
    // Material planificado: sus columnas salen de la fila.
    target.title = row.title.slice(0, 200);
    target.shortTitle = row.shortTitle || null;
    target.status = statusFromText(row.status, 'planned');
    target.priority = priorityFromText(row.priority);
    if (target.id && placement?.templateKey) {
      target.templateId = (await templateByKey(m, ownerId, placement.templateKey)).id;
    }
    await placePlanned(m, ownerId, target, row, placement);
  }
  return m.save(target);
}

/**
 * Cuaderno de un material planificado. Con `placement.notebookId`, ese (lo mueve si cambió);
 * si no y es nuevo, uno creado con `notebookTitle` o, en la importación, el cuaderno con el
 * mismo título si existe. La categoría de la fila solo se usa al crear un cuaderno.
 */
async function placePlanned(
  m: EntityManager,
  ownerId: string,
  target: Material,
  row: RoadmapRow,
  placement: RoadmapPlacement | null,
): Promise<void> {
  if (placement?.notebookId) {
    if (placement.notebookId === target.notebookId) return;
    const notebook = await ownedNotebook(m, ownerId, placement.notebookId);
    target.notebookId = notebook.id;
    target.position = await m.count(Material, { where: { notebookId: notebook.id } });
    return;
  }
  if (target.notebookId) return;
  const title = placement?.notebookTitle ?? row.title;
  if (!placement) {
    const notebooks = await m.find(Notebook, { where: { ownerId } });
    const same = notebooks.find((n) => sameTitle(n.title, title));
    if (same) {
      target.notebookId = same.id;
      return;
    }
  }
  const category = row.category ? await m.findOne(Category, { where: { ownerId, slug: row.category } }) : null;
  target.notebookId = (await createNotebookRow(m, ownerId, { title, categoryId: category?.id ?? null })).id;
}
