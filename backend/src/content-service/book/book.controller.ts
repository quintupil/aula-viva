import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import type { ConfirmBookDto, GuidingQuestionsDto, ParseTocDto, RebuildBookDto, WorkerCompletePdf, WorkerPage, WorkerPageImage } from '../../contracts/book.contracts.js';
import { ContentPatterns, type OwnedPayload } from '../../contracts/content.contracts.js';
import { type AttachPdfPayload, BookService } from './book.service.js';

/** Libros en PDF (fase 4): mensajes del gateway (con dueño) y del worker (red interna). */
@Controller()
export class BookController {
  constructor(private readonly books: BookService) {}

  @MessagePattern(ContentPatterns.bookAttachPdf)
  attachPdf(@Payload() { ownerId, materialId, file }: OwnedPayload & { materialId: string; file: AttachPdfPayload }) {
    return this.books.attachPdf(ownerId, materialId, file);
  }

  @MessagePattern(ContentPatterns.bookGet)
  get(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.books.view(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.bookParseToc)
  parseToc(@Payload() { ownerId, materialId, dto }: OwnedPayload & { materialId: string; dto: ParseTocDto }) {
    return this.books.parseToc(ownerId, materialId, dto);
  }

  @MessagePattern(ContentPatterns.bookConfirm)
  confirm(@Payload() { ownerId, materialId, dto }: OwnedPayload & { materialId: string; dto: ConfirmBookDto }) {
    return this.books.confirm(ownerId, materialId, dto);
  }

  @MessagePattern(ContentPatterns.bookResolvePdf)
  resolvePdf(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.books.resolvePdf(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.bookRebuild)
  rebuild(@Payload() { ownerId, materialId, dto }: OwnedPayload & { materialId: string; dto: RebuildBookDto }) {
    return this.books.rebuild(ownerId, materialId, dto);
  }

  @MessagePattern(ContentPatterns.bookReextract)
  reextract(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.books.reextract(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.bookResolveImage)
  resolveImage(@Payload() { ownerId, materialId, imageId }: OwnedPayload & { materialId: string; imageId: string }) {
    return this.books.resolveImage(ownerId, materialId, imageId);
  }

  @MessagePattern(ContentPatterns.bookStudyGuide)
  studyGuide(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.books.studyGuide(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.bookGuidingQuestions)
  guidingQuestions(@Payload() { ownerId, materialId, dto }: OwnedPayload & { materialId: string; dto: GuidingQuestionsDto }) {
    return this.books.guidingQuestions(ownerId, materialId, dto);
  }

  @MessagePattern(ContentPatterns.bookOutlineRequest)
  requestOutline(@Payload() { ownerId, materialId }: OwnedPayload & { materialId: string }) {
    return this.books.requestOutline(ownerId, materialId);
  }

  @MessagePattern(ContentPatterns.workerSavePageImages)
  savePageImages(@Payload() { jobId, workerId, images }: { jobId: string; workerId: string; images: WorkerPageImage[] }) {
    return this.books.savePageImages(jobId, workerId, images);
  }

  @MessagePattern(ContentPatterns.workerClaim)
  claim(@Payload() { workerId }: { workerId: string }) {
    return this.books.claim(workerId);
  }

  @MessagePattern(ContentPatterns.workerSavePages)
  savePages(@Payload() { jobId, workerId, pages }: { jobId: string; workerId: string; pages: WorkerPage[] }) {
    return this.books.savePages(jobId, workerId, pages);
  }

  @MessagePattern(ContentPatterns.workerCompletePdf)
  completePdf(@Payload() dto: WorkerCompletePdf) {
    return this.books.completePdf(dto);
  }

  @MessagePattern(ContentPatterns.workerFail)
  fail(@Payload() { jobId, workerId, message }: { jobId: string; workerId: string; message: string }) {
    return this.books.fail(jobId, workerId, message);
  }
}
