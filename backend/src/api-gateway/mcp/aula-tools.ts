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
import { GENERATED_QUESTION_TYPES, type SavedQuestionsView } from '../../contracts/study.contracts.js';
import { ContentClient } from '../content/content-client.service.js';
import { formatClaimedJob, formatPendingJobs, formatProposedOutline, formatSavedQuestions, formatTextPart } from './format.js';

const jobId = z.uuid().describe('Id del trabajo (`job_id`), tal como lo devolvió aula_listar_pendientes o aula_tomar_trabajo.');
const task = z.enum(JOB_TASKS).describe('Tarea de la cola, p. ej. format_and_summarize.');
const material = z.string().min(1).max(120).describe('Código del material, p. ej. UD-002-sh-claude-code-01.');
const proposedChapter = z.object({
  numero: z.number().int().min(0).max(100_000).describe('Número del capítulo, como en el libro.'),
  titulo: z.string().min(1).max(300).describe('Título tal como aparece en el libro.'),
  pagina_inicio: z.number().int().min(1).describe('Página **del archivo** donde empieza (la de la marca «archivo N»), no la impresa.'),
});
type ProposedChapterInput = z.infer<typeof proposedChapter>;

// aula_guardar_preguntas (fase 6): los límites finos y las reglas por tipo los aplica content-service.
const reference = z.object({
  paginas: z.string().max(200).optional().describe('Páginas impresas, p. ej. «324–326».'),
  seccion: z.string().max(200).optional().describe('Sección del capítulo, si ayuda a ubicarlo.'),
});
const newConcept = z.object({
  nombre: z.string().min(1).max(120).describe('Nombre corto del concepto, en español.'),
  descripcion: z.string().max(1000).optional().describe('Una o dos frases.'),
  referencias: z.array(reference).max(5).optional(),
});
const quizQuestion = z.object({
  tipo: z.enum(GENERATED_QUESTION_TYPES).describe('single_choice, multiple_choice o true_false.'),
  enunciado: z.string().min(1).max(2000),
  dificultad: z.number().int().min(1).max(3).describe('1 recordar · 2 aplicar o distinguir · 3 razonar un caso.'),
  conceptos: z.array(z.string().min(1).max(120)).min(1).max(5).describe('Nombres de los conceptos que evalúa: nuevos o ya existentes.'),
  explicacion: z.string().min(1).max(2000).describe('Complemento que se muestra al responder, acierte o no.'),
  referencias: z.array(reference).min(1).max(5).describe('Dónde repasar.'),
  alternativas: z
    .array(
      z.object({
        texto: z.string().min(1).max(500),
        correcta: z.boolean(),
        feedback: z.string().min(1).max(1000).describe('Por qué es correcta o por qué no, y cuál es la idea correcta.'),
      }),
    )
    .min(2)
    .max(6),
});
type ReferenceInput = z.infer<typeof reference>;
const toRefs = (refs: ReferenceInput[] | undefined) => (refs ?? []).map((r) => ({ pages: r.paginas, section: r.seccion }));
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
    name: 'aula_guardar_preguntas',
    title: 'Guardar preguntas de prueba',
    description:
      'Solo para la tarea generate_quiz: guarda en borrador los conceptos nuevos del capítulo y las preguntas con alternativas (cada una con su feedback). Si la entrega tiene errores no guarda nada y los lista: corrige y vuelve a llamar. Cada llamada suma preguntas; reemplazar: true borra antes las de este trabajo. Las que ya están en el banco se omiten. Renueva el lease.',
    inputSchema: z.object({
      job_id: jobId,
      conceptos: z.array(newConcept).max(30).describe('Solo los conceptos nuevos; los que ya existen se usan por su nombre.'),
      preguntas: z.array(quizQuestion).min(1).max(30),
      reemplazar: z.boolean().optional().describe('true: borra antes las preguntas en borrador de este trabajo.'),
    }),
  })
  async saveQuestions(
    input: { job_id: string; conceptos: z.infer<typeof newConcept>[]; preguntas: z.infer<typeof quizQuestion>[]; reemplazar?: boolean },
    _ctx: McpContext,
    @CurrentUser() user: PublicUser,
  ) {
    const view = await this.content.call<SavedQuestionsView>(ContentPatterns.processingSaveQuestions, user.id, {
      dto: {
        jobId: input.job_id,
        replace: input.reemplazar === true,
        concepts: input.conceptos.map((c) => ({ name: c.nombre, description: c.descripcion, sourceRefs: toRefs(c.referencias) })),
        questions: input.preguntas.map((q) => ({
          type: q.tipo,
          stem: q.enunciado,
          difficulty: q.dificultad,
          concepts: q.conceptos,
          explanation: q.explicacion,
          sourceRefs: toRefs(q.referencias),
          options: q.alternativas.map((a) => ({ text: a.texto, isCorrect: a.correcta, feedback: a.feedback })),
        })),
      },
    });
    return formatSavedQuestions(view);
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
