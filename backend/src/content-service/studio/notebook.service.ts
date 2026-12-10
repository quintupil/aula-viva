import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Not } from 'typeorm';
import type {
  CreateCategoryDto,
  CreateMaterialDto,
  CreateNotebookDto,
  StartMaterialDto,
  UpdateMaterialDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Category, Material, type MaterialMetadata, Notebook } from '../entities.js';
import { ownedMaterial, ownedNotebook, templateOf } from './ownership.js';
import { templateByKey } from './template.service.js';
import { cleanFields, freeSlugAmong, nextMaterialCode, RESERVED_FIELD_KEYS, roadmapFieldValues } from './template-rules.js';
import { slugify } from './text-rules.js';

/** Categoría por slug; null si no se indica. */
export async function categoryBySlug(m: EntityManager, ownerId: string, slug: string | null | undefined) {
  if (!slug) return null;
  const category = await m.findOne(Category, { where: { ownerId, slug } });
  if (!category) throw rpcError(400, `La categoría «${slug}» no existe.`);
  return category;
}

/** Cuaderno nuevo con el primer slug libre del dueño (`aws`, `aws-2`...). */
export async function createNotebookRow(
  m: EntityManager,
  ownerId: string,
  values: { title: string; categoryId: string | null; description?: string | null },
): Promise<Notebook> {
  const taken = new Set((await m.find(Notebook, { where: { ownerId }, select: { slug: true } })).map((n) => n.slug));
  const position = taken.size;
  return m.save(
    m.create(Notebook, {
      ownerId,
      title: values.title.slice(0, 200),
      categoryId: values.categoryId,
      description: values.description || null,
      slug: freeSlugAmong(slugify(values.title), taken),
      position,
      metadata: {},
    }),
  );
}

/** Los campos de la ficha conviven en `metadata` con las claves reservadas de la migración. */
const reservedOf = (metadata: MaterialMetadata): MaterialMetadata =>
  Object.fromEntries(Object.entries(metadata).filter(([key]) => RESERVED_FIELD_KEYS.includes(key)));

/** Categorías, cuadernos (temas) y materiales armados desde la web. */
@Injectable()
export class NotebookService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Categoría nueva al final: `04-docker` (el número sigue al mayor existente). */
  createCategory(ownerId: string, dto: CreateCategoryDto) {
    return this.dataSource.transaction(async (m) => {
      const categories = await m.find(Category, { where: { ownerId } });
      if (categories.some((c) => c.name.toLowerCase() === dto.name.toLowerCase())) {
        throw rpcError(409, `Ya existe la categoría «${dto.name}».`);
      }
      const next = categories.reduce((max, c) => Math.max(max, Number(/^(\d+)/.exec(c.slug)?.[1] ?? 0)), 0) + 1;
      const saved = await m.save(
        m.create(Category, {
          ownerId,
          slug: `${String(next).padStart(2, '0')}-${slugify(dto.name)}`,
          name: dto.name,
          position: categories.length,
        }),
      );
      return { id: saved.id, slug: saved.slug, name: saved.name };
    });
  }

  createNotebook(ownerId: string, dto: CreateNotebookDto) {
    return this.dataSource.transaction(async (m) => {
      const category = await categoryBySlug(m, ownerId, dto.categorySlug);
      const saved = await createNotebookRow(m, ownerId, {
        title: dto.title,
        categoryId: category?.id ?? null,
        description: dto.description,
      });
      return { id: saved.id, slug: saved.slug };
    });
  }

  /** El slug no cambia al renombrar: es la URL del cuaderno. */
  updateNotebook(ownerId: string, id: string, dto: UpdateNotebookDto) {
    return this.dataSource.transaction(async (m) => {
      const notebook = await ownedNotebook(m, ownerId, id);
      if (dto.title !== undefined) notebook.title = dto.title;
      if (dto.description !== undefined) notebook.description = dto.description || null;
      if (dto.categorySlug !== undefined) notebook.categoryId = (await categoryBySlug(m, ownerId, dto.categorySlug))?.id ?? null;
      await m.save(notebook);
      return { id: notebook.id, slug: notebook.slug };
    });
  }

  /** Borra el cuaderno con todos sus materiales (cascada en la base). */
  deleteNotebook(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const notebook = await ownedNotebook(m, ownerId, id);
      await m.delete(Notebook, { id: notebook.id });
      return { ok: true };
    });
  }

  /** Material nuevo con código `<PREFIJO>-NNN-<nombre-corto>`, en un cuaderno existente o en uno nuevo. */
  createMaterial(ownerId: string, dto: CreateMaterialDto) {
    return this.dataSource.transaction(async (m) => {
      const template = await templateByKey(m, ownerId, dto.templateKey);
      const fields = cleanFields(template.fields, dto.fields ?? {});
      if (fields.errors.length) throw rpcError(400, fields.errors.join(' '));
      const notebook = dto.notebookId
        ? await ownedNotebook(m, ownerId, dto.notebookId)
        : await createNotebookRow(m, ownerId, {
            title: dto.notebookTitle || dto.title,
            categoryId: (await categoryBySlug(m, ownerId, dto.categorySlug))?.id ?? null,
          });
      const codes = (await m.find(Material, { where: { ownerId }, select: { code: true } })).map((x) => x.code);
      const saved = await m.save(
        m.create(Material, {
          ownerId,
          notebookId: notebook.id,
          templateId: template.id,
          code: nextMaterialCode(template.codePrefix, codes, dto.shortName),
          title: dto.title,
          shortTitle: null,
          status: dto.status ?? 'in_progress',
          startedAt: dto.startDate ?? null,
          repoUrl: dto.repoUrl ?? null,
          metadata: fields.values,
          roadmapPosition: null,
          position: await m.count(Material, { where: { notebookId: notebook.id } }),
        }),
      );
      return { id: saved.id, code: saved.code, notebookId: notebook.id, notebookSlug: notebook.slug };
    });
  }

  updateMaterial(ownerId: string, id: string, dto: UpdateMaterialDto) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, id);
      if (material.code === null) throw rpcError(400, 'Este material solo existe en el roadmap: edítalo desde ahí.');
      let metadata: MaterialMetadata = { ...material.metadata };
      if (dto.title !== undefined) material.title = dto.title;
      if (dto.shortTitle !== undefined) material.shortTitle = dto.shortTitle;
      if (dto.status !== undefined) {
        material.status = dto.status;
        delete metadata.statusText; // el texto del _index.md ya no corresponde
      }
      if (dto.startDate !== undefined) {
        material.startedAt = dto.startDate;
        delete metadata.startDateText;
      }
      if (dto.repoUrl !== undefined) material.repoUrl = dto.repoUrl;
      if (dto.fields !== undefined) {
        const fields = cleanFields((await templateOf(m, material)).fields, dto.fields);
        if (fields.errors.length) throw rpcError(400, fields.errors.join(' '));
        metadata = { ...reservedOf(metadata), ...fields.values };
      }
      if (dto.notebookId !== undefined && dto.notebookId !== material.notebookId) {
        const target = await ownedNotebook(m, ownerId, dto.notebookId);
        material.notebookId = target.id;
        material.position = await m.count(Material, { where: { notebookId: target.id, id: Not(material.id) } });
      }
      material.metadata = metadata;
      await m.save(material);
      const notebook = await m.findOneByOrFail(Notebook, { id: material.notebookId });
      return { id: material.id, code: material.code, notebookId: notebook.id, notebookSlug: notebook.slug };
    });
  }

  /**
   * Empieza un material planificado: le asigna su código `<PREFIJO>-NNN-<nombre-corto>`, lo
   * pasa a «en curso» con inicio hoy y, si está en el roadmap, deja la fila «en curso» (ahora
   * enlazada, porque el material ya tiene código). La URL y el autor del roadmap completan los
   * campos vacíos de la plantilla. Es el mismo material: conserva id y cuaderno.
   */
  startMaterial(ownerId: string, id: string, dto: StartMaterialDto) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, id);
      if (material.code !== null) throw rpcError(409, `El material ya empezó: su código es ${material.code}.`);
      const shortName = dto.shortName || material.metadata.roadmap?.shortTitle || material.shortTitle || material.title;
      if (slugify(shortName).length < 2) throw rpcError(400, 'El nombre corto debe tener al menos 2 letras o números.');
      const template = await templateOf(m, material);
      const codes = (await m.find(Material, { where: { ownerId }, select: { code: true } })).map((x) => x.code);
      material.code = nextMaterialCode(template.codePrefix, codes, shortName);
      material.status = 'in_progress';
      material.startedAt = new Date().toISOString().slice(0, 10);
      if (material.metadata.roadmap) {
        // La URL y el autor del roadmap pasan a los campos de la plantilla (p. ej. `courseUrl`, `instructor`).
        const fromRoadmap = roadmapFieldValues(template.fields, material.metadata, material.metadata.roadmap);
        material.metadata = { ...material.metadata, ...fromRoadmap, roadmap: { ...material.metadata.roadmap, status: 'en curso' } };
      }
      await m.save(material);
      const notebook = await m.findOneByOrFail(Notebook, { id: material.notebookId });
      return { id: material.id, code: material.code, notebookId: notebook.id, notebookSlug: notebook.slug };
    });
  }

  /** Borra el material con su estructura, recursos, artefactos y trabajos. El cuaderno queda. */
  deleteMaterial(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, id);
      await m.delete(Material, { id: material.id });
      return { ok: true };
    });
  }
}
