import type { EntityManager } from 'typeorm';
import { rpcError } from '../catalog/catalog-rules.js';
import { Notebook, OutlineNode, ProcessingJob, Source } from '../entities.js';

/**
 * Cargas «del dueño»: si la fila no existe o es de otro usuario, 404 (sin distinguir,
 * para no revelar qué ids existen).
 */
export async function ownedNotebook(m: EntityManager, ownerId: string, id: string): Promise<Notebook> {
  const notebook = await m.findOne(Notebook, { where: { id, ownerId } });
  if (!notebook) throw rpcError(404, 'No se encontró el cuaderno.');
  return notebook;
}

export async function ownedNode(
  m: EntityManager,
  ownerId: string,
  id: string,
): Promise<{ node: OutlineNode; notebook: Notebook }> {
  const node = await m.findOne(OutlineNode, { where: { id } });
  const notebook = node && (await m.findOne(Notebook, { where: { id: node.notebookId, ownerId } }));
  if (!node || !notebook) throw rpcError(404, 'No se encontró el capítulo o la sección.');
  return { node, notebook };
}

export async function ownedSource(m: EntityManager, ownerId: string, id: string): Promise<Source> {
  const source = await m.findOne(Source, { where: { id } });
  const notebook = source && (await m.findOne(Notebook, { where: { id: source.notebookId, ownerId } }));
  if (!source || !notebook) throw rpcError(404, 'No se encontró la transcripción.');
  return source;
}

export async function ownedJob(m: EntityManager, ownerId: string, id: string): Promise<ProcessingJob> {
  const job = await m.findOne(ProcessingJob, { where: { id } });
  const notebook = job && (await m.findOne(Notebook, { where: { id: job.notebookId, ownerId } }));
  if (!job || !notebook) throw rpcError(404, 'No se encontró el trabajo.');
  return job;
}
