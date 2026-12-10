import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ContentPatterns, type OwnedPayload } from '../../contracts/content.contracts.js';
import type {
  ApproveArtifactDto,
  CreateCategoryDto,
  CreateNodeDto,
  CreateNotebookDto,
  ImportOutlineDto,
  IngestTranscriptDto,
  JobsQueryDto,
  UpdateNodeDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import { OutlineService } from './outline.service.js';
import { QueueService } from './queue.service.js';
import { ReviewService } from './review.service.js';

type WithId = OwnedPayload & { id: string };

/** Mensajes de la fase 2. El gateway valida los DTOs y pone `ownerId` desde la sesión. */
@Controller()
export class StudioController {
  constructor(
    private readonly outline: OutlineService,
    private readonly queue: QueueService,
    private readonly review: ReviewService,
  ) {}

  @MessagePattern(ContentPatterns.categoryCreate)
  createCategory(@Payload() { ownerId, dto }: OwnedPayload & { dto: CreateCategoryDto }) {
    return this.outline.createCategory(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.notebookCreate)
  createNotebook(@Payload() { ownerId, dto }: OwnedPayload & { dto: CreateNotebookDto }) {
    return this.outline.createNotebook(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.notebookUpdate)
  updateNotebook(@Payload() { ownerId, id, dto }: WithId & { dto: UpdateNotebookDto }) {
    return this.outline.updateNotebook(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.notebookDelete)
  deleteNotebook(@Payload() { ownerId, id }: WithId) {
    return this.outline.deleteNotebook(ownerId, id);
  }

  @MessagePattern(ContentPatterns.outlineGet)
  getOutline(@Payload() { ownerId, id }: WithId) {
    return this.outline.getOutline(ownerId, id);
  }

  @MessagePattern(ContentPatterns.outlineImport)
  importOutline(@Payload() { ownerId, id, dto }: WithId & { dto: ImportOutlineDto }) {
    return this.outline.importOutline(ownerId, id, dto.text, dto.dryRun ?? false);
  }

  @MessagePattern(ContentPatterns.nodeCreate)
  createNode(@Payload() { ownerId, id, dto }: WithId & { dto: CreateNodeDto }) {
    return this.outline.createNode(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.nodeUpdate)
  updateNode(@Payload() { ownerId, id, dto }: WithId & { dto: UpdateNodeDto }) {
    return this.outline.updateNode(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.nodeDelete)
  deleteNode(@Payload() { ownerId, id }: WithId) {
    return this.outline.deleteNode(ownerId, id);
  }

  @MessagePattern(ContentPatterns.transcriptIngest)
  ingestTranscript(@Payload() { ownerId, id, dto }: WithId & { dto: IngestTranscriptDto }) {
    return this.queue.ingestTranscript(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.sourceGet)
  getSource(@Payload() { ownerId, id }: WithId) {
    return this.queue.getSource(ownerId, id);
  }

  @MessagePattern(ContentPatterns.sourceReprocess)
  reprocess(@Payload() { ownerId, id }: WithId) {
    return this.queue.reprocess(ownerId, id);
  }

  @MessagePattern(ContentPatterns.sourceDiscard)
  discardSource(@Payload() { ownerId, id }: WithId) {
    return this.queue.discard(ownerId, id);
  }

  @MessagePattern(ContentPatterns.jobsList)
  listJobs(@Payload() { ownerId, query }: OwnedPayload & { query: JobsQueryDto }) {
    return this.queue.listJobs(ownerId, query);
  }

  @MessagePattern(ContentPatterns.jobRetry)
  retryJob(@Payload() { ownerId, id }: WithId) {
    return this.queue.retryJob(ownerId, id);
  }

  @MessagePattern(ContentPatterns.jobCancel)
  cancelJob(@Payload() { ownerId, id }: WithId) {
    return this.queue.cancelJob(ownerId, id);
  }

  @MessagePattern(ContentPatterns.reviewList)
  listReview(@Payload() { ownerId, notebookId }: OwnedPayload & { notebookId?: string }) {
    return this.review.list(ownerId, notebookId);
  }

  @MessagePattern(ContentPatterns.artifactApprove)
  approve(@Payload() { ownerId, id, dto }: WithId & { dto: ApproveArtifactDto }) {
    return this.review.approve(ownerId, id, dto.contentMd);
  }

  @MessagePattern(ContentPatterns.artifactDiscard)
  discardArtifact(@Payload() { ownerId, id }: WithId) {
    return this.review.discard(ownerId, id);
  }
}
