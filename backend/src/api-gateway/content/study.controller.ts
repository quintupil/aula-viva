import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import type { PublicUser } from '../../contracts/auth.contracts.js';
import { ContentPatterns } from '../../contracts/content.contracts.js';
import { ProgressQueryDto } from '../../contracts/progress.contracts.js';
import { ReviewQueryDto } from '../../contracts/studio.contracts.js';
import {
  AnswerQuizItemDto,
  GenerateQuestionsDto,
  QuizBlueprintDto,
  QuizConfigDto,
  type QuizAnswerView,
  type QuizBlueprintView,
  type EditableQuestion,
  EditQuestionDto,
  type QuestionBankQuality,
  type QuizOverview,
  type QuizSessionView,
  StartQuizDto,
  type QuestionBankView,
  QuestionIdsDto,
  type QuestionQueueResult,
  type QuestionReviewResult,
  type ReviewQuestionGroup,
} from '../../contracts/study.contracts.js';
import { ContentClient } from './content-client.service.js';

const P = ContentPatterns;

/**
 * Estudio (fase 6, doc/as-to-be/14-pruebas-y-dominio.md). Iteración 1: el banco de preguntas.
 * Generar encola `generate_quiz` para Claude Code; lo generado se revisa en Revisión.
 */
@Controller()
export class StudyController {
  constructor(private readonly content: ContentClient) {}

  /** Preguntas y conceptos por capítulo del material. */
  @Get('materials/:id/questions/bank')
  bank(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<QuestionBankView>(P.questionsBank, user.id, { materialId: id });
  }

  /** Pone en cola preguntas de prueba de capítulos con texto (por número; vacío = los que no tienen). */
  @Post('materials/:id/questions/generate')
  @HttpCode(202)
  generate(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GenerateQuestionsDto) {
    return this.content.call<QuestionQueueResult>(P.questionsGenerate, user.id, { materialId: id, dto });
  }

  @Get('review/questions')
  review(@CurrentUser() user: PublicUser, @Query() query: ReviewQueryDto) {
    return this.content.call<ReviewQuestionGroup[]>(P.questionsReview, user.id, { query });
  }

  @Post('questions/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: PublicUser, @Body() dto: QuestionIdsDto) {
    return this.content.call<QuestionReviewResult>(P.questionsApprove, user.id, { dto });
  }

  @Post('questions/discard')
  @HttpCode(200)
  discard(@CurrentUser() user: PublicUser, @Body() dto: QuestionIdsDto) {
    return this.content.call<QuestionReviewResult>(P.questionsDiscard, user.id, { dto });
  }

  // ---------- Editar y retirar preguntas (iteración 3) ----------

  @Get('questions/:id')
  getQuestion(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<EditableQuestion>(P.questionGet, user.id, { id });
  }

  /** Edita una pregunta (en borrador, aprobada o retirada): textos, dificultad, referencias y cuál alternativa es correcta. */
  @Put('questions/:id')
  editQuestion(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditQuestionDto) {
    return this.content.call<EditableQuestion>(P.questionEdit, user.id, { id, dto });
  }

  /** Retira una pregunta aprobada: deja de salir en las pruebas. */
  @Post('questions/:id/retire')
  @HttpCode(200)
  retireQuestion(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<EditableQuestion>(P.questionRetire, user.id, { id });
  }

  @Post('questions/:id/restore')
  @HttpCode(200)
  restoreQuestion(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<EditableQuestion>(P.questionRestore, user.id, { id });
  }

  // ---------- Pruebas (iteración 2) ----------

  /**
   * Recetas, capítulos con preguntas aprobadas, historial y estadística de las pruebas del
   * material. `tz` (zona del navegador) arma las semanas de la evolución; por omisión, UTC.
   */
  @Get('materials/:id/quizzes')
  quizOverview(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Query() query: ProgressQueryDto) {
    return this.content.call<QuizOverview>(P.quizOverview, user.id, { materialId: id, timeZone: query.tz });
  }

  /** Calidad del banco: acierto de cada pregunta aprobada y cuántas veces se marcó cada alternativa. */
  @Get('materials/:id/questions/quality')
  quizQuality(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<QuestionBankQuality>(P.quizQuality, user.id, { materialId: id });
  }

  @Post('materials/:id/quiz-blueprints')
  createBlueprint(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: QuizBlueprintDto) {
    return this.content.call<QuizBlueprintView>(P.quizBlueprintCreate, user.id, { materialId: id, dto });
  }

  @Put('quiz-blueprints/:id')
  updateBlueprint(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: QuizBlueprintDto) {
    return this.content.call<QuizBlueprintView>(P.quizBlueprintUpdate, user.id, { id, dto });
  }

  @Delete('quiz-blueprints/:id')
  deleteBlueprint(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<{ deleted: true }>(P.quizBlueprintDelete, user.id, { id });
  }

  /** Empieza una prueba (con `blueprintId`, o rápida con `materialId` y su configuración). */
  @Post('quiz-sessions')
  start(@CurrentUser() user: PublicUser, @Body() dto: StartQuizDto) {
    return this.content.call<QuizSessionView>(P.quizStart, user.id, { dto });
  }

  @Get('quiz-sessions/:id')
  session(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<QuizSessionView>(P.quizSession, user.id, { id });
  }

  /** Responde una pregunta: devuelve el feedback inmediato. */
  @Put('quiz-sessions/:id/items/:itemId')
  answer(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: AnswerQuizItemDto,
  ) {
    return this.content.call<QuizAnswerView>(P.quizAnswer, user.id, { id, itemId, dto });
  }

  @Post('quiz-sessions/:id/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.call<QuizSessionView>(P.quizSubmit, user.id, { id });
  }

  /** Repite una prueba cerrada: las mismas preguntas en otro orden; el cuerpo puede cambiar el tiempo o el feedback. */
  @Post('quiz-sessions/:id/repeat')
  repeat(@CurrentUser() user: PublicUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: QuizConfigDto) {
    return this.content.call<QuizSessionView>(P.quizRepeat, user.id, { id, dto });
  }
}
