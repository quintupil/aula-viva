import type { EntityManager } from 'typeorm';
import { rpcError } from '../catalog/catalog-rules.js';
import { Material, MaterialTemplate, Notebook, OutlineNode, ProcessingJob, Source } from '../entities.js';

/**
 * Cargas «del dueño»: si la fila no existe o es de otro usuario, 404 (sin distinguir,
 * para no revelar qué ids existen). La propiedad se comprueba con `materials.owner_id`.
 */
export async function ownedNotebook(m: EntityManager, ownerId: string, id: string): Promise<Notebook> {
  const notebook = await m.findOne(Notebook, { where: { id, ownerId } });
  if (!notebook) throw rpcError(404, 'No se encontró el cuaderno.');
  return notebook;
}

export async function ownedMaterial(m: EntityManager, ownerId: string, id: string): Promise<Material> {
  const material = await m.findOne(Material, { where: { id, ownerId } });
  if (!material) throw rpcError(404, 'No se encontró el material.');
  return material;
}

/** Plantilla de un material (siempre existe: la clave foránea es RESTRICT). */
export const templateOf = (m: EntityManager, material: Material) =>
  m.findOneOrFail(MaterialTemplate, { where: { id: material.templateId } });

export async function ownedNode(
  m: EntityManager,
  ownerId: string,
  id: string,
): Promise<{ node: OutlineNode; material: Material }> {
  const node = await m.findOne(OutlineNode, { where: { id } });
  const material = node && (await m.findOne(Material, { where: { id: node.materialId, ownerId } }));
  if (!node || !material) throw rpcError(404, 'No se encontró el nodo de la estructura.');
  return { node, material };
}

export async function ownedSource(m: EntityManager, ownerId: string, id: string): Promise<Source> {
  const source = await m.findOne(Source, { where: { id } });
  const material = source && (await m.findOne(Material, { where: { id: source.materialId, ownerId } }));
  if (!source || !material) throw rpcError(404, 'No se encontró el recurso.');
  return source;
}

export async function ownedJob(m: EntityManager, ownerId: string, id: string): Promise<ProcessingJob> {
  const job = await m.findOne(ProcessingJob, { where: { id } });
  const material = job && (await m.findOne(Material, { where: { id: job.materialId, ownerId } }));
  if (!job || !material) throw rpcError(404, 'No se encontró el trabajo.');
  return job;
}
