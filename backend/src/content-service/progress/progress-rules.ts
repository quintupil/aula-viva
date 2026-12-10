/**
 * Reglas puras del visor de avance (D11, doc/as-to-be/12-visor-de-avance.md).
 */
import type { ChapterStage } from '../../contracts/progress.contracts.js';

export interface TreeNode {
  id: string;
  parentId: string | null;
  kind: string;
  number: number | null;
  position: number;
  title: string;
  slug: string | null;
}

export interface OrderedChapter<T extends TreeNode> {
  node: T;
  /** El nodo padre (la sección), si lo tiene. */
  section: T | null;
}

const byNumber = (a: TreeNode, b: TreeNode) =>
  (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) || a.position - b.position;

/**
 * Capítulos (nodos de los niveles que aceptan texto) en el orden del temario: se recorre el
 * árbol en profundidad, cada nivel por número y luego por posición.
 */
export function orderChapters<T extends TreeNode>(nodes: T[], textKinds: readonly string[]): OrderedChapter<T>[] {
  const children = new Map<string | null, T[]>();
  for (const n of nodes) {
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  const ids = new Set(nodes.map((n) => n.id));
  // Un padre que no está en la lista se trata como raíz (no se pierden sus hijos).
  const roots = nodes.filter((n) => n.parentId === null || !ids.has(n.parentId)).sort(byNumber);
  const result: OrderedChapter<T>[] = [];
  const walk = (node: T, parent: T | null) => {
    if (textKinds.includes(node.kind)) result.push({ node, section: parent });
    for (const child of (children.get(node.id) ?? []).sort(byNumber)) walk(child, node);
  };
  for (const root of roots) walk(root, null);
  return result;
}

/**
 * Etapa de un capítulo, la más avanzada: leído › sintetizado › por revisar › en cola ›
 * con error › sin procesar. El error solo cuenta si no hay nada mejor.
 */
export function chapterStage(input: {
  read: boolean;
  summary: 'approved' | 'draft' | null;
  sourceStatus: string | null;
}): ChapterStage {
  if (input.read) return 'read';
  if (input.summary === 'approved') return 'summarized';
  if (input.summary === 'draft' || input.sourceStatus === 'processed') return 'review';
  if (input.sourceStatus === 'pending' || input.sourceStatus === 'processing') return 'queued';
  if (input.sourceStatus === 'failed') return 'failed';
  return 'none';
}

/** Período del ritmo: las últimas 4 semanas. */
export const PACE_DAYS = 28;

/** Lecturas mínimas en el período para estimar: con una o dos, el ritmo no dice nada todavía. */
export const PACE_MIN_READS = 3;

/**
 * Capítulos leídos por semana en las últimas 4 semanas (un decimal); null con menos de
 * `PACE_MIN_READS` lecturas en ese período.
 */
export function pacePerWeek(readDates: Date[], now: Date): number | null {
  const since = now.getTime() - PACE_DAYS * 86_400_000;
  const count = readDates.filter((d) => d.getTime() >= since && d.getTime() <= now.getTime()).length;
  return count < PACE_MIN_READS ? null : Math.round((count / (PACE_DAYS / 7)) * 10) / 10;
}

/** Semanas que faltan a ese ritmo, redondeadas hacia arriba; null sin ritmo o sin nada pendiente. */
export function weeksLeft(remaining: number, pace: number | null): number | null {
  if (!pace || remaining <= 0) return null;
  return Math.ceil(remaining / pace);
}
