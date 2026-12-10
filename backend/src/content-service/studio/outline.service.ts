import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull, Like } from 'typeorm';
import type {
  ChapterRow,
  CreateCategoryDto,
  CreateNodeDto,
  CreateNotebookDto,
  NotebookDetail,
  OutlineImportResult,
  OutlineView,
  UpdateNodeDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Artifact, Category, Notebook, type NotebookMetadata, OutlineNode, ProcessingJob, Source } from '../entities.js';
import { ownedNode, ownedNotebook } from './ownership.js';
import { nodeSlug, parseTemario, slugify } from './text-rules.js';

const byNumber = (a: OutlineNode, b: OutlineNode) =>
  (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) || a.position - b.position;

/** Primer slug libre del cuaderno para ese tipo de nodo: `08-x`, `08-x-2`, ... */
async function freeSlug(m: EntityManager, notebookId: string, kind: OutlineNode['kind'], base: string) {
  const taken = new Set(
    (await m.find(OutlineNode, { where: { notebookId, kind, slug: Like(`${base}%`) }, select: { slug: true } })).map(
      (n) => n.slug,
    ),
  );
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

const detail = (notebook: Notebook, categorySlug: string | null): NotebookDetail => ({
  id: notebook.id,
  code: notebook.code,
  title: notebook.title,
  shortTitle: notebook.shortTitle,
  status: notebook.status,
  categorySlug,
  startDate: notebook.startedAt,
  repoUrl: notebook.repoUrl,
  courseUrl: typeof notebook.metadata.courseUrl === 'string' ? notebook.metadata.courseUrl : null,
});

/** Cuadernos, categorías y estructura (secciones y capítulos) armados desde la web. */
@Injectable()
export class OutlineService {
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

  /** Curso nuevo de Udemy con código `UD-NNN-<nombre-corto>`, como los que creaba el script de las notas. */
  createNotebook(ownerId: string, dto: CreateNotebookDto) {
    return this.dataSource.transaction(async (m) => {
      const category = await this.category(m, ownerId, dto.categorySlug);
      const codes = await m.find(Notebook, { where: { ownerId, code: Like('UD-%') }, select: { code: true } });
      const next = codes.reduce((max, n) => Math.max(max, Number(/^UD-(\d+)-/.exec(n.code ?? '')?.[1] ?? 0)), 0) + 1;
      const metadata: NotebookMetadata = dto.courseUrl ? { courseUrl: dto.courseUrl } : {};
      const saved = await m.save(
        m.create(Notebook, {
          ownerId,
          categoryId: category.id,
          code: `UD-${String(next).padStart(3, '0')}-${slugify(dto.shortName)}`,
          type: 'udemy',
          title: dto.title,
          shortTitle: null,
          status: dto.status ?? 'in_progress',
          startedAt: dto.startDate ?? null,
          repoUrl: dto.repoUrl ?? null,
          metadata,
          roadmapPosition: null,
        }),
      );
      return { id: saved.id, code: saved.code };
    });
  }

  updateNotebook(ownerId: string, id: string, dto: UpdateNotebookDto) {
    return this.dataSource.transaction(async (m) => {
      const notebook = await ownedNotebook(m, ownerId, id);
      if (notebook.code === null) throw rpcError(400, 'Este cuaderno solo existe en el roadmap: edítalo desde ahí.');
      const metadata: NotebookMetadata = { ...notebook.metadata };
      if (dto.title !== undefined) notebook.title = dto.title;
      if (dto.shortTitle !== undefined) notebook.shortTitle = dto.shortTitle;
      if (dto.categorySlug !== undefined) notebook.categoryId = (await this.category(m, ownerId, dto.categorySlug)).id;
      if (dto.status !== undefined) {
        notebook.status = dto.status;
        delete metadata.statusText; // el texto del _index.md ya no corresponde
      }
      if (dto.startDate !== undefined) {
        notebook.startedAt = dto.startDate;
        delete metadata.startDateText;
      }
      if (dto.repoUrl !== undefined) notebook.repoUrl = dto.repoUrl;
      if (dto.courseUrl !== undefined) {
        if (dto.courseUrl) metadata.courseUrl = dto.courseUrl;
        else delete metadata.courseUrl;
      }
      notebook.metadata = metadata;
      await m.save(notebook);
      return { id: notebook.id, code: notebook.code };
    });
  }

  /** Borra el cuaderno con toda su estructura, recursos, artefactos y trabajos (cascada en la base). */
  deleteNotebook(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const notebook = await ownedNotebook(m, ownerId, id);
      await m.delete(Notebook, { id: notebook.id });
      return { ok: true };
    });
  }

  async getOutline(ownerId: string, notebookId: string): Promise<OutlineView> {
    const m = this.dataSource.manager;
    const notebook = await ownedNotebook(m, ownerId, notebookId);
    const category = notebook.categoryId ? await m.findOne(Category, { where: { id: notebook.categoryId } }) : null;
    const nodes = (await m.find(OutlineNode, { where: { notebookId } })).sort(byNumber);
    const sources = await m.find(Source, { where: { notebookId, kind: 'transcript' }, order: { createdAt: 'ASC' } });
    const summaries = await m.find(Artifact, {
      where: { notebookId, kind: 'summary', isCurrent: true },
      select: { nodeId: true, reviewStatus: true },
    });
    const jobs = sources.length
      ? await m.find(ProcessingJob, { where: { sourceId: In(sources.map((s) => s.id)) }, order: { createdAt: 'DESC' } })
      : [];

    const sourceByNode = new Map<string, Source>();
    for (const s of sources) if (s.nodeId && !sourceByNode.has(s.nodeId)) sourceByNode.set(s.nodeId, s);
    const jobBySource = new Map<string, ProcessingJob>();
    for (const j of jobs) if (j.sourceId && !jobBySource.has(j.sourceId)) jobBySource.set(j.sourceId, j);
    const summarized = new Set(summaries.filter((a) => a.reviewStatus !== 'discarded').map((a) => a.nodeId));

    const row = (node: OutlineNode): ChapterRow => {
      const source = sourceByNode.get(node.id);
      const job = source ? jobBySource.get(source.id) : undefined;
      return {
        id: node.id,
        number: node.number,
        title: node.title,
        slug: node.slug,
        hasSummary: summarized.has(node.id),
        source: source
          ? {
              id: source.id,
              status: source.status,
              statusReason: source.statusReason,
              chars: source.rawText?.length ?? 0,
              updatedAt: source.updatedAt.toISOString(),
            }
          : null,
        job: job ? { id: job.id, status: job.status, error: job.error } : null,
      };
    };
    const chapters = nodes.filter((n) => n.kind === 'chapter');
    return {
      notebook: detail(notebook, category?.slug ?? null),
      sections: nodes
        .filter((n) => n.kind === 'section')
        .map((s) => ({
          id: s.id,
          number: s.number,
          title: s.title,
          slug: s.slug,
          chapters: chapters.filter((c) => c.parentId === s.id).map(row),
        })),
      looseChapters: chapters.filter((c) => c.parentId === null).map(row),
    };
  }

  /**
   * Arma la estructura desde el temario pegado. Se combina con lo que ya existe: una sección
   * o un capítulo con el mismo número no se duplica ni se renombra.
   */
  importOutline(ownerId: string, notebookId: string, text: string, dryRun: boolean): Promise<OutlineImportResult> {
    return this.dataSource.transaction(async (m) => {
      await ownedNotebook(m, ownerId, notebookId);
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
        result.warnings.push(`${temario.orphanChapters.length} capítulo(s) antes de la primera sección quedan sin sección.`);
        result.parsed = [{ number: 0, title: '(sin sección)', chapters: temario.orphanChapters }, ...temario.sections];
      }
      const numbers = [...temario.orphanChapters, ...temario.sections.flatMap((s) => s.chapters)].map((c) => c.number);
      const repeated = [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))];
      if (repeated.length) result.warnings.push(`Números de capítulo repetidos en el texto: ${repeated.join(', ')}. Se usa el primero.`);

      const nodes = await m.find(OutlineNode, { where: { notebookId } });
      const sectionByNumber = new Map(nodes.filter((n) => n.kind === 'section').map((n) => [n.number, n]));
      const chapterByNumber = new Map(nodes.filter((n) => n.kind === 'chapter').map((n) => [n.number, n]));

      const ensureChapter = async (number: number, title: string, parentId: string | null) => {
        const existing = chapterByNumber.get(number);
        if (existing) {
          result.chapters.existing++;
          if (!dryRun && existing.parentId === null && parentId) await m.update(OutlineNode, { id: existing.id }, { parentId });
          return;
        }
        result.chapters.created++;
        const placeholder = { number } as OutlineNode;
        chapterByNumber.set(number, placeholder);
        if (dryRun) return;
        const slug = await freeSlug(m, notebookId, 'chapter', nodeSlug(number, title));
        chapterByNumber.set(
          number,
          await m.save(m.create(OutlineNode, { notebookId, parentId, kind: 'chapter', number, title, slug, position: number })),
        );
      };

      for (const chapter of temario.orphanChapters) await ensureChapter(chapter.number, chapter.title, null);
      for (const section of temario.sections) {
        let sectionNode = sectionByNumber.get(section.number);
        if (sectionNode) result.sections.existing++;
        else {
          result.sections.created++;
          if (!dryRun) {
            const slug = await freeSlug(m, notebookId, 'section', nodeSlug(section.number, section.title));
            sectionNode = await m.save(
              m.create(OutlineNode, {
                notebookId,
                parentId: null,
                kind: 'section',
                number: section.number,
                title: section.title,
                slug,
                position: section.number,
              }),
            );
            sectionByNumber.set(section.number, sectionNode);
          }
        }
        for (const chapter of section.chapters) await ensureChapter(chapter.number, chapter.title, sectionNode?.id ?? null);
      }
      return result;
    });
  }

  createNode(ownerId: string, notebookId: string, dto: CreateNodeDto) {
    return this.dataSource.transaction(async (m) => {
      await ownedNotebook(m, ownerId, notebookId);
      const siblings = await m.find(OutlineNode, { where: { notebookId, kind: dto.kind } });
      const number = dto.number ?? siblings.reduce((max, n) => Math.max(max, n.number ?? 0), 0) + 1;
      if (siblings.some((n) => n.number === number)) {
        throw rpcError(409, `Ya existe ${dto.kind === 'section' ? 'la sección' : 'el capítulo'} ${number}.`);
      }
      const parentId = dto.kind === 'chapter' ? await this.parentSection(m, notebookId, dto.parentId ?? null) : null;
      const slug = await freeSlug(m, notebookId, dto.kind, nodeSlug(number, dto.title));
      const saved = await m.save(
        m.create(OutlineNode, { notebookId, parentId, kind: dto.kind, number, title: dto.title, slug, position: number }),
      );
      return { id: saved.id, number: saved.number, slug: saved.slug };
    });
  }

  /** Cambia título, número o sección. El slug no cambia: es la identidad del nodo para la migración. */
  updateNode(ownerId: string, id: string, dto: UpdateNodeDto) {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, id);
      if (dto.title !== undefined) node.title = dto.title;
      if (dto.number !== undefined && dto.number !== node.number) {
        const clash = await m.findOne(OutlineNode, { where: { notebookId: node.notebookId, kind: node.kind, number: dto.number } });
        if (clash) throw rpcError(409, `Ya existe ${node.kind === 'section' ? 'la sección' : 'el capítulo'} ${dto.number}.`);
        node.number = dto.number;
        node.position = dto.number;
      }
      if (dto.parentId !== undefined) {
        if (node.kind !== 'chapter') throw rpcError(400, 'Solo un capítulo cambia de sección.');
        node.parentId = await this.parentSection(m, node.notebookId, dto.parentId);
      }
      await m.save(node);
      return { id: node.id };
    });
  }

  /**
   * Borra una sección (con sus capítulos) o un capítulo. Se niega si algo tiene transcripción o
   * síntesis: ese contenido se perdería.
   */
  deleteNode(ownerId: string, id: string) {
    return this.dataSource.transaction(async (m) => {
      const { node } = await ownedNode(m, ownerId, id);
      const affected = node.kind === 'section' ? [node.id, ...(await m.find(OutlineNode, { where: { parentId: node.id } })).map((n) => n.id)] : [node.id];
      const withSource = await m.count(Source, { where: { nodeId: In(affected) } });
      const withArtifact = await m.count(Artifact, { where: { nodeId: In(affected) } });
      if (withSource || withArtifact) {
        throw rpcError(
          409,
          node.kind === 'section'
            ? 'La sección tiene capítulos con transcripción o síntesis; muévelos o bórralos antes.'
            : 'El capítulo tiene transcripción o síntesis; no se puede borrar.',
        );
      }
      await m.delete(OutlineNode, { id: In(affected) });
      return { ok: true };
    });
  }

  private async category(m: EntityManager, ownerId: string, slug: string) {
    const category = await m.findOne(Category, { where: { ownerId, slug } });
    if (!category) throw rpcError(400, `La categoría «${slug}» no existe.`);
    return category;
  }

  private async parentSection(m: EntityManager, notebookId: string, parentId: string | null): Promise<string | null> {
    if (parentId === null) return null;
    const parent = await m.findOne(OutlineNode, { where: { id: parentId, notebookId, kind: 'section', parentId: IsNull() } });
    if (!parent) throw rpcError(400, 'La sección elegida no existe en este cuaderno.');
    return parent.id;
  }
}
