import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import type {
  ChapterReadingView,
  MarkReadDto,
  MaterialReadingView,
  ReadingSessionView,
} from '../../contracts/studio.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { ReadingSession } from '../entities.js';
import { ownedMaterial, ownedNode, templateOf } from './ownership.js';
import { acceptedActiveSeconds, isStaleSession } from './reading-rules.js';

/**
 * Capítulo leído y tiempo de lectura (D11-a, doc/as-to-be/12-visor-de-avance.md). Cada carga de
 * la página del capítulo abre una sesión; la interfaz informa los segundos activos (página
 * visible y en uso) cada minuto y al salir, y «Leído» cierra la sesión y marca el capítulo.
 */
@Injectable()
export class ReadingService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Abre una sesión: el inicio es ahora, cuando se cargó la página. */
  async start(ownerId: string, nodeId: string): Promise<ReadingSessionView> {
    const m = this.dataSource.manager;
    const { node } = await ownedNode(m, ownerId, nodeId);
    const session = await m.save(
      m.create(ReadingSession, { ownerId, materialId: node.materialId, nodeId: node.id, activeSeconds: 0, finishedAt: null }),
    );
    return sessionView(session);
  }

  /** Aviso periódico: guarda los segundos activos (nunca bajan ni superan el tiempo real). */
  async beat(ownerId: string, sessionId: string, activeSeconds: number): Promise<ReadingSessionView> {
    return this.dataSource.transaction(async (m) => {
      const session = await ownedSession(m, ownerId, sessionId);
      const now = new Date();
      if (isStaleSession(session.lastSeenAt, now)) return sessionView(session);
      session.activeSeconds = acceptedActiveSeconds(session.activeSeconds, activeSeconds, session.startedAt, now);
      session.lastSeenAt = now;
      return sessionView(await m.save(session));
    });
  }

  /** «Leído»: cierra la sesión (si viene) con su tiempo y marca el capítulo con la hora de ahora. */
  markRead(ownerId: string, nodeId: string, dto: MarkReadDto): Promise<ChapterReadingView> {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, nodeId);
      const now = new Date();
      if (dto.sessionId) {
        const session = await ownedSession(m, ownerId, dto.sessionId);
        if (session.nodeId !== node.id) throw rpcError(400, 'Esa sesión de lectura es de otro capítulo.');
        if (dto.activeSeconds !== undefined) {
          session.activeSeconds = acceptedActiveSeconds(session.activeSeconds, dto.activeSeconds, session.startedAt, now);
        }
        session.lastSeenAt = now;
        session.finishedAt = now;
        await m.save(session);
      }
      // SQL directo: marcar leído no es editar la estructura (no cambia `updated_at`).
      await m.query(`UPDATE "content"."outline_nodes" SET "read_at" = $2 WHERE "id" = $1`, [node.id, now]);
      return chapterReading(m, node.id);
    });
  }

  /** Quita la marca de leído; el tiempo registrado se conserva. */
  unmarkRead(ownerId: string, nodeId: string): Promise<ChapterReadingView> {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, nodeId);
      await m.query(`UPDATE "content"."outline_nodes" SET "read_at" = NULL WHERE "id" = $1`, [node.id]);
      return chapterReading(m, node.id);
    });
  }

  /** Lectura del material: capítulos leídos y horas dedicadas. */
  async materialReading(ownerId: string, materialId: string): Promise<MaterialReadingView> {
    const m = this.dataSource.manager;
    const material = await ownedMaterial(m, ownerId, materialId);
    const template = await templateOf(m, material);
    const textKinds = template.levels.filter((l) => l.sources?.length).map((l) => l.kind);
    const [nodes]: { chapters: string; read: string; last_read_at: Date | null }[] = await m.query(
      `SELECT count(*) AS chapters, count("read_at") AS read, max("read_at") AS last_read_at
       FROM "content"."outline_nodes" WHERE "material_id" = $1 AND "kind" = ANY($2)`,
      [material.id, textKinds],
    );
    const [time]: { total: string | null }[] = await m.query(
      `SELECT sum("active_seconds") AS total FROM "content"."reading_sessions" WHERE "material_id" = $1`,
      [material.id],
    );
    return {
      chapters: Number(nodes.chapters),
      read: Number(nodes.read),
      totalSeconds: Number(time.total ?? 0),
      lastReadAt: nodes.last_read_at ? new Date(nodes.last_read_at).toISOString() : null,
    };
  }
}

/** Leído y tiempo de un capítulo (para el detalle del capítulo). */
export async function chapterReading(m: EntityManager, nodeId: string): Promise<ChapterReadingView> {
  const [row]: { read_at: Date | null; total: string | null; sessions: string }[] = await m.query(
    `SELECT n."read_at",
            (SELECT sum(s."active_seconds") FROM "content"."reading_sessions" s WHERE s."node_id" = n."id") AS total,
            (SELECT count(*) FROM "content"."reading_sessions" s WHERE s."node_id" = n."id") AS sessions
     FROM "content"."outline_nodes" n WHERE n."id" = $1`,
    [nodeId],
  );
  return {
    readAt: row?.read_at ? new Date(row.read_at).toISOString() : null,
    totalSeconds: Number(row?.total ?? 0),
    sessions: Number(row?.sessions ?? 0),
  };
}

async function ownedSession(m: EntityManager, ownerId: string, id: string): Promise<ReadingSession> {
  const session = await m.findOne(ReadingSession, { where: { id, ownerId } });
  if (!session) throw rpcError(404, 'No se encontró la sesión de lectura.');
  return session;
}

const sessionView = (s: ReadingSession): ReadingSessionView => ({
  id: s.id,
  startedAt: s.startedAt.toISOString(),
  activeSeconds: s.activeSeconds,
});
