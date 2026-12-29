import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import { TEXT_KINDS, TEXT_TASKS, type TextKind } from '../../contracts/content.contracts.js';
import {
  type ChapterTextsView,
  type ComparisonView,
  type RequestTextDto,
  type SaveComparisonDto,
  TEXT_BASES,
  type TextBase,
  type TextJobView,
} from '../../contracts/studio.contracts.js';
import { rpcError } from '../catalog/catalog-rules.js';
import { Artifact, Material, OutlineNode, ProcessingJob, Source } from '../entities.js';
import { releaseExpiredJobs } from '../processing/processing.service.js';
import { artifactView, ChapterService } from './chapter.service.js';
import { hasPageMarks, originalToMarkdown } from './original-rules.js';
import { ownedNode, templateOf } from './ownership.js';
import {
  alignByShape,
  composeTranslation,
  joinBlocks,
  looksSpanish,
  realign,
  type Row,
  rowsFit,
  rowTexts,
  splitBlocks,
  translationJson,
  type TranslationJson,
} from './translation-rules.js';

const ACTIVE = In(['queued', 'claimed']);
const TASKS = Object.values(TEXT_TASKS);
/** Bajo esto, el texto del capítulo es una síntesis del original, no el capítulo. */
const FULL_TEXT_RATIO = 0.5;
/** Con menos párrafos iguales que esto, el texto del capítulo ya es otro: se compara con la versión traducida. */
const SAME_TEXT_RATIO = 0.5;

/**
 * Los textos que Claude Code hace del texto del capítulo, a pedido (D15): texto formateado,
 * traducción, síntesis y resumen. Cada uno es un artefacto con su historial y no toca el texto del capítulo. La
 * traducción se compara y se edita párrafo a párrafo con su original.
 */
@Injectable()
export class TextService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly chapters: ChapterService,
  ) {}

  async texts(ownerId: string, nodeId: string): Promise<ChapterTextsView> {
    return this.dataSource.transaction(async (m) => {
      await releaseExpiredJobs(m);
      const { node, material } = await ownedNode(m, ownerId, nodeId);
      const bases = await basesOf(m, node, material);
      const artifacts = await m.find(Artifact, { where: { nodeId: node.id, kind: In([...TEXT_KINDS]) }, order: { version: 'DESC' } });
      const jobs = await m.find(ProcessingJob, { where: { nodeId: node.id, task: In(TASKS) }, order: { createdAt: 'DESC' } });

      const textOf = (kind: TextKind) => {
        const partial = artifacts.find((a) => a.kind === kind && a.isCurrent && translationJson(a.contentJson)?.segments);
        // Una traducción a medias no se muestra: sigue a la vista la anterior, si la hay.
        const shown = partial
          ? artifacts.find((a) => a.kind === kind && a.version < partial.version && a.reviewStatus !== 'discarded')
          : artifacts.find((a) => a.kind === kind && a.isCurrent);
        const job = jobs.find((j) => j.task === TEXT_TASKS[kind]);
        return { text: artifactView(shown), job: job && job.status !== 'completed' && job.status !== 'cancelled' ? jobView(job) : null };
      };
      const texts = { formatted_text: textOf('formatted_text'), translation: textOf('translation'), synthesis: textOf('synthesis'), digest: textOf('digest') };
      return {
        materialCode: material.code,
        bases: { text: bases.text && baseView(bases.text.contentMd), formatted: bases.formatted && baseView(bases.formatted.contentMd), original: bases.original && baseView(bases.original.contentMd) },
        suggested: { formatted_text: suggestBase('formatted_text', bases), translation: suggestBase('translation', bases), synthesis: suggestBase('synthesis', bases), digest: suggestBase('digest', bases) },
        texts,
        comparable: texts.translation.text ? 'translation' : isOldTranslation(bases) ? 'text' : null,
      };
    });
  }

  /** Pone en la cola el texto formateado, la traducción, la síntesis o el resumen. Una por tipo y capítulo a la vez. */
  request(ownerId: string, nodeId: string, kind: TextKind, dto: RequestTextDto): Promise<{ jobId: string }> {
    return this.dataSource.transaction(async (m) => {
      const { node, material } = await ownedNode(m, ownerId, nodeId);
      // Sin recurso en el trabajo no actúa el índice único: se bloquea el nodo.
      await m.findOne(OutlineNode, { where: { id: node.id }, lock: { mode: 'pessimistic_write' } });
      const task = TEXT_TASKS[kind];
      if (await m.exists(ProcessingJob, { where: { nodeId: node.id, task, status: ACTIVE } })) {
        throw rpcError(409, 'Ese texto ya está en la cola para este capítulo.');
      }
      if (kind === 'formatted_text' && dto.from === 'formatted') throw rpcError(400, 'El texto formateado se hace desde el texto del capítulo o el original.');
      const bases = await basesOf(m, node, material);
      const from = dto.from ?? suggestBase(kind, bases);
      const base = from && bases[from];
      if (!from || !base) {
        throw rpcError(409, MISSING_BASE[from ?? 'text']);
      }
      const job = await m.save(
        m.create(ProcessingJob, {
          materialId: material.id,
          // Igual que las preguntas desde el texto escrito (D14): no toca el estado del recurso.
          sourceId: null,
          nodeId: node.id,
          task,
          processor: 'claude_code',
          status: 'queued',
          payload: from === 'original' ? { from, sourceId: base.id } : { from, artifactId: base.id },
        }),
      );
      return { jobId: job.id };
    });
  }

  async comparison(ownerId: string, nodeId: string): Promise<ComparisonView> {
    const c = await this.compare(ownerId, nodeId);
    const { contentMd: _text, ...translation } = artifactView(c.translation)!;
    return {
      base: { kind: c.baseKind, id: c.baseId, version: c.baseVersion, editable: c.editable, notice: c.notice },
      translation: { kind: c.translation.kind as 'translation' | 'summary', ...translation },
      exact: c.exact,
      rows: rowTexts(c.rows, c.baseBlocks, c.translationBlocks).map((r, i) => ({ ...r, baseChanged: c.changed[i] ?? false })),
    };
  }

  /**
   * Guarda lo editado en la comparación: una versión nueva de cada lado que cambió. Primero el
   * original; si lo segundo fallara, al volver a abrir se calza con él.
   */
  async saveComparison(ownerId: string, nodeId: string, dto: SaveComparisonDto): Promise<{ baseVersion: number | null; translationVersion: number }> {
    const c = await this.compare(ownerId, nodeId);
    if (c.translation.id !== dto.translationId || c.baseId !== dto.baseId) {
      throw rpcError(409, 'El original o la traducción cambiaron mientras los editabas. Recarga la página: tus cambios quedan en este navegador.');
    }
    const base = dto.rows.map((r) => splitBlocks(r.base));
    const translation = dto.rows.map((r) => splitBlocks(r.translation));
    const rows = dto.rows.map((_, i): Row => [base[i].length, translation[i].length]).filter(([b, t]) => b + t > 0);
    const baseMd = joinBlocks(base.flat());
    const translationMd = joinBlocks(translation.flat());
    if (!baseMd || !translationMd) throw rpcError(400, 'Ninguno de los dos textos puede quedar vacío.');

    let baseId = c.baseId;
    let baseVersion = c.baseVersion;
    if (baseMd !== joinBlocks(c.baseBlocks)) {
      if (!c.editable) throw rpcError(409, 'Este original es de solo lectura.');
      const saved = await this.chapters.saveArtifact(ownerId, nodeId, c.baseKind === 'formatted' ? 'formatted_text' : 'summary', baseMd);
      [baseId, baseVersion] = [saved.id, saved.version];
    }
    const json: TranslationJson | null =
      c.translation.kind === 'translation'
        ? { base: c.baseKind === 'original' ? { from: 'original', sourceId: baseId } : { from: c.baseKind, artifactId: baseId }, rows }
        : null;
    if (translationMd !== joinBlocks(c.translationBlocks)) {
      const saved = await this.chapters.saveArtifact(ownerId, nodeId, c.translation.kind as 'translation' | 'summary', translationMd, json ?? undefined);
      return { baseVersion, translationVersion: saved.version };
    }
    // La traducción no cambió de texto: solo con qué párrafos calza.
    if (json) await this.dataSource.manager.update(Artifact, { id: c.translation.id }, { contentJson: json as object });
    return { baseVersion, translationVersion: c.translation.version };
  }

  private async compare(ownerId: string, nodeId: string) {
    const m = this.dataSource.manager;
    const { node, material } = await ownedNode(m, ownerId, nodeId);
    const bases = await basesOf(m, node, material);
    const current = await m.findOne(Artifact, { where: { nodeId: node.id, kind: 'translation', isCurrent: true } });
    const json = translationJson(current?.contentJson);
    if (current && json?.segments) throw rpcError(409, 'La traducción se está haciendo: podrás compararla cuando termine.');

    if (current) {
      const translationBlocks = splitBlocks(current.contentMd ?? '');
      const common = { translation: current, translationBlocks };
      const fit = (blocks: string[]) => {
        const exact = json?.rows !== undefined && rowsFit(json.rows, blocks, translationBlocks);
        return { baseBlocks: blocks, exact, rows: exact ? json!.rows! : alignByShape(blocks, translationBlocks), changed: [] as boolean[] };
      };
      if (json?.base.from === 'original' && bases.original) {
        return { ...common, ...fit(splitBlocks(bases.original.contentMd)), baseKind: 'original' as const, baseId: bases.original.id, baseVersion: null, editable: false, notice: null };
      }
      const used = json?.base.artifactId ? await m.findOne(Artifact, { where: { id: json.base.artifactId, nodeId: node.id } }) : null;
      if (used) {
        const before = fit(splitBlocks(used.contentMd ?? ''));
        // La versión vigente del texto del que salió: el del capítulo o el formateado.
        const baseKind = json?.base.from === 'formatted' ? ('formatted' as const) : ('text' as const);
        const text = bases[baseKind];
        const blocks = text ? splitBlocks(text.contentMd) : [];
        const next = text ? realign(before.rows, 0, before.baseBlocks, blocks) : null;
        if (text && next && next.kept >= SAME_TEXT_RATIO) {
          const notice = next.changed.some(Boolean) ? ('changed' as const) : null;
          return { ...common, exact: before.exact, baseBlocks: blocks, rows: next.rows, changed: next.changed, baseKind, baseId: text.id, baseVersion: text.version, editable: true, notice };
        }
        return { ...common, ...before, baseKind, baseId: used.id, baseVersion: used.version, editable: false, notice: 'old_version' as const };
      }
    }
    // Un capítulo traducido antes de D15: su texto es la traducción del PDF.
    if (bases.text && bases.original && isOldTranslation(bases)) {
      const translation = await m.findOneByOrFail(Artifact, { id: bases.text.id });
      const translationBlocks = splitBlocks(translation.contentMd ?? '');
      const baseBlocks = splitBlocks(bases.original.contentMd);
      return {
        translation, translationBlocks, baseBlocks, exact: false, rows: alignByShape(baseBlocks, translationBlocks), changed: [] as boolean[],
        baseKind: 'original' as const, baseId: bases.original.id, baseVersion: null, editable: false, notice: null,
      };
    }
    throw rpcError(404, 'Este capítulo todavía no tiene una traducción para comparar.');
  }
}

interface Base {
  id: string;
  version: number | null;
  contentMd: string;
}
export type Bases = Record<TextBase, Base | null>;

const MISSING_BASE: Record<TextBase, string> = {
  text: 'Primero escribe el texto del capítulo (o aprueba su borrador).',
  formatted: 'Primero pide el texto formateado (o aprueba su borrador).',
  original: 'Este capítulo no tiene un texto original cargado.',
};

/** Con qué se puede pedir un texto: el del capítulo y el formateado (aprobados), y el original cargado o extraído del PDF. */
async function basesOf(m: EntityManager, node: OutlineNode, material: Material): Promise<Bases> {
  const approved = await m.find(Artifact, { where: { nodeId: node.id, kind: In(['summary', 'formatted_text']), isCurrent: true, reviewStatus: 'approved' } });
  const artifactBase = (kind: 'summary' | 'formatted_text'): Base | null => {
    const found = approved.find((a) => a.kind === kind);
    return found?.contentMd?.trim() ? { id: found.id, version: found.version, contentMd: found.contentMd } : null;
  };
  const source = await m.findOne(Source, { where: { nodeId: node.id, kind: In(['transcript', 'markdown', 'text']) }, order: { createdAt: 'ASC' } });
  return {
    text: artifactBase('summary'),
    formatted: artifactBase('formatted_text'),
    original: source?.rawText?.trim() ? { id: source.id, version: null, contentMd: await originalText(m, source, node, material) } : null,
  };
}

/** El texto original de un capítulo en Markdown, con su título. */
async function originalText(m: EntityManager, source: Source, node: OutlineNode, material: Material): Promise<string> {
  const text = originalToMarkdown(source.rawText ?? '', node.title);
  if (text.startsWith('# ') || !hasPageMarks(source.rawText ?? '')) return text;
  const template = await templateOf(m, material);
  const label = template.levels.find((l) => l.kind === node.kind)?.label ?? node.kind;
  return `# ${label}${node.number === null ? '' : ` ${node.number}`}: ${node.title}\n\n${text}`;
}

/** Texto de un trabajo pedido desde el original (`payload.from`), el mismo que después se compara. */
export async function originalForJob(m: EntityManager, job: ProcessingJob): Promise<{ id: string; title: string; contentMd: string } | null> {
  const source = await m.findOne(Source, { where: { id: String(job.payload.sourceId), materialId: job.materialId } });
  const node = job.nodeId ? await m.findOne(OutlineNode, { where: { id: job.nodeId } }) : null;
  if (!source?.rawText?.trim() || !node) return null;
  const material = await m.findOneByOrFail(Material, { id: job.materialId });
  return { id: source.id, title: node.title, contentMd: await originalText(m, source, node, material) };
}

const baseView = (contentMd: string) => ({ characters: contentMd.length, spanish: looksSpanish(contentMd) });

/** El texto del capítulo es la traducción completa del original (como las que hacía la cola antes de D15). */
const isOldTranslation = ({ text, original }: Bases): boolean =>
  text !== null &&
  original !== null &&
  hasPageMarks(original.contentMd) &&
  text.contentMd.length >= original.contentMd.length * 0.7 &&
  looksSpanish(text.contentMd) &&
  !looksSpanish(original.contentMd);

/**
 * La base que conviene: el texto formateado, si está aprobado (es completo y se pidió para esto); si no,
 * el texto del capítulo, salvo que para sintetizar o resumir ya sea solo una síntesis.
 */
export function suggestBase(kind: TextKind, { text, formatted, original }: Bases): TextBase | null {
  if (formatted && kind !== 'formatted_text') return 'formatted';
  if (!text) return original ? 'original' : null;
  if (!original) return 'text';
  // Lo que hay que limpiar es el original; el texto del capítulo puede ser ya una síntesis o una traducción.
  if (kind === 'formatted_text') return 'original';
  // Al traducir, el idioma de destino sale del texto: si ya está en español, va al inglés.
  if (kind === 'translation') return 'text';
  return text.contentMd.length < original.contentMd.length * FULL_TEXT_RATIO ? 'original' : 'text';
}

function jobView(job: ProcessingJob): TextJobView {
  const from = TEXT_BASES.find((b) => b === job.payload.from) ?? 'text';
  const progress = job.payload.progress as TextJobView['progress'] | undefined;
  return { id: job.id, status: job.status, from, error: job.error, createdAt: job.createdAt.toISOString(), progress: job.status === 'claimed' ? (progress ?? null) : null };
}

/**
 * Guarda lo que el agente lleva traducido (`translate_text`): suma los párrafos a los ya
 * entregados por el trabajo, así que el orden y las repeticiones entre llamadas no importan.
 */
export function mergeTranslation(baseMd: string, previous: unknown, base: TranslationJson['base'], segments: Record<string, string>) {
  const merged = { ...translationJson(previous)?.segments, ...segments };
  const blocks = splitBlocks(baseMd);
  const composed = composeTranslation(blocks, merged);
  return { ...composed, total: blocks.length, json: { base, segments: merged } satisfies TranslationJson };
}
