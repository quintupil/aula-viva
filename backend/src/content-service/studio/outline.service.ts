import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Like } from 'typeorm';
import type {
  CreateNodeDto,
  MaterialDetail,
  NodeRow,
  OutlineImportResult,
  OutlineView,
  UpdateNodeDto,
} from '../../contracts/studio.contracts.js';
import type { TemplateLevel } from '../../contracts/template.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Artifact, Category, type Material, type MaterialTemplate, Notebook, OutlineNode, ProcessingJob, Source } from '../entities.js';
import { ownedMaterial, ownedNode, templateOf } from './ownership.js';
import { templateViews } from './template.service.js';
import { levelIndex, parentError, RESERVED_FIELD_KEYS } from './template-rules.js';
import { nodeSlug, parseTemario } from './text-rules.js';

const TEXT_SOURCES = In(['transcript', 'markdown', 'text'] as const);

const byNumber = (a: OutlineNode, b: OutlineNode) =>
  (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) || a.position - b.position;

/** Primer slug libre del material para ese tipo de nodo: `08-x`, `08-x-2`, ... */
export async function freeSlug(m: EntityManager, materialId: string, kind: string, base: string) {
  const taken = new Set(
    (await m.find(OutlineNode, { where: { materialId, kind, slug: Like(`${base}%`) }, select: { slug: true } })).map(
      (n) => n.slug,
    ),
  );
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/** «la Sección 3», «el Capítulo 12»: para los mensajes. */
const named = (level: TemplateLevel | undefined, number: number | null) =>
  `${level?.label ?? 'nodo'}${number === null ? '' : ` ${number}`}`;

const levelOf = (template: MaterialTemplate, kind: string) => template.levels[levelIndex(template.levels, kind)];

/** Estructura de un material (árbol de nodos) con los niveles de su plantilla. */
@Injectable()
export class OutlineService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getOutline(ownerId: string, materialId: string): Promise<OutlineView> {
    const m = this.dataSource.manager;
    const material = await ownedMaterial(m, ownerId, materialId);
    const template = await templateOf(m, material);
    const notebook = await m.findOneByOrFail(Notebook, { id: material.notebookId });
    const category = notebook.categoryId ? await m.findOne(Category, { where: { id: notebook.categoryId } }) : null;
    const nodes = (await m.find(OutlineNode, { where: { materialId } })).sort(byNumber);
    const sources = await m.find(Source, { where: { materialId, kind: TEXT_SOURCES }, order: { createdAt: 'ASC' } });
    const summaries = await m.find(Artifact, {
      where: { materialId, kind: 'summary', isCurrent: true },
      select: { nodeId: true, reviewStatus: true },
    });
    const jobs = sources.length
      ? await m.find(ProcessingJob, { where: { sourceId: In(sources.map((s) => s.id)) }, order: { createdAt: 'DESC' } })
      : [];

    const sourceByNode = new Map<string, Source>();
    for (const s of sources) if (s.nodeId && !sourceByNode.has(s.nodeId)) sourceByNode.set(s.nodeId, s);
    const jobBySource = new Map<string, ProcessingJob>();
    for (const j of jobs) if (j.sourceId && !jobBySource.has(j.sourceId)) jobBySource.set(j.sourceId, j);
    const attachmentCounts: { node_id: string; count: string }[] = await m.query(
      `SELECT "node_id", count(*) AS count FROM "content"."attachments"
       WHERE "material_id" = $1 AND "node_id" IS NOT NULL GROUP BY "node_id"`,
      [materialId],
    );
    const attachmentsByNode = new Map(attachmentCounts.map((r) => [r.node_id, Number(r.count)]));
    const readingTotals: { node_id: string; total: string }[] = await m.query(
      `SELECT "node_id", sum("active_seconds") AS total FROM "content"."reading_sessions"
       WHERE "material_id" = $1 GROUP BY "node_id"`,
      [materialId],
    );
    const readingByNode = new Map(readingTotals.map((r) => [r.node_id, Number(r.total)]));
    const summarized = new Set(summaries.filter((a) => a.reviewStatus !== 'discarded').map((a) => a.nodeId));

    const rows = new Map<string, NodeRow>(
      nodes.map((node) => {
        const source = sourceByNode.get(node.id);
        const job = source ? jobBySource.get(source.id) : undefined;
        const level = levelIndex(template.levels, node.kind);
        return [
          node.id,
          {
            id: node.id,
            parentId: node.parentId,
            kind: node.kind,
            level: level < 0 ? template.levels.length : level,
            number: node.number,
            title: node.title,
            slug: node.slug,
            hasSummary: summarized.has(node.id),
            attachmentCount: attachmentsByNode.get(node.id) ?? 0,
            readAt: node.readAt ? node.readAt.toISOString() : null,
            readingSeconds: readingByNode.get(node.id) ?? 0,
            source: source
              ? {
                  id: source.id,
                  kind: source.kind,
                  status: source.status,
                  statusReason: source.statusReason,
                  chars: source.rawText?.length ?? 0,
                  updatedAt: source.updatedAt.toISOString(),
                }
              : null,
            job: job ? { id: job.id, status: job.status, error: job.error } : null,
            children: [],
          },
        ];
      }),
    );
    const roots: NodeRow[] = [];
    // Los nodos ya vienen ordenados por número: los hijos quedan en orden. Primero los de
    // niveles altos, para que los nodos raíz de un nivel inferior (sueltos) vayan al final.
    for (const row of [...rows.values()].sort((a, b) => a.level - b.level)) {
      const parent = row.parentId ? rows.get(row.parentId) : undefined;
      if (parent) parent.children.push(row);
      else roots.push(row);
    }

    const [templateView] = await templateViews(m, ownerId, [template]);
    return { material: detail(material, notebook, category?.slug ?? null, template), template: templateView, nodes: roots };
  }

  /**
   * Arma la estructura desde el temario pegado (plantillas con `outlineImport`), con los dos
   * primeros niveles de la plantilla. Se combina con lo que ya existe: un nodo con el mismo
   * número no se duplica ni se renombra.
   */
  importOutline(ownerId: string, materialId: string, text: string, dryRun: boolean): Promise<OutlineImportResult> {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const template = await templateOf(m, material);
      if (template.outlineImport !== 'udemy' || template.levels.length < 2) {
        throw rpcError(400, `La plantilla «${template.name}» no admite pegar un temario.`);
      }
      const [top, child] = template.levels;
      const temario = parseTemario(text);
      const result: OutlineImportResult = {
        dryRun,
        sections: { created: 0, existing: 0 },
        chapters: { created: 0, existing: 0 },
        parsed: temario.sections,
        warnings: [],
      };
      if (temario.sections.length === 0 && temario.orphanChapters.length === 0) {
        throw rpcError(400, 'No se reconoció ninguna sección («Sección N: …») ni capítulo («N. …») en el texto.');
      }
      if (temario.orphanChapters.length) {
        result.warnings.push(
          `${temario.orphanChapters.length} ${child.plural.toLowerCase()} antes de la primera ${top.label.toLowerCase()} quedan sueltos.`,
        );
        result.parsed = [{ number: 0, title: `(sin ${top.label.toLowerCase()})`, chapters: temario.orphanChapters }, ...temario.sections];
      }
      const numbers = [...temario.orphanChapters, ...temario.sections.flatMap((s) => s.chapters)].map((c) => c.number);
      const repeated = [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))];
      if (repeated.length) result.warnings.push(`Números repetidos en el texto: ${repeated.join(', ')}. Se usa el primero.`);

      const nodes = await m.find(OutlineNode, { where: { materialId } });
      const topByNumber = new Map(nodes.filter((n) => n.kind === top.kind).map((n) => [n.number, n]));
      const childByNumber = new Map(nodes.filter((n) => n.kind === child.kind).map((n) => [n.number, n]));

      const ensureChild = async (number: number, title: string, parentId: string | null) => {
        const existing = childByNumber.get(number);
        if (existing) {
          result.chapters.existing++;
          if (!dryRun && existing.parentId === null && parentId) await m.update(OutlineNode, { id: existing.id }, { parentId });
          return;
        }
        result.chapters.created++;
        childByNumber.set(number, { number } as OutlineNode);
        if (dryRun) return;
        const slug = await freeSlug(m, materialId, child.kind, nodeSlug(number, title));
        childByNumber.set(
          number,
          await m.save(m.create(OutlineNode, { materialId, parentId, kind: child.kind, number, title, slug, position: number })),
        );
      };

      for (const chapter of temario.orphanChapters) await ensureChild(chapter.number, chapter.title, null);
      for (const section of temario.sections) {
        let topNode = topByNumber.get(section.number);
        if (topNode) result.sections.existing++;
        else {
          result.sections.created++;
          if (!dryRun) {
            const slug = await freeSlug(m, materialId, top.kind, nodeSlug(section.number, section.title));
            topNode = await m.save(
              m.create(OutlineNode, {
                materialId,
                parentId: null,
                kind: top.kind,
                number: section.number,
                title: section.title,
                slug,
                position: section.number,
              }),
            );
            topByNumber.set(section.number, topNode);
          }
        }
        for (const chapter of section.chapters) await ensureChild(chapter.number, chapter.title, topNode?.id ?? null);
      }
      return result;
    });
  }

  createNode(ownerId: string, materialId: string, dto: CreateNodeDto) {
    return this.dataSource.transaction(async (m) => {
      const material = await ownedMaterial(m, ownerId, materialId);
      const template = await templateOf(m, material);
      const level = levelOf(template, dto.kind);
      const parent = dto.parentId ? await m.findOne(OutlineNode, { where: { id: dto.parentId, materialId } }) : null;
      if (dto.parentId && !parent) throw rpcError(400, 'El nodo padre no existe en este material.');
      const invalid = parentError(template.levels, dto.kind, parent?.kind ?? null);
      if (invalid) throw rpcError(400, invalid);

      const siblings = await m.find(OutlineNode, { where: { materialId, kind: dto.kind } });
      const number = dto.number ?? (level.numbered ? siblings.reduce((max, n) => Math.max(max, n.number ?? 0), 0) + 1 : null);
      if (number !== null && siblings.some((n) => n.number === number)) {
        throw rpcError(409, `Ya existe ${named(level, number)}.`);
      }
      const position = number ?? siblings.length + 1;
      const slug = await freeSlug(m, materialId, dto.kind, nodeSlug(number, dto.title));
      const saved = await m.save(
        m.create(OutlineNode, { materialId, parentId: parent?.id ?? null, kind: dto.kind, number, title: dto.title, slug, position }),
      );
      return { id: saved.id, number: saved.number, slug: saved.slug };
    });
  }

  /** Cambia título, número o padre. El slug no cambia: es la identidad del nodo para la migración. */
  updateNode(ownerId: string, id: string, dto: UpdateNodeDto) {
    return this.dataSource.transaction(async (m) => {
      const { node, material } = await ownedNode(m, ownerId, id);
      const template = await templateOf(m, material);
      if (dto.title !== undefined) node.title = dto.title;
      if (dto.number !== undefined && dto.number !== node.number) {
        const clash = await m.findOne(OutlineNode, { where: { materialId: node.materialId, kind: node.kind, number: dto.number } });
        if (clash) throw rpcError(409, `Ya existe ${named(levelOf(template, node.kind), dto.number)}.`);
        node.number = dto.number;
        node.position = dto.number;
      }
      if (dto.parentId !== undefined) {
        const parent = dto.parentId ? await m.findOne(OutlineNode, { where: { id: dto.parentId, materialId: node.materialId } }) : null;
        if (dto.parentId && !parent) throw rpcError(400, 'El nodo padre no existe en este material.');
        // El padre siempre es de un nivel anterior: así no puede haber ciclos.
        const invalid = parentError(template.levels, node.kind, parent?.kind ?? null);
        if (invalid) throw rpcError(400, invalid);
        node.parentId = parent?.id ?? null;
      }
      await m.save(node);
      return { id: node.id };
    });
  }

  /**
   * Borra un nodo con todos sus descendientes. Se niega si alguno tiene recurso o síntesis:
   * ese contenido se perdería.
   */
  deleteNode(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const { node, material } = await ownedNode(m, ownerId, id);
      const all = await m.find(OutlineNode, { where: { materialId: material.id }, select: { id: true, parentId: true } });
      const affected = [node.id];
      for (let i = 0; i < affected.length; i++) {
        for (const n of all) if (n.parentId === affected[i]) affected.push(n.id);
      }
      const withSource = await m.count(Source, { where: { nodeId: In(affected) } });
      const withArtifact = await m.count(Artifact, { where: { nodeId: In(affected) } });
      if (withSource || withArtifact) {
        throw rpcError(
          409,
          affected.length > 1
            ? 'Hay nodos debajo con recurso o síntesis; muévelos o bórralos antes.'
            : 'El nodo tiene recurso o síntesis; no se puede borrar.',
        );
      }
      await m.delete(OutlineNode, { id: In(affected) });
      return { ok: true };
    });
  }
}

function detail(material: Material, notebook: Notebook, categorySlug: string | null, template: MaterialTemplate): MaterialDetail {
  const fields = Object.fromEntries(
    Object.entries(material.metadata).filter(
      (entry): entry is [string, string | number] =>
        !RESERVED_FIELD_KEYS.includes(entry[0]) && (typeof entry[1] === 'string' || typeof entry[1] === 'number'),
    ),
  );
  return {
    id: material.id,
    notebookId: notebook.id,
    notebookSlug: notebook.slug,
    notebookTitle: notebook.title,
    categorySlug,
    templateKey: template.key,
    code: material.code,
    title: material.title,
    shortTitle: material.shortTitle,
    status: material.status,
    startDate: material.startedAt,
    repoUrl: material.repoUrl,
    fields,
  };
}
