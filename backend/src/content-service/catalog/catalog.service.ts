import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import type {
  CatalogView,
  CourseView,
  NotebookView,
  RoadmapItemView,
  SectionView,
} from '../../contracts/catalog.contracts.js';
import type { MaterialStatus } from '../../contracts/content.contracts.js';
import { Artifact, Category, Material, type MaterialTemplate, Notebook, OutlineNode } from '../entities.js';
import { templateViews, visibleTemplates } from '../studio/template.service.js';
import { roadmapFieldValues } from '../studio/template-rules.js';
import { leadingNumber } from './catalog-rules.js';

const STATUS_TEXT: Record<MaterialStatus, string> = {
  planned: 'pendiente',
  in_progress: 'en curso',
  paused: 'pausado',
  completed: 'terminado',
  archived: 'archivado',
};

/**
 * Vista del catálogo: Categoría → Cuaderno → Material. Cada material conserva la forma del
 * «curso» de la fase 1 (secciones = nodos del primer nivel; módulos = síntesis), así sus
 * páginas no cambian. El orden final lo aplica el frontend.
 */
@Injectable()
export class CatalogService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getCatalog(ownerId: string): Promise<CatalogView> {
    const m = this.dataSource.manager;
    const categories = await m.find(Category, { where: { ownerId }, order: { slug: 'ASC' } });
    const notebooks = await m.find(Notebook, { where: { ownerId }, order: { position: 'ASC', title: 'ASC' } });
    const materials = await m.find(Material, { where: { ownerId }, order: { position: 'ASC', code: 'ASC' } });
    const templates = await visibleTemplates(m, ownerId);
    const ids = materials.map((x) => x.id);
    const nodes = ids.length ? await m.find(OutlineNode, { where: { materialId: In(ids) } }) : [];
    const artifacts = ids.length
      ? await m.find(Artifact, { where: { materialId: In(ids), isCurrent: true, kind: In(['summary', 'note', 'lab']) } })
      : [];

    const categorySlug = new Map(categories.map((c) => [c.id, c.slug]));
    const templateById = new Map(templates.map((t) => [t.id, t]));
    const views: NotebookView[] = notebooks.map((n) => ({
      id: n.id,
      slug: n.slug,
      title: n.title,
      description: n.description,
      categorySlug: n.categoryId ? (categorySlug.get(n.categoryId) ?? null) : null,
      materials: [],
      planned: [],
    }));
    const viewById = new Map(views.map((v) => [v.id, v]));
    for (const material of materials) {
      const notebook = viewById.get(material.notebookId);
      const template = templateById.get(material.templateId);
      if (!notebook || !template) continue;
      if (material.code !== null) {
        notebook.materials.push(courseView(material, notebook, template, nodes, artifacts));
      }
    }
    // Planificados (sin código), en el orden del roadmap.
    for (const material of [...materials].sort((a, b) => (a.roadmapPosition ?? 1e9) - (b.roadmapPosition ?? 1e9))) {
      const notebook = viewById.get(material.notebookId);
      const template = templateById.get(material.templateId);
      if (material.code !== null || !notebook || !template) continue;
      notebook.planned.push({
        id: material.id,
        title: material.title,
        shortTitle: material.metadata.roadmap?.shortTitle || material.shortTitle || '',
        templateKey: template.key,
        url: material.metadata.roadmap?.url || null,
        priority: material.metadata.roadmap?.priority ?? '',
      });
    }

    const codeById = new Map(materials.map((x) => [x.id, x.code]));
    const roadmap: RoadmapItemView[] = materials
      .filter((x) => x.roadmapPosition !== null && x.metadata.roadmap)
      .sort((a, b) => (a.roadmapPosition ?? 0) - (b.roadmapPosition ?? 0))
      .map((x) => {
        const row = x.metadata.roadmap!;
        return {
          id: x.id,
          title: row.title,
          shortTitle: row.shortTitle,
          author: row.author,
          url: row.url || null,
          category: row.category,
          priority: row.priority,
          status: row.status,
          courseId: codeById.get(x.id) ?? '',
          note: row.note,
          templateKey: templateById.get(x.templateId)?.key ?? '',
          notebookId: x.notebookId,
          notebookSlug: viewById.get(x.notebookId)?.slug ?? '',
          notebookTitle: viewById.get(x.notebookId)?.title ?? '',
        };
      });

    return {
      categories: categories.map((c) => ({ slug: c.slug, name: c.name })),
      notebooks: views,
      templates: await templateViews(m, ownerId, templates),
      roadmap,
    };
  }
}

function courseView(
  material: Material,
  notebook: NotebookView,
  template: MaterialTemplate,
  nodes: OutlineNode[],
  artifacts: Artifact[],
): CourseView {
  const own = nodes.filter((n) => n.materialId === material.id);
  const [top, child] = template.levels.map((l) => l.kind);
  const sections: SectionView[] = own
    .filter((n) => n.kind === top && n.parentId === null)
    .map((section) => ({
      slug: section.slug ?? '',
      number: section.number,
      title: section.title,
      chapters: own
        .filter((n) => n.kind === child && n.parentId === section.id)
        .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
        .map((ch) => ({ number: ch.number ?? 0, title: ch.title, moduleSlug: ch.slug ?? '' })),
    }));
  // Síntesis: una por capítulo. Notas y laboratorios: solo los del material (sin nodo); las de cada capítulo
  // (D10-a) se piden con el detalle del capítulo y no son «Recursos» del curso.
  const docs = (kind: 'summary' | 'note' | 'lab') =>
    artifacts
      .filter((a) => a.materialId === material.id && a.kind === kind && (kind === 'summary' || a.nodeId === null))
      .map((a) => {
        const slug = a.slug ?? '';
        return { slug, number: leadingNumber(slug), title: a.title, markdown: a.contentMd ?? '', nodeId: a.nodeId };
      });

  const withText = new Set(artifacts.filter((a) => a.kind === 'summary').map((a) => a.nodeId));
  const textKinds = new Set(template.levels.filter((l) => l.sources?.length).map((l) => l.kind));
  const blanks = own.flatMap((n) =>
    textKinds.has(n.kind) && n.slug && !withText.has(n.id) ? [{ slug: n.slug, number: n.number, title: n.title, nodeId: n.id }] : [],
  );

  return {
    id: material.code ?? '',
    materialId: material.id,
    notebookId: notebook.id,
    notebookSlug: notebook.slug,
    platformSlug: template.key,
    categorySlug: notebook.categorySlug ?? '',
    title: material.title,
    status: material.metadata.statusText ?? STATUS_TEXT[material.status],
    startDate: material.startedAt ?? material.metadata.startDateText ?? '',
    repoUrl: material.repoUrl,
    fields: fieldViews(material, template),
    sections,
    modules: docs('summary'),
    blanks,
    notes: docs('note'),
    labs: docs('lab'),
  };
}

/** Campos de la plantilla con valor. Si falta la URL o el autor, se usan los del roadmap. */
function fieldViews(material: Material, template: MaterialTemplate) {
  const values = { ...material.metadata, ...roadmapFieldValues(template.fields, material.metadata, material.metadata.roadmap) };
  return template.fields
    .map((f) => ({ label: f.label, type: f.type, value: values[f.key] == null ? '' : String(values[f.key]) }))
    .filter((f) => f.value !== '');
}
