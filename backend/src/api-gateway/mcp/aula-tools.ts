import { CurrentSession, CurrentUser } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { type McpContext, Tool } from '@nestjs/mcp';
import * as z from 'zod';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ARTIFACT_KINDS, ContentPatterns, JOB_TASKS } from '../../contracts/content.contracts.js';
import type {
  ClaimedJobView,
  CompletedJobView,
  FailedJobView,
  PendingJobsView,
  ProposedOutlineView,
  SavedArtifactView,
  TextPartView,
} from '../../contracts/processing.contracts.js';
import { ContentClient } from '../content/content-client.service.js';
import { formatClaimedJob, formatPendingJobs, formatProposedOutline, formatTextPart } from './format.js';

const jobId = z.uuid().describe('Id del trabajo (`job_id`), tal como lo devolvió aula_listar_pendientes o aula_tomar_trabajo.');
const task = z.enum(JOB_TASKS).describe('Tarea de la cola, p. ej. format_and_summarize.');
const material = z.string().min(1).max(120).describe('Código del material, p. ej. UD-002-sh-claude-code-01.');
const proposedChapter = z.object({
  numero: z.number().int().min(0).max(100_000).describe('Número del capítulo, como en el libro.'),
  titulo: z.string().min(1).max(300).describe('Título tal como aparece en el libro.'),
  pagina_inicio: z.number().int().min(1).describe('Página **del archivo** donde empieza (la de la marca «archivo N»), no la impresa.'),
});
type ProposedChapterInput = z.infer<typeof proposedChapter>;
const toChapter = (c: ProposedChapterInput) => ({ number: c.numero, title: c.titulo, pageStart: c.pagina_inicio });

/**
 * Herramientas MCP de aula-viva (fase 3, ADR-03): la skill `aula-procesar` trabaja la cola sin
 * conocer el esquema. No tienen lógica propia: cada una es un mensaje a content-service con el
 * dueño de la sesión o del token (el guard global ya autenticó la petición a `/mcp`).
 */
@Injectable()
export class AulaTools {
  constructor(private readonly content: ContentClient) {}

  @Tool({
    name: 'aula_listar_pendientes',
    title: 'Listar trabajos pendientes',
    description:
      'Trabajos en cola que puede procesar un agente, del más prioritario al más antiguo: id, tarea, material, cuaderno y ruta del nodo («Sección 3: … › Capítulo 12: …»). No toma ninguno.',
    inputSchema: z.object({
      task: task.optional(),
      material: material.optional(),
      limit: z.number().int().min(1).max(100).optional().describe('Cuántos trabajos devolver (por omisión, 20).'),
    }),
    annotations: { readOnlyHint: true },
  })
  async listPending(input: { task?: string; material?: string; limit?: number }, _ctx: McpContext, @CurrentUser() user: PublicUser) {
    const view = await this.content.call<PendingJobsView>(ContentPatterns.processingList, user.id, { query: input });
    return formatPendingJobs(view);
  }

  @Tool({
    name: 'aula_tomar_trabajo',
    title: 'Tomar un trabajo',
    description:
      'Toma un trabajo de la cola (el indicado o el siguiente que cumpla el filtro) con un lease de 15 minutos. Devuelve el contexto, las instrucciones y el formato de cada artefacto, y el texto del recurso. Después guarda cada artefacto con aula_guardar_artefacto y cierra con aula_completar_trabajo (o aula_reportar_error).',
    inputSchema: z.object({
      job_id: jobId.optional(),
      task: task.optional(),
      material: material.optional(),
    }),
  })
  async claim(
    input: { job_id?: string; task?: string; material?: string },
    _ctx: McpContext,
    @CurrentUser() user: PublicUser,
    @CurrentSession() session: { keyId?: string } | undefined,
  ) {
    const view = await this.content.call<ClaimedJobView>(ContentPatterns.processingClaim, user.id, {
      dto: { jobId: input.job_id, task: input.task, material: input.material },
      lockedBy: `claude_code:${session?.keyId ?? 'sesion-web'}`,
    });
    return formatClaimedJob(view);
  }

  @Tool({
    name: 'aula_guardar_artefacto',
    title: 'Guardar un artefacto',
    description:
      'Guarda en borrador un artefacto del trabajo tomado (Markdown). Volver a guardarlo con el mismo kind reemplaza el borrador de este trabajo, salvo con agregar: true, que lo suma al final (para textos largos, parte por parte). Solo se aceptan los kind que pide la plantilla de la tarea. Guardar renueva el lease.',
    inputSchema: z.object({
      job_id: jobId,
      kind: z.enum(ARTIFACT_KINDS).describe('Tipo de artefacto: formatted_transcript, summary...'),
      title: z.string().max(300).optional().describe('Título; por omisión, el del capítulo (síntesis) o el primer «# » del Markdown.'),
      content_md: z.string().min(1).describe('Contenido en Markdown, con el formato de la plantilla (completo, o la parte que sigue si agregar es true).'),
      agregar: z.boolean().optional().describe('true: agrega content_md al final del borrador de este trabajo en vez de reemplazarlo.'),
    }),
  })
  saveArtifact(
    input: { job_id: string; kind: string; title?: string; content_md: string; agregar?: boolean },
    _ctx: McpContext,
    @CurrentUser() user: PublicUser,
  ) {
    return this.content.call<SavedArtifactView>(ContentPatterns.processingSaveArtifact, user.id, {
      dto: { jobId: input.job_id, kind: input.kind, title: input.title, contentMd: input.content_md, append: input.agregar === true },
    });
  }

  @Tool({
    name: 'aula_leer_texto',
    title: 'Leer otra parte del texto',
    description:
      'Devuelve otra parte del texto de un trabajo tomado, cuando aula_tomar_trabajo indica que el texto viene en varias partes (la 1 llega con el trabajo). Renueva el lease.',
    inputSchema: z.object({
      job_id: jobId,
      parte: z.number().int().min(1).describe('Número de la parte, desde 2.'),
    }),
    annotations: { readOnlyHint: true },
  })
  async readPart(input: { job_id: string; parte: number }, _ctx: McpContext, @CurrentUser() user: PublicUser) {
    const view = await this.content.call<TextPartView>(ContentPatterns.processingReadPart, user.id, {
      dto: { jobId: input.job_id, part: input.parte },
    });
    return formatTextPart(view);
  }

  @Tool({
    name: 'aula_proponer_estructura',
    title: 'Proponer el índice de un libro',
    description:
      'Solo para la tarea propose_book_outline: entrega la estructura del libro (partes con sus capítulos y capítulos sueltos) con la página del archivo donde empieza cada capítulo; el final de cada uno se calcula. Queda como propuesta para revisarla y confirmarla en la web. Si responde con errores, corrige y vuelve a llamarla; después completa el trabajo.',
    inputSchema: z.object({
      job_id: jobId,
      partes: z
        .array(z.object({ numero: z.number().int().min(0).max(100_000), titulo: z.string().min(1).max(300), capitulos: z.array(proposedChapter).max(500) }))
        .max(100)
        .describe('Partes del libro con sus capítulos; vacío si el libro no tiene partes.'),
      capitulos: z.array(proposedChapter).max(500).describe('Capítulos fuera de toda parte (o todos, si el libro no tiene partes).'),
      avisos: z.array(z.string().min(1).max(500)).max(20).optional().describe('Lo que no quedó claro, para que la persona lo revise.'),
    }),
  })
  async proposeOutline(
    input: { job_id: string; partes: { numero: number; titulo: string; capitulos: ProposedChapterInput[] }[]; capitulos: ProposedChapterInput[]; avisos?: string[] },
    _ctx: McpContext,
    @CurrentUser() user: PublicUser,
  ) {
    const view = await this.content.call<ProposedOutlineView>(ContentPatterns.processingProposeOutline, user.id, {
      dto: {
        jobId: input.job_id,
        parts: input.partes.map((p) => ({ number: p.numero, title: p.titulo, chapters: p.capitulos.map(toChapter) })),
        chapters: input.capitulos.map(toChapter),
        warnings: input.avisos,
      },
    });
    return formatProposedOutline(view);
  }

  @Tool({
    name: 'aula_completar_trabajo',
    title: 'Completar un trabajo',
    description:
      'Cierra el trabajo cuando ya guardó todos los artefactos obligatorios: el recurso queda «Procesado, por revisar» y los artefactos, en borrador para revisarlos en la web.',
    inputSchema: z.object({
      job_id: jobId,
      resumen: z.string().max(2000).optional().describe('Una o dos frases sobre lo que se hizo (queda en el trabajo).'),
    }),
  })
  complete(input: { job_id: string; resumen?: string }, _ctx: McpContext, @CurrentUser() user: PublicUser) {
    return this.content.call<CompletedJobView>(ContentPatterns.processingComplete, user.id, {
      dto: { jobId: input.job_id, summary: input.resumen },
    });
  }

  @Tool({
    name: 'aula_reportar_error',
    title: 'Reportar un error',
    description:
      'Libera un trabajo tomado que no se puede terminar (texto ilegible, vacío, de otro curso...): descarta sus borradores y lo devuelve a la cola, o lo marca fallido si agotó los intentos.',
    inputSchema: z.object({
      job_id: jobId,
      mensaje: z.string().min(1).max(2000).describe('Por qué no se pudo procesar.'),
    }),
  })
  fail(input: { job_id: string; mensaje: string }, _ctx: McpContext, @CurrentUser() user: PublicUser) {
    return this.content.call<FailedJobView>(ContentPatterns.processingFail, user.id, {
      dto: { jobId: input.job_id, message: input.mensaje },
    });
  }

  @Tool({
    name: 'aula_renovar_lease',
    title: 'Renovar el lease',
    description: 'Extiende el lease de un trabajo tomado (otros 15 minutos) cuando procesarlo lleva más tiempo.',
    inputSchema: z.object({ job_id: jobId }),
  })
  renew(input: { job_id: string }, _ctx: McpContext, @CurrentUser() user: PublicUser) {
    return this.content.call<{ jobId: string; leaseUntil: string }>(ContentPatterns.processingRenew, user.id, {
      dto: { jobId: input.job_id },
    });
  }
}
