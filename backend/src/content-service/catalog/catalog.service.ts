import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import type {
  CatalogView,
  CategoryView,
  CourseView,
  RoadmapItemView,
  SectionView,
} from '../../contracts/catalog.contracts.js';
import type { NotebookStatus } from '../../contracts/content.contracts.js';
import { Artifact, Category, Notebook, OutlineNode } from '../entities.js';
import { leadingNumber } from './catalog-rules.js';

const STATUS_TEXT: Record<NotebookStatus, string> = {
  planned: 'pendiente',
  in_progress: 'en curso',
  paused: 'pausado',
  completed: 'terminado',
  archived: 'archivado',
};

/** Por ahora hay una sola plataforma: los cuadernos de cursos de Udemy. */
const PLATFORM = { slug: 'udemy', name: 'Udemy' };

/**
 * Vista de compatibilidad: arma, desde las tablas de cuadernos, el mismo catálogo
 * Plataforma → Categoría → Curso que antes armaba el frontend con los .md.
 * El orden final lo aplica el frontend, con las mismas reglas de siempre.
 */
@Injectable()
export class CatalogService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getCatalog(ownerId: string): Promise<CatalogView> {
    const m = this.dataSource.manager;
    const categories = await m.find(Category, { where: { ownerId }, order: { slug: 'ASC' } });
    const notebooks = await m.find(Notebook, { where: { ownerId }, order: { code: 'ASC' } });
    const ids = notebooks.map((n) => n.id);
    const nodes = ids.length ? await m.find(OutlineNode, { where: { notebookId: In(ids) } }) : [];
    const artifacts = ids.length
      ? await m.find(Artifact, { where: { notebookId: In(ids), isCurrent: true, kind: In(['summary', 'note']) } })
      : [];

    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const views = new Map<string, CategoryView>(
      categories.map((c) => [c.id, { slug: c.slug, platformSlug: PLATFORM.slug, name: c.name, courses: [] }]),
    );

    for (const notebook of notebooks) {
      if (notebook.code === null || notebook.categoryId === null) continue; // solo roadmap
      const category = categoryById.get(notebook.categoryId);
      const view = views.get(notebook.categoryId);
      if (!category || !view) continue;
      view.courses.push(this.courseView(notebook, category.slug, nodes, artifacts));
    }

    const codeById = new Map(notebooks.map((n) => [n.id, n.code]));
    const roadmap: RoadmapItemView[] = notebooks
      .filter((n) => n.roadmapPosition !== null && n.metadata.roadmap)
      .sort((a, b) => (a.roadmapPosition ?? 0) - (b.roadmapPosition ?? 0))
      .map((n) => {
        const row = n.metadata.roadmap!;
        return {
          id: n.id,
          title: row.title,
          shortTitle: row.shortTitle,
          author: row.author,
          url: row.url || null,
          category: row.category,
          priority: row.priority,
          status: row.status,
          courseId: codeById.get(n.id) ?? '',
          note: row.note,
        };
      });

    return { platforms: [{ ...PLATFORM, categories: [...views.values()], roadmap }] };
  }

  private courseView(notebook: Notebook, categorySlug: string, nodes: OutlineNode[], artifacts: Artifact[]): CourseView {
    const own = nodes.filter((n) => n.notebookId === notebook.id);
    const sections: SectionView[] = own
      .filter((n) => n.kind === 'section')
      .map((section) => ({
        slug: section.slug ?? '',
        number: section.number,
        title: section.title,
        chapters: own
          .filter((n) => n.kind === 'chapter' && n.parentId === section.id)
          .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
          .map((ch) => ({ number: ch.number ?? 0, title: ch.title, moduleSlug: ch.slug ?? '' })),
      }));
    const docs = (kind: 'summary' | 'note') =>
      artifacts
        .filter((a) => a.notebookId === notebook.id && a.kind === kind)
        .map((a) => {
          const slug = a.slug ?? '';
          return { slug, number: leadingNumber(slug), title: a.title, markdown: a.contentMd ?? '' };
        });

    return {
      id: notebook.code ?? '',
      notebookId: notebook.id,
      platformSlug: PLATFORM.slug,
      categorySlug,
      title: notebook.title,
      status: notebook.metadata.statusText ?? STATUS_TEXT[notebook.status],
      startDate: notebook.startedAt ?? notebook.metadata.startDateText ?? '',
      repoUrl: notebook.repoUrl,
      sections,
      modules: docs('summary'),
      notes: docs('note'),
    };
  }
}
