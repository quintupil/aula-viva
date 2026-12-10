import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, QueryFailedError } from 'typeorm';
import {
  CHAPTER_STAGES,
  type ChapterStage,
  type MaterialProgressView,
  type ProgressChapterView,
  type ProgressSectionView,
  type ProgressView,
} from '../../contracts/progress.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Artifact, Material, MaterialTemplate, OutlineNode, Source } from '../entities.js';
import { chapterStage, orderChapters, pacePerWeek, weeksLeft } from './progress-rules.js';

/** Días de actividad que se devuelven: 12 semanas. */
const HISTORY_DAYS = 84;
const TEXT_SOURCE_KINDS = ['transcript', 'markdown', 'text'] as const;

/**
 * Avance de cada material empezado (con código) del usuario, para el visor del roadmap (D11).
 * Todo en pocas consultas por dueño; el armado por material es puro (`progress-rules.ts`).
 */
@Injectable()
export class ProgressService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(ownerId: string, timeZone = 'UTC'): Promise<ProgressView> {
    const m = this.dataSource.manager;
    const materials = await m.find(Material, { where: { ownerId, code: Not(IsNull()) } });
    if (materials.length === 0) return { timeZone, materials: [] };
    const materialIds = materials.map((x) => x.id);

    const templates = await m.find(MaterialTemplate, { where: { id: In([...new Set(materials.map((x) => x.templateId))]) } });
    const templateById = new Map(templates.map((t) => [t.id, t]));
    const nodes = await m.find(OutlineNode, { where: { materialId: In(materialIds) } });
    const summaries = await m.find(Artifact, {
      where: { materialId: In(materialIds), kind: 'summary', isCurrent: true, nodeId: Not(IsNull()) },
      select: { nodeId: true, reviewStatus: true, generatedBy: true, createdAt: true },
    });
    const sources = await m.find(Source, {
      where: { materialId: In(materialIds), kind: In([...TEXT_SOURCE_KINDS]), nodeId: Not(IsNull()) },
      select: { nodeId: true, status: true, createdAt: true },
      order: { createdAt: 'ASC' },
    });

    const reading: { material_id: string; total: string; last_seen: Date | null }[] = await m.query(
      `SELECT "material_id", sum("active_seconds") AS total, max("last_seen_at") AS last_seen
       FROM "content"."reading_sessions" WHERE "owner_id" = $1 GROUP BY "material_id"`,
      [ownerId],
    );
    let days: { material_id: string; day: string; seconds: string; read: string }[];
    try {
      days = await m.query(
        `WITH since AS (SELECT now() - make_interval(days => $3) AS t),
         sessions AS (
           SELECT "material_id", to_char(("started_at" AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day,
                  sum("active_seconds") AS seconds, 0 AS read
           FROM "content"."reading_sessions", since
           WHERE "owner_id" = $1 AND "started_at" >= since.t
           GROUP BY 1, 2),
         reads AS (
           SELECT n."material_id", to_char((n."read_at" AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day,
                  0 AS seconds, count(*) AS read
           FROM "content"."outline_nodes" n JOIN "content"."materials" mt ON mt."id" = n."material_id", since
           WHERE mt."owner_id" = $1 AND n."read_at" >= since.t
           GROUP BY 1, 2)
         SELECT "material_id", day, sum(seconds) AS seconds, sum(read) AS read
         FROM (SELECT * FROM sessions UNION ALL SELECT * FROM reads) x
         GROUP BY 1, 2 ORDER BY 2`,
        [ownerId, timeZone, HISTORY_DAYS],
      );
    } catch (error) {
      // Postgres valida la zona horaria: una desconocida es un error del pedido, no del servidor.
      if (error instanceof QueryFailedError && /time zone/i.test(error.message)) {
        throw rpcError(400, `Zona horaria desconocida: ${timeZone}`);
      }
      throw error;
    }

    const summaryByNode = new Map(summaries.filter((a) => a.reviewStatus !== 'discarded').map((a) => [a.nodeId, a]));
    // La fuente más reciente de cada nodo (vienen en orden de creación).
    const sourceByNode = new Map(sources.map((s) => [s.nodeId, s]));
    const readingByMaterial = new Map(reading.map((r) => [r.material_id, r]));
    const now = new Date();

    const views: MaterialProgressView[] = materials.map((material) => {
      const template = templateById.get(material.templateId);
      const textKinds = (template?.levels ?? []).filter((l) => l.sources?.length).map((l) => l.kind);
      const ordered = orderChapters(
        nodes.filter((n) => n.materialId === material.id),
        textKinds,
      );
      const stages = Object.fromEntries(CHAPTER_STAGES.map((s) => [s, 0])) as Record<ChapterStage, number>;
      const sections: ProgressSectionView[] = [];
      let next: ProgressChapterView | null = null;
      const readDates: Date[] = [];
      let lastActivity = 0;

      for (const { node, section } of ordered) {
        const summary = summaryByNode.get(node.id);
        const source = sourceByNode.get(node.id);
        const stage = chapterStage({
          read: node.readAt !== null,
          summary: summary ? (summary.reviewStatus === 'approved' ? 'approved' : 'draft') : null,
          sourceStatus: source?.status ?? null,
        });
        stages[stage]++;
        const chapter: ProgressChapterView = {
          nodeId: node.id,
          number: node.number,
          title: node.title,
          slug: node.slug,
          hasPage: summary !== undefined,
          stage,
        };
        if (!next && stage !== 'read') next = chapter;
        if (node.readAt) {
          readDates.push(node.readAt);
          lastActivity = Math.max(lastActivity, node.readAt.getTime());
        }
        if (summary && summary.generatedBy !== 'migration') lastActivity = Math.max(lastActivity, summary.createdAt.getTime());

        const key = section?.id ?? null;
        let group = sections.find((s) => s.nodeId === key);
        if (!group) {
          group = { nodeId: key, number: section?.number ?? null, title: section?.title ?? 'Sin sección', chapters: [] };
          sections.push(group);
        }
        group.chapters.push(chapter);
      }

      const time = readingByMaterial.get(material.id);
      if (time?.last_seen) lastActivity = Math.max(lastActivity, new Date(time.last_seen).getTime());
      const pace = pacePerWeek(readDates, now);
      return {
        materialId: material.id,
        code: material.code as string,
        chapters: ordered.length,
        stages,
        readingSeconds: Number(time?.total ?? 0),
        next,
        lastActivityAt: lastActivity ? new Date(lastActivity).toISOString() : null,
        pacePerWeek: pace,
        weeksLeft: weeksLeft(ordered.length - stages.read, pace),
        days: days
          .filter((d) => d.material_id === material.id)
          .map((d) => ({ day: d.day, seconds: Number(d.seconds), read: Number(d.read) })),
        sections,
      };
    });
    return { timeZone, materials: views };
  }
}
