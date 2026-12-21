import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ContentPatterns, type OwnedPayload, type PersonalKind, type TextKind } from '../../contracts/content.contracts.js';
import type {
  ApproveArtifactDto,
  ChapterEditableKind,
  CreateLinkDto,
  CreateCategoryDto,
  CreateMaterialDto,
  CreateNodeDto,
  CreateNotebookDto,
  ImportOutlineDto,
  IngestTranscriptDto,
  JobsQueryDto,
  NoteDto,
  MarkReadDto,
  ReadingBeatDto,
  RegisterFilePayload,
  ReorderAttachmentsDto,
  RequestTextDto,
  ReviewQueryDto,
  SaveChapterArtifactDto,
  SaveComparisonDto,
  UpdateAttachmentDto,
  StartMaterialDto,
  UpdateMaterialDto,
  UpdateNodeDto,
  UpdateNotebookDto,
} from '../../contracts/studio.contracts.js';
import type { CreateTemplateDto, UpdateTemplateDto } from '../../contracts/template.contracts.js';
import { type AttachmentScope, AttachmentService } from './attachment.service.js';
import { ChapterService } from './chapter.service.js';
import { ReadingService } from './reading.service.js';
import { TextService } from './text.service.js';
import { ProgressService } from '../progress/progress.service.js';
import { NoteService } from './note.service.js';
import { NotebookService } from './notebook.service.js';
import { OutlineService } from './outline.service.js';
import { TemplateService } from './template.service.js';
import { QueueService } from './queue.service.js';
import { ReviewService } from './review.service.js';

type WithId = OwnedPayload & { id: string };
/** Nota (por omisión) o laboratorio (D14). */
type WithKind = WithId & { kind?: PersonalKind };

/** Mensajes de la edición desde la web. El gateway valida los DTOs y pone `ownerId` desde la sesión. */
@Controller()
export class StudioController {
  constructor(
    private readonly notebooks: NotebookService,
    private readonly templates: TemplateService,
    private readonly outline: OutlineService,
    private readonly queue: QueueService,
    private readonly review: ReviewService,
    private readonly notes: NoteService,
    private readonly chapters: ChapterService,
    private readonly attachments: AttachmentService,
    private readonly reading: ReadingService,
    private readonly progress: ProgressService,
    private readonly texts: TextService,
  ) {}

  @MessagePattern(ContentPatterns.categoryCreate)
  createCategory(@Payload() { ownerId, dto }: OwnedPayload & { dto: CreateCategoryDto }) {
    return this.notebooks.createCategory(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.notebookCreate)
  createNotebook(@Payload() { ownerId, dto }: OwnedPayload & { dto: CreateNotebookDto }) {
    return this.notebooks.createNotebook(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.notebookUpdate)
  updateNotebook(@Payload() { ownerId, id, dto }: WithId & { dto: UpdateNotebookDto }) {
    return this.notebooks.updateNotebook(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.notebookDelete)
  deleteNotebook(@Payload() { ownerId, id }: WithId) {
    return this.notebooks.deleteNotebook(ownerId, id);
  }

  @MessagePattern(ContentPatterns.materialCreate)
  createMaterial(@Payload() { ownerId, dto }: OwnedPayload & { dto: CreateMaterialDto }) {
    return this.notebooks.createMaterial(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.materialUpdate)
  updateMaterial(@Payload() { ownerId, id, dto }: WithId & { dto: UpdateMaterialDto }) {
    return this.notebooks.updateMaterial(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.materialStart)
  startMaterial(@Payload() { ownerId, id, dto }: WithId & { dto: StartMaterialDto }) {
    return this.notebooks.startMaterial(ownerId, id, dto);
  }

  // D10: el capítulo como espacio de trabajo.
  @MessagePattern(ContentPatterns.chapterGet)
  chapter(@Payload() { ownerId, id }: WithId) {
    return this.chapters.detail(ownerId, id);
  }

  @MessagePattern(ContentPatterns.chapterArtifactSave)
  saveChapterArtifact(@Payload() { ownerId, id, kind, dto }: WithId & { kind: ChapterEditableKind; dto: SaveChapterArtifactDto }) {
    return this.chapters.saveArtifact(ownerId, id, kind, dto.contentMd, undefined, dto.fromOriginal ? 'original' : 'user');
  }

  @MessagePattern(ContentPatterns.chapterArtifactVersions)
  chapterArtifactVersions(@Payload() { ownerId, id, kind }: WithId & { kind: ChapterEditableKind }) {
    return this.chapters.versions(ownerId, id, kind);
  }

  @MessagePattern(ContentPatterns.chapterArtifactRestore)
  restoreChapterArtifact(@Payload() { ownerId, id, kind, version }: WithId & { kind: ChapterEditableKind; version: number }) {
    return this.chapters.restore(ownerId, id, kind, version);
  }

  // D11-a: leído y tiempo de lectura.
  @MessagePattern(ContentPatterns.readingStart)
  startReading(@Payload() { ownerId, id }: WithId) {
    return this.reading.start(ownerId, id);
  }

  @MessagePattern(ContentPatterns.readingBeat)
  readingBeat(@Payload() { ownerId, id, dto }: WithId & { dto: ReadingBeatDto }) {
    return this.reading.beat(ownerId, id, dto.activeSeconds);
  }

  @MessagePattern(ContentPatterns.chapterMarkRead)
  markChapterRead(@Payload() { ownerId, id, dto }: WithId & { dto: MarkReadDto }) {
    return this.reading.markRead(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.chapterUnmarkRead)
  unmarkChapterRead(@Payload() { ownerId, id }: WithId) {
    return this.reading.unmarkRead(ownerId, id);
  }

  @MessagePattern(ContentPatterns.progressGet)
  progressGet(@Payload() { ownerId, tz }: OwnedPayload & { tz?: string }) {
    return this.progress.list(ownerId, tz);
  }

  @MessagePattern(ContentPatterns.materialReading)
  materialReading(@Payload() { ownerId, id }: WithId) {
    return this.reading.materialReading(ownerId, id);
  }

  @MessagePattern(ContentPatterns.chapterOriginal)
  chapterOriginal(@Payload() { ownerId, id }: WithId) {
    return this.chapters.original(ownerId, id);
  }

  @MessagePattern(ContentPatterns.chapterTexts)
  chapterTexts(@Payload() { ownerId, id }: WithId) {
    return this.texts.texts(ownerId, id);
  }

  @MessagePattern(ContentPatterns.chapterTextRequest)
  requestChapterText(@Payload() { ownerId, id, kind, dto }: WithId & { kind: TextKind; dto: RequestTextDto }) {
    return this.texts.request(ownerId, id, kind, dto);
  }

  @MessagePattern(ContentPatterns.chapterComparison)
  chapterComparison(@Payload() { ownerId, id }: WithId) {
    return this.texts.comparison(ownerId, id);
  }

  @MessagePattern(ContentPatterns.chapterComparisonSave)
  saveChapterComparison(@Payload() { ownerId, id, dto }: WithId & { dto: SaveComparisonDto }) {
    return this.texts.saveComparison(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.chapterNoteCreate)
  createChapterNote(@Payload() { ownerId, id, dto, kind }: WithKind & { dto: NoteDto }) {
    return this.notes.create(ownerId, { node: id }, dto, kind);
  }

  @MessagePattern(ContentPatterns.chapterNoteUpdate)
  updateChapterNote(@Payload() { ownerId, id, slug, dto, kind }: WithKind & { slug: string; dto: NoteDto }) {
    return this.notes.update(ownerId, { node: id }, slug, dto, kind);
  }

  @MessagePattern(ContentPatterns.chapterNoteDelete)
  deleteChapterNote(@Payload() { ownerId, id, slug, kind }: WithKind & { slug: string }) {
    return this.notes.remove(ownerId, { node: id }, slug, kind);
  }

  // D10, iteración 2: archivos y enlaces del capítulo.
  @MessagePattern(ContentPatterns.attachmentList)
  listAttachments(@Payload() { ownerId, scope }: OwnedPayload & { scope: AttachmentScope }) {
    return this.attachments.list(ownerId, scope);
  }

  @MessagePattern(ContentPatterns.attachmentFileCreate)
  createFileAttachment(@Payload() { ownerId, scope, file }: OwnedPayload & { scope: AttachmentScope; file: RegisterFilePayload }) {
    return this.attachments.createFile(ownerId, scope, file);
  }

  @MessagePattern(ContentPatterns.attachmentLinkCreate)
  createLinkAttachment(@Payload() { ownerId, scope, dto }: OwnedPayload & { scope: AttachmentScope; dto: CreateLinkDto }) {
    return this.attachments.createLink(ownerId, scope, dto);
  }

  @MessagePattern(ContentPatterns.attachmentReorder)
  reorderAttachments(@Payload() { ownerId, scope, dto }: OwnedPayload & { scope: AttachmentScope; dto: ReorderAttachmentsDto }) {
    return this.attachments.reorder(ownerId, scope, dto.ids);
  }

  @MessagePattern(ContentPatterns.attachmentUpdate)
  updateAttachment(@Payload() { ownerId, id, dto }: WithId & { dto: UpdateAttachmentDto }) {
    return this.attachments.update(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.attachmentDelete)
  deleteAttachment(@Payload() { ownerId, id }: WithId) {
    return this.attachments.remove(ownerId, id);
  }

  @MessagePattern(ContentPatterns.attachmentResolve)
  resolveAttachment(@Payload() { ownerId, id }: WithId) {
    return this.attachments.resolve(ownerId, id);
  }

  @MessagePattern(ContentPatterns.filesPurgeOrphans)
  purgeOrphanFiles(@Payload() { ownerId }: OwnedPayload) {
    return this.attachments.purgeOrphans(ownerId);
  }

  @MessagePattern(ContentPatterns.noteCreate)
  createNote(@Payload() { ownerId, id, dto, kind }: WithKind & { dto: NoteDto }) {
    return this.notes.create(ownerId, { material: id }, dto, kind);
  }

  @MessagePattern(ContentPatterns.noteUpdate)
  updateNote(@Payload() { ownerId, id, slug, dto, kind }: WithKind & { slug: string; dto: NoteDto }) {
    return this.notes.update(ownerId, { material: id }, slug, dto, kind);
  }

  @MessagePattern(ContentPatterns.noteDelete)
  deleteNote(@Payload() { ownerId, id, slug, kind }: WithKind & { slug: string }) {
    return this.notes.remove(ownerId, { material: id }, slug, kind);
  }

  @MessagePattern(ContentPatterns.materialDelete)
  deleteMaterial(@Payload() { ownerId, id }: WithId) {
    return this.notebooks.deleteMaterial(ownerId, id);
  }

  @MessagePattern(ContentPatterns.templatesList)
  listTemplates(@Payload() { ownerId }: OwnedPayload) {
    return this.templates.list(ownerId);
  }

  @MessagePattern(ContentPatterns.templateCreate)
  createTemplate(@Payload() { ownerId, dto }: OwnedPayload & { dto: CreateTemplateDto }) {
    return this.templates.create(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.templateUpdate)
  updateTemplate(@Payload() { ownerId, id, dto }: WithId & { dto: UpdateTemplateDto }) {
    return this.templates.update(ownerId, id, dto);
  }

  @MessagePattern(ContentPatterns.templateDelete)
  deleteTemplate(@Payload() { ownerId, id }: WithId) {
    return this.templates.remove(ownerId, id);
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
  listReview(@Payload() { ownerId, query }: OwnedPayload & { query?: ReviewQueryDto }) {
    return this.review.list(ownerId, query ?? {});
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
