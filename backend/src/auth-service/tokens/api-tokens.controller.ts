import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  AuthPatterns,
  type CreateApiTokenPayload,
  type DeleteApiTokenPayload,
  type FindApiTokenPayload,
} from '../../contracts/auth.contracts.js';
import { ApiTokensService } from './api-tokens.service.js';

/** Mensajes TCP de los tokens de API. El gateway valida los DTOs y pone `userId` desde la sesión. */
@Controller()
export class ApiTokensController {
  constructor(private readonly tokens: ApiTokensService) {}

  @MessagePattern(AuthPatterns.tokensList)
  list(@Payload() { userId }: { userId: string }) {
    return this.tokens.list(userId);
  }

  @MessagePattern(AuthPatterns.tokenCreate)
  create(@Payload() payload: CreateApiTokenPayload) {
    return this.tokens.create(payload);
  }

  @MessagePattern(AuthPatterns.tokenDelete)
  delete(@Payload() payload: DeleteApiTokenPayload) {
    return this.tokens.delete(payload);
  }

  @MessagePattern(AuthPatterns.tokenFind)
  find(@Payload() { keyId }: FindApiTokenPayload) {
    return this.tokens.find(keyId);
  }
}
