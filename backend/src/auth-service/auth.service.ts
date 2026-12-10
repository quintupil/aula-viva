import { PasswordHasher } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RpcException } from '@nestjs/microservices';
import type {
  AuthResult,
  ChangePasswordPayload,
  LoginDto,
  PublicUser,
  RegisterDto,
  RpcErrorPayload,
} from '../contracts/auth.contracts.js';
import { UsersRepository } from './users/users.repository.js';

const unauthorized = (message: string) =>
  new RpcException({ statusCode: 401, message } satisfies RpcErrorPayload);

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    const passwordHash = await this.passwordHasher.hash(dto.password);
    const user = await this.users.create({ email: dto.email, name: dto.name, passwordHash });
    return this.issue(user);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const found = await this.users.findCredentials(dto.email);
    // Sin cuenta, verify() compara contra un hash ficticio: la respuesta tarda lo mismo
    // y no revela qué correos están registrados.
    const valid = await this.passwordHasher.verify(dto.password, found?.passwordHash);
    if (!valid || !found) throw unauthorized('Correo o contraseña incorrectos');

    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.users.updatePasswordHash(found.user.id, await this.passwordHasher.hash(dto.password));
    }
    return this.issue(found.user);
  }

  /**
   * Cambia la contraseña tras comprobar la actual. Las sesiones abiertas siguen valiendo hasta
   * que vence su token (SESSION_TTL_SECONDS).
   */
  async changePassword({ userId, currentPassword, newPassword }: ChangePasswordPayload): Promise<{ ok: true }> {
    const found = await this.users.findCredentialsById(userId);
    const valid = await this.passwordHasher.verify(currentPassword, found?.passwordHash);
    if (!valid || !found) throw unauthorized('La contraseña actual no es correcta');
    if (currentPassword === newPassword) {
      throw new RpcException({ statusCode: 400, message: 'La contraseña nueva debe ser distinta de la actual' } satisfies RpcErrorPayload);
    }
    await this.users.updatePasswordHash(userId, await this.passwordHasher.hash(newPassword));
    return { ok: true };
  }

  /** Valida el token y carga el usuario actual (si se borró, la sesión deja de valer al instante). */
  async verify(token: string): Promise<PublicUser> {
    let sub: string;
    try {
      ({ sub } = await this.jwt.verifyAsync<{ sub: string }>(token));
    } catch {
      throw unauthorized('Sesión inválida o expirada');
    }
    const user = await this.users.findById(sub);
    if (!user) throw unauthorized('Sesión inválida o expirada');
    return user;
  }

  private async issue(user: PublicUser): Promise<AuthResult> {
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user };
  }
}
