import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { ContentPatterns, type OwnedPayload } from '../../contracts/content.contracts.js';
import type {
  ClaimJobDto,
  CompleteJobDto,
  FailJobDto,
  ListPendingQuery,
  ProposeOutlineDto,
  ReadPartDto,
  RenewLeaseDto,
  SaveArtifactDto,
} from '../../contracts/processing.contracts.js';
import type { SaveQuestionsDto } from '../../contracts/study.contracts.js';
import { ProcessingService } from './processing.service.js';

/** Mensajes del procesamiento de la cola (fase 3). Los envían las herramientas MCP del gateway. */
@Controller()
export class ProcessingController {
  constructor(private readonly processing: ProcessingService) {}

  @MessagePattern(ContentPatterns.tasksList)
  tasks() {
    return this.processing.tasks();
  }

  @MessagePattern(ContentPatterns.processingList)
  list(@Payload() { ownerId, query }: OwnedPayload & { query: ListPendingQuery }) {
    return this.processing.listPending(ownerId, query);
  }

  @MessagePattern(ContentPatterns.processingClaim)
  claim(@Payload() { ownerId, dto, lockedBy }: OwnedPayload & { dto: ClaimJobDto; lockedBy: string }) {
    return this.processing.claim(ownerId, dto, lockedBy);
  }

  @MessagePattern(ContentPatterns.processingSaveArtifact)
  saveArtifact(@Payload() { ownerId, dto }: OwnedPayload & { dto: SaveArtifactDto }) {
    return this.processing.saveArtifact(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.processingComplete)
  complete(@Payload() { ownerId, dto }: OwnedPayload & { dto: CompleteJobDto }) {
    return this.processing.complete(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.processingFail)
  fail(@Payload() { ownerId, dto }: OwnedPayload & { dto: FailJobDto }) {
    return this.processing.fail(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.processingReadPart)
  readPart(@Payload() { ownerId, dto }: OwnedPayload & { dto: ReadPartDto }) {
    return this.processing.readPart(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.processingProposeOutline)
  proposeOutline(@Payload() { ownerId, dto }: OwnedPayload & { dto: ProposeOutlineDto }) {
    return this.processing.proposeOutline(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.processingSaveQuestions)
  saveQuestions(@Payload() { ownerId, dto }: OwnedPayload & { dto: SaveQuestionsDto }) {
    return this.processing.saveQuestions(ownerId, dto);
  }

  @MessagePattern(ContentPatterns.processingRenew)
  renew(@Payload() { ownerId, dto }: OwnedPayload & { dto: RenewLeaseDto }) {
    return this.processing.renewLease(ownerId, dto);
  }
}
