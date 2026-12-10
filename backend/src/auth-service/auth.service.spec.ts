import { PasswordHasher } from '@nestjs/authentication';
import { JwtService } from '@nestjs/jwt';
import { RpcException } from '@nestjs/microservices';
import type { PublicUser } from '../contracts/auth.contracts.js';
import { AuthService } from './auth.service.js';
import type { UsersRepository } from './users/users.repository.js';

const user: PublicUser = {
  id: '6f1c7a3e-2b1d-4c55-9a8e-1f2e3d4c5b6a',
  email: 'ana@example.com',
  name: 'Ana',
  createdAt: new Date(0).toISOString(),
};

const rpcError = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(RpcException);
    return (error as RpcException).getError();
  }
  throw new Error('se esperaba un RpcException');
};

describe('AuthService', () => {
  const hasher = new PasswordHasher({ logN: 10 }); // costo bajo solo para pruebas
  const jwt = new JwtService({ secret: 'x'.repeat(32), signOptions: { expiresIn: 60 } });
  let users: { [K in keyof UsersRepository]: ReturnType<typeof vi.fn> };
  let service: AuthService;

  beforeEach(() => {
    users = {
      create: vi.fn(),
      findCredentials: vi.fn(),
      findCredentialsById: vi.fn(),
      findById: vi.fn(),
      updatePasswordHash: vi.fn(),
    };
    service = new AuthService(users as unknown as UsersRepository, hasher, jwt);
  });

  it('registra hasheando la contraseña y devuelve un token válido', async () => {
    users.create.mockResolvedValue(user);

    const result = await service.register({ name: 'Ana', email: user.email, password: 'secreta123' });

    const saved = users.create.mock.calls[0][0];
    expect(saved.passwordHash).not.toBe('secreta123');
    expect(await hasher.verify('secreta123', saved.passwordHash)).toBe(true);
    expect(result.user).toEqual(user);
    users.findById.mockResolvedValue(user);
    expect(await service.verify(result.accessToken)).toEqual(user);
  });

  it('inicia sesión con la contraseña correcta', async () => {
    users.findCredentials.mockResolvedValue({ user, passwordHash: await hasher.hash('secreta123') });

    const result = await service.login({ email: user.email, password: 'secreta123' });

    expect(result.user).toEqual(user);
    expect(result.accessToken).toEqual(expect.any(String));
  });

  it('responde lo mismo para una contraseña incorrecta y un correo inexistente', async () => {
    users.findCredentials.mockResolvedValueOnce({ user, passwordHash: await hasher.hash('secreta123') });
    const wrongPassword = await rpcError(service.login({ email: user.email, password: 'otra-clave' }));

    users.findCredentials.mockResolvedValueOnce(null);
    const unknownEmail = await rpcError(service.login({ email: 'nadie@example.com', password: 'x' }));

    expect(wrongPassword).toEqual({ statusCode: 401, message: 'Correo o contraseña incorrectos' });
    expect(unknownEmail).toEqual(wrongPassword);
  });

  it('rechaza un token falsificado o de un usuario borrado', async () => {
    const forged = await new JwtService({ secret: 'y'.repeat(32) }).signAsync({ sub: user.id });
    expect(await rpcError(service.verify(forged))).toMatchObject({ statusCode: 401 });

    const token = await jwt.signAsync({ sub: user.id });
    users.findById.mockResolvedValue(null);
    expect(await rpcError(service.verify(token))).toMatchObject({ statusCode: 401 });
  });

  it('cambia la contraseña solo si la actual es correcta', async () => {
    users.findCredentialsById.mockResolvedValue({ user, passwordHash: await hasher.hash('secreta123') });

    expect(await rpcError(service.changePassword({ userId: user.id, currentPassword: 'otra', newPassword: 'nueva-clave-1' }))).toEqual({
      statusCode: 401,
      message: 'La contraseña actual no es correcta',
    });
    expect(users.updatePasswordHash).not.toHaveBeenCalled();

    await service.changePassword({ userId: user.id, currentPassword: 'secreta123', newPassword: 'nueva-clave-1' });
    const [id, hash] = users.updatePasswordHash.mock.calls[0];
    expect(id).toBe(user.id);
    expect(await hasher.verify('nueva-clave-1', hash)).toBe(true);
  });
});
