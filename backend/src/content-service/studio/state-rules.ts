/**
 * Transiciones válidas de recursos y trabajos (doc/as-to-be/03-modelo-de-datos.md,
 * «Máquinas de estado»). Los casos de uso las consultan antes de cambiar un estado.
 */
import type { JobStatus, SourceStatus } from '../../contracts/content.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';

const SOURCE_TRANSITIONS: Record<SourceStatus, readonly SourceStatus[]> = {
  pending: ['processing', 'discarded', 'pending'],
  processing: ['processed', 'failed', 'pending'],
  processed: ['pending', 'approved', 'discarded'],
  approved: ['pending'],
  failed: ['pending', 'discarded'],
  discarded: ['pending'],
};

const JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: ['claimed', 'cancelled'],
  claimed: ['completed', 'queued', 'failed'],
  completed: [],
  failed: ['queued'],
  cancelled: ['queued'],
};

export const canMoveSource = (from: SourceStatus, to: SourceStatus) => SOURCE_TRANSITIONS[from].includes(to);
export const canMoveJob = (from: JobStatus, to: JobStatus) => JOB_TRANSITIONS[from].includes(to);

const SOURCE_TEXT: Record<SourceStatus, string> = {
  pending: 'pendiente',
  processing: 'en proceso',
  processed: 'procesado',
  approved: 'aprobado',
  failed: 'con error',
  discarded: 'descartado',
};
const JOB_TEXT: Record<JobStatus, string> = {
  queued: 'en cola',
  claimed: 'tomado por un procesador',
  completed: 'completado',
  failed: 'fallido',
  cancelled: 'cancelado',
};

/** Lanza 409 si la transición del recurso no está permitida. */
export function assertSourceMove(from: SourceStatus, to: SourceStatus): void {
  if (!canMoveSource(from, to)) {
    throw rpcError(409, `Un recurso ${SOURCE_TEXT[from]} no puede pasar a ${SOURCE_TEXT[to]}.`);
  }
}

/** Lanza 409 si la transición del trabajo no está permitida. */
export function assertJobMove(from: JobStatus, to: JobStatus): void {
  if (!canMoveJob(from, to)) {
    throw rpcError(409, `Un trabajo ${JOB_TEXT[from]} no puede pasar a ${JOB_TEXT[to]}.`);
  }
}
