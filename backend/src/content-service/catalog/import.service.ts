import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import type {
  ImportCatalogDto,
  ImportCounts,
  ImportDocDto,
  ImportNotebookDto,
  ImportReport,
} from '../../contracts/catalog.contracts.js';
import type { ArtifactKind } from '../../contracts/content.contracts.js';
import { Artifact, Category, Material, type MaterialMetadata, Notebook, OutlineNode, Source } from '../entities.js';
import { createNotebookRow } from '../studio/notebook.service.js';
import { templateByKey } from '../studio/template.service.js';
import { importArtifactAction, isoDate, leadingNumber, sha256, stableJson, statusFromText, toRoadmapRow } from './catalog-rules.js';
import { cancelQueuedJob, enqueueSummary } from '../studio/queue.service.js';
import { roadmapEntries, writeRoadmapEntry } from './roadmap.service.js';

type Outcome = keyof ImportCounts;

const emptyReport = (): ImportReport => ({
  categories: { created: 0, updated: 0, unchanged: 0 },
  notebooks: { created: 0, updated: 0, unchanged: 0 },
  nodes: { created: 0, updated: 0, unchanged: 0 },
  sources: { created: 0, updated: 0, unchanged: 0 },
  artifacts: { created: 0, updated: 0, unchanged: 0 },
  roadmap: { created: 0, updated: 0, unchanged: 0 },
  warnings: [],
});

/** Copia en `target` los campos de `values` que cambian; devuelve si cambió alguno. */
const assignChanged = <T extends object>(target: T, values: Partial<T>): boolean => {
  let changed = false;
  for (const [key, value] of Object.entries(values) as [keyof T, T[keyof T]][]) {
    if (stableJson(target[key]) !== stableJson(value)) {
      target[key] = value;
      changed = true;
    }
  }
  return changed;
};

/**
 * Importa el contenido de los .md (lo que lee `aula migrar`). Cada curso es un material de la
 * plantilla `udemy`; si es nuevo, se crea con su propio cuaderno (fase 2.5, D8).
 *
 * Es idempotente: cada fila se busca por su clave natural (slug de categoría, código del
 * material, slug del nodo, ruta de origen del archivo) y solo se escribe si cambió. Un
 * artefacto que cambió no se pisa: se guarda una versión nueva y la anterior deja de ser
 * la vigente. Lo que está en la base y ya no viene en los .md se conserva.
 *
 * Cada llamada corre en una transacción: el script manda las categorías, luego un
 * cuaderno por llamada y al final el roadmap.
 */
@Injectable()
export class ImportService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  importCatalog(ownerId: string, dto: ImportCatalogDto): Promise<ImportReport> {
    return this.dataSource.transaction(async (m) => {
      const report = emptyReport();
      for (const category of dto.categories) {
        const existing = await m.findOne(Category, { where: { ownerId, slug: category.slug } });
        const target = existing ?? m.create(Category, { ownerId, slug: category.slug });
        const changed = assignChanged(target, { name: category.name, position: category.position });
        if (!existing || changed) await m.save(target);
        report.categories[!existing ? 'created' : changed ? 'updated' : 'unchanged']++;
      }
      for (const notebook of dto.notebooks) await this.importNotebook(m, ownerId, notebook, report);
      if (dto.roadmap.length > 0) await this.importRoadmap(m, ownerId, dto, report);
      return report;
    });
  }

  private async importNotebook(m: EntityManager, ownerId: string, dto: ImportNotebookDto, report: ImportReport) {
    const category = await m.findOne(Category, { where: { ownerId, slug: dto.categorySlug } });
    if (!category) {
      report.warnings.push(`${dto.code}: la categoría «${dto.categorySlug}» no existe; se omitió el curso.`);
      return;
    }

    // ── Material (y su cuaderno, si es nuevo) ──
    const existing = await m.findOne(Material, { where: { ownerId, code: dto.code } });
    let material: Material;
    if (existing) material = existing;
    else {
      const notebook = await createNotebookRow(m, ownerId, { title: dto.title, categoryId: category.id });
      material = m.create(Material, {
        ownerId,
        notebookId: notebook.id,
        templateId: (await templateByKey(m, ownerId, 'udemy')).id,
        code: dto.code,
        metadata: {},
        roadmapPosition: null,
        position: 0,
      });
    }
    // La categoría es del cuaderno: se sigue al índice solo si el cuaderno es solo de este curso.
    if (existing) {
      const siblings = await m.count(Material, { where: { notebookId: existing.notebookId } });
      const notebook = await m.findOneByOrFail(Notebook, { id: existing.notebookId });
      if (siblings === 1 && notebook.categoryId !== category.id) {
        notebook.categoryId = category.id;
        await m.save(notebook);
      }
    }
    const startedAt = isoDate(dto.startDate);
    const metadata: MaterialMetadata = { ...material.metadata, statusText: dto.status };
    if (startedAt === null && dto.startDate) metadata.startDateText = dto.startDate;
    else delete metadata.startDateText;
    const changed = assignChanged(material, {
      title: dto.title,
      status: statusFromText(dto.status, 'in_progress'),
      startedAt,
      repoUrl: dto.repoUrl ?? null,
      metadata,
    });
    if (!existing || changed) await m.save(material);
    report.notebooks[!existing ? 'created' : changed ? 'updated' : 'unchanged']++;

    // ── Estructura: secciones y capítulos ──
    const nodes = new Map<string, OutlineNode>(
      (await m.find(OutlineNode, { where: { materialId: material.id } })).map((n) => [`${n.kind}:${n.slug}`, n]),
    );
    const upsertNode = async (values: Pick<OutlineNode, 'kind' | 'slug' | 'number' | 'title' | 'position' | 'parentId'>) => {
      const key = `${values.kind}:${values.slug}`;
      const node = nodes.get(key);
      if (!node) {
        const created = await m.save(m.create(OutlineNode, { materialId: material.id, ...values }));
        nodes.set(key, created);
        report.nodes.created++;
        return created;
      }
      const nodeChanged = assignChanged(node, values);
      if (nodeChanged) await m.save(node);
      report.nodes[nodeChanged ? 'updated' : 'unchanged']++;
      return node;
    };

    const linked = new Set<string>();
    for (const section of dto.sections) {
      const number = leadingNumber(section.slug);
      const sectionNode = await upsertNode({
        kind: 'section',
        slug: section.slug,
        number,
        title: section.title,
        position: number ?? 0,
        parentId: null,
      });
      for (const chapter of section.chapters) {
        if (linked.has(chapter.slug)) {
          report.warnings.push(`${dto.code}: el capítulo «${chapter.slug}» aparece en más de una sección.`);
          continue;
        }
        linked.add(chapter.slug);
        await upsertNode({
          kind: 'chapter',
          slug: chapter.slug,
          number: chapter.number,
          title: chapter.title,
          position: chapter.number,
          parentId: sectionNode.id,
        });
      }
    }
    // Módulos y transcripciones sin enlace en una sección: capítulo suelto (sin sección).
    const chapterNode = async (doc: ImportDocDto) => {
      const node = nodes.get(`chapter:${doc.slug}`);
      if (node && linked.has(doc.slug)) return node;
      const number = leadingNumber(doc.slug);
      linked.add(doc.slug);
      return upsertNode({ kind: 'chapter', slug: doc.slug, number, title: doc.title, position: number ?? 0, parentId: null });
    };

    // ── Recursos: transcripciones crudas ──
    const summarized = new Set(dto.modules.map((d) => d.slug));
    const sourceBySlug = new Map<string, Source>();
    for (const doc of dto.transcripts) {
      const node = await chapterNode(doc);
      const checksum = sha256(doc.markdown);
      const existingSource = await m.findOne(Source, { where: { materialId: material.id, originPath: doc.originPath } });
      const source =
        existingSource ??
        m.create(Source, { materialId: material.id, originPath: doc.originPath, kind: 'transcript', channel: 'migration' });
      // Con síntesis ya escrita, la transcripción está procesada; si no, queda pendiente.
      const status = summarized.has(doc.slug) ? 'processed' : 'pending';
      const sourceChanged = assignChanged(source, {
        nodeId: node.id,
        title: doc.title,
        rawText: doc.markdown,
        checksum,
        // No pisa un estado posterior (aprobado, descartado) con el que trae la migración.
        ...(existingSource && !['pending', 'processed'].includes(existingSource.status) ? {} : { status }),
      });
      if (!existingSource || sourceChanged) await m.save(source);
      report.sources[!existingSource ? 'created' : sourceChanged ? 'updated' : 'unchanged']++;
      // Pendiente = con trabajo en cola. Si la síntesis ya llegó por archivos, el trabajo sobra.
      if (source.status === 'pending') await enqueueSummary(m, source);
      else if (source.status === 'processed') await cancelQueuedJob(m, source.id, 'La síntesis llegó por la migración de archivos');
      sourceBySlug.set(doc.slug, source);
    }

    // ── Artefactos: síntesis por capítulo, notas y ficha ──
    for (const doc of dto.modules) {
      const node = await chapterNode(doc);
      await this.upsertArtifact(m, report, material.id, 'summary', doc, node.id, sourceBySlug.get(doc.slug)?.id ?? null);
    }
    for (const doc of dto.notes) await this.upsertArtifact(m, report, material.id, 'note', doc, null, null);
    if (dto.readme) await this.upsertArtifact(m, report, material.id, 'overview', dto.readme, null, null);
  }

  /** Guarda el artefacto vigente; si el contenido cambió, crea una versión nueva (salvo D10-b). */
  private async upsertArtifact(
    m: EntityManager,
    report: ImportReport,
    materialId: string,
    kind: ArtifactKind,
    doc: ImportDocDto,
    nodeId: string | null,
    sourceId: string | null,
  ) {
    const checksum = sha256(doc.markdown);
    const current = await m.findOne(Artifact, {
      where: nodeId
        ? { materialId, kind, nodeId, isCurrent: true }
        : { materialId, kind, nodeId: IsNull(), slug: doc.slug, isCurrent: true },
    });
    const values = { slug: doc.slug, title: doc.title, originPath: doc.originPath, sourceId };
    const action = importArtifactAction(current, checksum);
    if (current && action === 'unchanged') {
      const outcome: Outcome = assignChanged(current, values) ? 'updated' : 'unchanged';
      if (outcome === 'updated') await m.save(current);
      report.artifacts[outcome]++;
      return;
    }
    if (current && action === 'keepAppVersion') {
      // D10-b: lo editado o procesado en la app manda sobre el .md.
      report.artifacts.unchanged++;
      report.warnings.push(
        `${doc.originPath ?? doc.slug}: el .md cambió, pero en la app hay una versión ${current.generatedBy === 'user' ? 'editada a mano' : current.generatedBy === 'original' ? 'con el texto original' : 'procesada'} (v${current.version}); se conservó la de la app.`,
      );
      return;
    }
    if (current) await m.update(Artifact, { id: current.id }, { isCurrent: false });
    await m.save(
      m.create(Artifact, {
        materialId,
        nodeId,
        kind,
        ...values,
        contentMd: doc.markdown,
        checksum,
        version: (current?.version ?? 0) + 1,
        isCurrent: true,
        // Lo escrito antes de la app ya fue revisado: se importa aprobado.
        reviewStatus: 'approved',
        generatedBy: 'migration',
      }),
    );
    report.artifacts[current ? 'updated' : 'created']++;
  }

  /** Filas del roadmap: se identifican por el curso enlazado (Avance) o por el nombre, como en el .md. */
  private async importRoadmap(m: EntityManager, ownerId: string, dto: ImportCatalogDto, report: ImportReport) {
    const courseIds = new Set(
      (await m.find(Material, { where: { ownerId }, select: { code: true } })).map((n) => n.code),
    );
    for (const [index, item] of dto.roadmap.entries()) {
      const row = toRoadmapRow(item);
      if (!row.title) continue;
      if (row.courseId && !courseIds.has(row.courseId)) {
        report.warnings.push(`Roadmap «${row.title}»: el curso «${row.courseId}» no existe; la fila queda sin enlace.`);
        row.courseId = '';
      }
      const entries = await roadmapEntries(m, ownerId);
      // La fila del curso enlazado es la misma aunque se haya renombrado en la web; si no, por título.
      const current =
        (row.courseId ? entries.find((e) => e.code === row.courseId) : undefined) ??
        entries.find((e) => e.metadata.roadmap && e.metadata.roadmap.title.trim().toLowerCase() === row.title.toLowerCase()) ??
        null;
      const position = index + 1;
      const { courseId, ...texts } = row;
      const unchanged =
        current !== null &&
        current.roadmapPosition === position &&
        stableJson(current.metadata.roadmap) === stableJson(texts) &&
        (current.code ?? '') === courseId;
      if (unchanged) {
        report.roadmap.unchanged++;
        continue;
      }
      const taken = courseId ? entries.find((e) => e.code === courseId && e.id !== current?.id) : undefined;
      if (taken) {
        report.warnings.push(`Roadmap «${row.title}»: el curso «${courseId}» ya tiene otra fila; esta queda sin enlace.`);
        row.courseId = '';
      }
      // Sin placement: una fila nueva va al cuaderno con su mismo título (o a uno nuevo) y una existente no se mueve.
      await writeRoadmapEntry(m, ownerId, row, position, current, entries, null);
      report.roadmap[current ? 'updated' : 'created']++;
    }
  }
}
