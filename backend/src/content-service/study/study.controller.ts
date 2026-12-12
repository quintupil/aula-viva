import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ContentPatterns, type OwnedPayload } from '../../contracts/content.contracts.js';
import type { ReviewQueryDto } from '../../contracts/studio.contracts.js';
import type { AnswerQuizItemDto, EditQuestionDto, GenerateQuestionsDto, QuestionIdsDto, QuizBlueprintDto, QuizConfigDto, StartQuizDto } from '../../contracts/study.contracts.js';
import { QuestionBankService, QuestionEditService } from './question-bank.service.js';
import { QuizService } from './quiz.service.js';

/** Mensajes del estudio (fase 6). Iteración 1: el banco de preguntas; iteración 2: las pruebas. */
@Controller()
export class StudyController {
  constructor(
    private readonly bank: QuestionBankService,
    private readonly quiz: QuizService,
    private readonly questions: QuestionEditService,
  ) {}

  @MessagePattern(ContentPatterns.questionsGenerate)
  generate(@Payload() { ownerId, materialId, dto }: OwnedPayload & { materialId: string; dto: GenerateQuestionsDto }) {
    return this.bank.generate(ownerId, materialId, dto);
  }

  @MessagePattern(ContentPatterns.questionsBank)
  summary(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.bank.bank(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.questionsReview)
  review(@Payload() { ownerId, query }: OwnedPayload & { query: ReviewQueryDto }) {
    return this.bank.reviewList(ownerId, query);
  }

  @MessagePattern(ContentPatterns.questionsApprove)
  approve(@Payload() { ownerId, dto }: OwnedPayload & { dto: QuestionIdsDto }) {
    return this.bank.approve(ownerId, dto.ids);
  }

  @MessagePattern(ContentPatterns.questionsDiscard)
  discard(@Payload() { ownerId, dto }: OwnedPayload & { dto: QuestionIdsDto }) {
    return this.bank.discard(ownerId, dto.ids);
  }

  // ---------- Pruebas ----------

  @MessagePattern(ContentPatterns.quizOverview)
  quizOverview(@Payload() { ownerId, materialId, timeZone }: OwnedPayload & { materialId: string; timeZone?: string }) {
    return this.quiz.overview(ownerId, materialId, timeZone);
  }

  @MessagePattern(ContentPatterns.questionGet)
  getQuestion(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    return this.questions.get(ownerId, id);
  }

  @MessagePattern(ContentPatterns.questionEdit)
  editQuestion(@Payload() { ownerId, id, dto }: OwnedPayload & { id: string; dto: EditQuestionDto }) {
    return this.questions.edit(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.questionRetire)
  retireQuestion(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    return this.questions.retire(ownerId, id);
  }

  @MessagePattern(ContentPatterns.questionRestore)
  restoreQuestion(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    return this.questions.restore(ownerId, id);
  }

  @MessagePattern(ContentPatterns.quizQuality)
  quizQuality(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.quiz.quality(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.quizBlueprintCreate)
  createBlueprint(@Payload() { ownerId, materialId, dto }: OwnedPayload & { materialId: string; dto: QuizBlueprintDto }) {
    return this.quiz.createBlueprint(ownerId, materialId, dto);
  }

  @MessagePattern(ContentPatterns.quizBlueprintUpdate)
  updateBlueprint(@Payload() { ownerId, id, dto }: OwnedPayload & { id: string; dto: QuizBlueprintDto }) {
    return this.quiz.updateBlueprint(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.quizBlueprintDelete)
  deleteBlueprint(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    return this.quiz.deleteBlueprint(ownerId, id);
  }

  @MessagePattern(ContentPatterns.quizStart)
  start(@Payload() { ownerId, dto }: OwnedPayload & { dto: StartQuizDto }) {
    return this.quiz.start(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.quizSession)
  session(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    return this.quiz.session(ownerId, id);
  }

  @MessagePattern(ContentPatterns.quizAnswer)
  answer(@Payload() { ownerId, id, itemId, dto }: OwnedPayload & { id: string; itemId: string; dto: AnswerQuizItemDto }) {
    return this.quiz.answer(ownerId, id, itemId, dto);
  }

  @MessagePattern(ContentPatterns.quizSubmit)
  submit(@Payload() { ownerId, id }: OwnedPayload & { id: string }) {
    return this.quiz.submit(ownerId, id);
  }

  @MessagePattern(ContentPatterns.quizRepeat)
  repeat(@Payload() { ownerId, id, dto }: OwnedPayload & { id: string; dto: QuizConfigDto }) {
    return this.quiz.repeat(ownerId, id, dto);
  }
}
