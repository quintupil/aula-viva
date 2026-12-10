import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import type { PublicUser, RpcErrorPayload } from '../../contracts/auth.contracts.js';
import { User } from './user.entity.js';

const PG_UNIQUE_VIOLATION = '23505';

export const toPublicUser = (user: User): PublicUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  createdAt: user.createdAt.toISOString(),
});

/** Único lugar que toca el hash de la contraseña: el resto solo ve PublicUser. */
@Injectable()
export class UsersRepository {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async create(data: { email: string; name: string; passwordHash: string }): Promise<PublicUser> {
    try {
      const saved = await this.users.save(this.users.create(data));
      return toPublicUser(saved);
    } catch (error) {
      // Se inserta y se captura la violación del índice único; consultar antes deja una carrera.
      if (
        error instanceof QueryFailedError &&
        (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code ===
          PG_UNIQUE_VIOLATION
      ) {
        throw new RpcException({
          statusCode: 409,
          message: 'Ya existe una cuenta con ese correo',
        } satisfies RpcErrorPayload);
      }
      throw error;
    }
  }

  async findCredentials(email: string): Promise<{ user: PublicUser; passwordHash: string } | null> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
    return user ? { user: toPublicUser(user), passwordHash: user.passwordHash } : null;
  }

  async findCredentialsById(id: string): Promise<{ user: PublicUser; passwordHash: string } | null> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id })
      .getOne();
    return user ? { user: toPublicUser(user), passwordHash: user.passwordHash } : null;
  }

  async findById(id: string): Promise<PublicUser | null> {
    const user = await this.users.findOneBy({ id });
    return user ? toPublicUser(user) : null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.users.update({ id }, { passwordHash });
  }
}
