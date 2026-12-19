/**
 * Reglas puras del procesamiento de la cola (fase 3): ruta legible de un nodo, qué pasa
 * cuando un trabajo falla o vence su lease y qué artefactos le faltan a un trabajo.
 */
import { type ArtifactKind, type JobTask, PERSONAL_KINDS } from '../../contracts/content.contracts.js';
import type { TaskTemplate } from '../../contracts/processing.contracts.js';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';

export interface PathNode {
  kind: string;
  number: number | null;
  title: string;
}

/** Etiqueta de un nodo según su nivel: «Sección 3», «Capítulo 12» o el nombre del nivel. */
export function nodeLabel(levels: readonly TemplateLevel[], node: PathNode): string {
  const level = levels.find((l) => l.kind === node.kind);
  const label = level?.label ?? node.kind;
  return node.number !== null && level?.numbered !== false ? `${label} ${node.number}` : label;
}

/**
 * Ruta de un nodo de la raíz hacia abajo: «Sección 3: Intro › Capítulo 12: Docker».
 * `chain` va de la raíz al nodo.
 */
export function nodePath(levels: readonly TemplateLevel[], chain: readonly PathNode[]): string {
  return chain.map((n) => `${nodeLabel(levels, n)}: ${n.title}`).join(' › ');
}

/**
 * Tareas que leen el texto de un recurso ya procesado sin volver a procesarlo: no cambian su
 * estado (el que muestra el avance del capítulo) al encolarse, tomarse, completarse ni
 * reintentarse. Las preguntas guía de un capítulo ya traducido tampoco lo «destraducen».
 */
const READS_PROCESSED_SOURCE: ReadonlySet<JobTask> = new Set<JobTask>(['generate_quiz', 'generate_guiding_questions']);
export const keepsSourceStatus = (task: JobTask): boolean => READS_PROCESSED_SOURCE.has(task);

/** Después de un fallo (o de un lease vencido): vuelve a la cola si le quedan intentos. */
export const statusAfterFailure = (attempts: number, maxAttempts: number): 'queued' | 'failed' =>
  attempts < maxAttempts ? 'queued' : 'failed';

export const leaseUntil = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000);

/** Lanza 400 si la tarea no produce ese tipo de artefacto. */
export function assertOutputKind(template: TaskTemplate, kind: ArtifactKind): void {
  // Las notas y los laboratorios solo los escribe una persona. Guardar un artefacto del trabajo
  // deja como no vigentes todos los del nodo con ese tipo: ocultaría todos los del capítulo (D10-a).
  if ((PERSONAL_KINDS as readonly string[]).includes(kind)) {
    throw rpcError(400, 'Las notas y los laboratorios los escribe una persona: ninguna tarea puede generarlos.');
  }
  if (!template.outputs.some((o) => o.kind === kind)) {
    if (template.outputs.length === 0) {
      throw rpcError(400, `La tarea «${template.label}» no guarda artefactos: sigue sus instrucciones para entregar el resultado.`);
    }
    const allowed = template.outputs.map((o) => o.kind).join(', ');
    throw rpcError(400, `La tarea «${template.label}» produce ${allowed}, no ${kind}.`);
  }
}

/** Artefactos obligatorios de la tarea que el trabajo todavía no guardó. */
export function missingOutputs(template: TaskTemplate, saved: Iterable<ArtifactKind>): ArtifactKind[] {
  const have = new Set(saved);
  return template.outputs.filter((o) => o.required && !have.has(o.kind)).map((o) => o.kind);
}

/** Caracteres por parte del texto que se entrega por MCP (las respuestas de una herramienta tienen límite). */
export const TEXT_PART_CHARS = 30_000;

/**
 * Parte un texto largo en trozos de hasta `max` caracteres, cortando de preferencia antes de una
 * marca de página (`[p. 47]`), si no en un párrafo, si no en una línea. Un texto corto es una parte.
 */
export function splitText(text: string, max = TEXT_PART_CHARS): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    const minCut = Math.floor(max / 2);
    const lastAt = (re: RegExp) => {
      let at = -1;
      for (const m of window.matchAll(re)) if (m.index >= minCut) at = m.index;
      return at;
    };
    let cut = lastAt(/\n(?=\[p\. [^\]\n]{1,20}\]\n)/g);
    if (cut < 0) cut = lastAt(/\n\n/g);
    if (cut < 0) cut = lastAt(/\n/g);
    if (cut < 0) cut = max;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).replace(/^\n+/, '');
  }
  if (rest.trim() || parts.length === 0) parts.push(rest);
  return parts;
}

/** Límite del Markdown de un artefacto (una transcripción formateada larga cabe de sobra). */
export const MAX_ARTIFACT_CHARS = 400_000;

/** Normaliza el Markdown de un artefacto; 400 si queda vacío o es demasiado largo. */
export function cleanArtifactMarkdown(contentMd: string): string {
  const text = contentMd.replace(/\r\n/g, '\n').trim();
  if (!text) throw rpcError(400, 'El artefacto está vacío.');
  if (text.length > MAX_ARTIFACT_CHARS) {
    throw rpcError(400, `El artefacto supera los ${MAX_ARTIFACT_CHARS} caracteres.`);
  }
  return `${text}\n`;
}

/** Título de un artefacto: el que trae, el primer `# ` del Markdown o el del nodo. */
export function artifactTitle(given: string | undefined, contentMd: string, fallback: string): string {
  const heading = /^#\s+(.+)$/m.exec(contentMd)?.[1]?.trim();
  return (given?.trim() || heading || fallback).slice(0, 300);
}

/** Lo que `appendBase` necesita de un artefacto. */
export interface AppendCandidate {
  version: number;
  reviewStatus: string;
  contentMd: string | null;
}

/**
 * Texto sobre el que se agrega una parte cuando el trabajo ya no tiene su borrador vigente
 * (se aprobó o se editó en la web a mitad del trabajo): la versión vigente del nodo, si es la
 * del trabajo o una posterior (una edición en la página del capítulo no lleva `jobId`). Si el
 * borrador se descartó, la vigente vuelve a ser una anterior al trabajo y no se usa: se empieza
 * de cero. Sin parte guardada antes por el trabajo, no hay base.
 */
export function appendBase(current: AppendCandidate | null, lastOfJob: Pick<AppendCandidate, 'version'> | null): string | null {
  if (!current || !lastOfJob || !current.contentMd) return null;
  if (current.reviewStatus === 'discarded' || current.version < lastOfJob.version) return null;
  return current.contentMd;
}
