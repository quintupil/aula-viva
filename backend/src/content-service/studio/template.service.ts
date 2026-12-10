import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull } from 'typeorm';
import type { CreateTemplateDto, TemplateView, UpdateTemplateDto } from '../../contracts/template.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Material, MaterialTemplate } from '../entities.js';
import { type TemplateShape, templateChangeErrors, templateErrors } from './template-rules.js';

/** Plantillas que ve un usuario: las del sistema y las suyas. */
export const visibleTemplates = (m: EntityManager, ownerId: string) =>
  m.find(MaterialTemplate, { where: [{ ownerId: IsNull() }, { ownerId }], order: { position: 'ASC', name: 'ASC' } });

/** Plantilla por clave: la propia del usuario tiene prioridad sobre la del sistema. */
export async function templateByKey(m: EntityManager, ownerId: string, key: string): Promise<MaterialTemplate> {
  const found = await m.find(MaterialTemplate, { where: [{ ownerId, key }, { ownerId: IsNull(), key }] });
  const template = found.find((t) => t.ownerId === ownerId) ?? found[0];
  if (!template) throw rpcError(400, `La plantilla «${key}» no existe.`);
  return template;
}

export async function templateViews(m: EntityManager, ownerId: string, templates: MaterialTemplate[]): Promise<TemplateView[]> {
  const ids = templates.map((t) => t.id);
  const counts: { template_id: string; count: string }[] = ids.length
    ? await m
        .createQueryBuilder(Material, 'm')
        .select('m.template_id', 'template_id')
        .addSelect('count(*)', 'count')
        .where({ ownerId, templateId: In(ids) })
        .groupBy('m.template_id')
        .getRawMany()
    : [];
  const used = new Map(counts.map((c) => [c.template_id, Number(c.count)]));
  return templates.map((t) => ({
    id: t.id,
    key: t.key,
    name: t.name,
    description: t.description,
    icon: t.icon,
    codePrefix: t.codePrefix,
    outlineImport: t.outlineImport,
    levels: t.levels,
    fields: t.fields,
    system: t.ownerId === null,
    materials: used.get(t.id) ?? 0,
  }));
}

const assertValid = (errors: string[]) => {
  if (errors.length) throw rpcError(400, errors.join(' '));
};

/**
 * Plantillas de material (D8). Las del sistema son de solo lectura; las propias se crean
 * desde cero o duplicando otra, y mientras tengan materiales solo admiten cambios que no
 * rompan su estructura (ver template-rules.ts).
 */
@Injectable()
export class TemplateService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(ownerId: string): Promise<TemplateView[]> {
    const m = this.dataSource.manager;
    return templateViews(m, ownerId, await visibleTemplates(m, ownerId));
  }

  create(ownerId: string, dto: CreateTemplateDto) {
    return this.dataSource.transaction(async (m) => {
      const shape: TemplateShape = {
        codePrefix: dto.codePrefix,
        outlineImport: dto.outlineImport ?? null,
        levels: dto.levels,
        fields: dto.fields,
      };
      assertValid(templateErrors(shape));
      const clash = await m.findOne(MaterialTemplate, { where: [{ ownerId, key: dto.key }, { ownerId: IsNull(), key: dto.key }] });
      if (clash) throw rpcError(409, `Ya existe una plantilla con la clave «${dto.key}».`);
      const count = await m.count(MaterialTemplate, { where: { ownerId } });
      const saved = await m.save(
        m.create(MaterialTemplate, {
          ownerId,
          key: dto.key,
          name: dto.name,
          description: dto.description || null,
          icon: dto.icon || null,
          ...shape,
          levels: shape.levels.map(normalizeLevel),
          position: 100 + count,
        }),
      );
      return { id: saved.id, key: saved.key };
    });
  }

  update(ownerId: string, id: string, dto: UpdateTemplateDto) {
    return this.dataSource.transaction(async (m) => {
      const template = await this.ownTemplate(m, ownerId, id);
      const before: TemplateShape = {
        codePrefix: template.codePrefix,
        outlineImport: template.outlineImport,
        levels: template.levels,
        fields: template.fields,
      };
      const after: TemplateShape = {
        codePrefix: dto.codePrefix ?? template.codePrefix,
        outlineImport: dto.outlineImport === undefined ? template.outlineImport : dto.outlineImport,
        levels: dto.levels ? dto.levels.map(normalizeLevel) : template.levels,
        fields: dto.fields ?? template.fields,
      };
      assertValid(templateErrors(after));
      const inUse = (await m.count(Material, { where: { templateId: template.id } })) > 0;
      assertValid(templateChangeErrors(before, after, inUse));
      Object.assign(template, after);
      if (dto.name !== undefined) template.name = dto.name;
      if (dto.description !== undefined) template.description = dto.description || null;
      if (dto.icon !== undefined) template.icon = dto.icon || null;
      await m.save(template);
      return { id: template.id, key: template.key };
    });
  }

  remove(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const template = await this.ownTemplate(m, ownerId, id);
      const used = await m.count(Material, { where: { templateId: template.id } });
      if (used) throw rpcError(409, `La plantilla tiene ${used} material(es); no se puede borrar.`);
      await m.delete(MaterialTemplate, { id: template.id });
      return { ok: true };
    });
  }

  private async ownTemplate(m: EntityManager, ownerId: string, id: string) {
    const template = await m.findOne(MaterialTemplate, { where: { id } });
    if (!template || (template.ownerId !== null && template.ownerId !== ownerId)) throw rpcError(404, 'No se encontró la plantilla.');
    if (template.ownerId === null) throw rpcError(403, 'Las plantillas del sistema no se editan: duplícala y edita la copia.');
    return template;
  }
}

/** Guarda solo lo que define el nivel (sin `sources` ni `tasks` vacíos). */
function normalizeLevel(level: MaterialTemplate['levels'][number]): MaterialTemplate['levels'][number] {
  const { kind, label, plural, numbered, sources, tasks } = level;
  return {
    kind,
    label,
    plural,
    numbered,
    ...(sources?.length ? { sources: [...new Set(sources)] } : {}),
    ...(tasks?.length ? { tasks: [...new Set(tasks)] } : {}),
  };
}
