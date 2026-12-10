import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  AuthPatterns,
  type ChangePasswordPayload,
  type LoginDto,
  type RegisterDto,
  type VerifyTokenPayload,
} from '../contracts/auth.contracts.js';
import { AuthService } from './auth.service.js';

/**
 * Controlador de mensajes TCP (no HTTP). Los datos ya llegan validados por el
 * api-gateway, que es la única entrada pública.
 */
@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @MessagePattern(AuthPatterns.register)
  register(@Payload() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @MessagePattern(AuthPatterns.login)
  login(@Payload() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @MessagePattern(AuthPatterns.changePassword)
  changePassword(@Payload() payload: ChangePasswordPayload) {
    return this.auth.changePassword(payload);
  }

  @MessagePattern(AuthPatterns.verify)
  verify(@Payload() { token }: VerifyTokenPayload) {
    return this.auth.verify(token);
  }
}
