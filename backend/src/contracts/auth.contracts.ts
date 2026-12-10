import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/** Token de inyección del ClientProxy que el gateway usa para hablar con auth-service. */
export const AUTH_SERVICE = 'AUTH_SERVICE';

/** Patrones de mensaje (request-response por TCP) que expone auth-service. */
export const AuthPatterns = {
  register: 'auth.register',
  login: 'auth.login',
  verify: 'auth.verify',
  health: 'auth.health',
  changePassword: 'auth.changePassword',
} as const;

/** Usuario sin datos sensibles: lo único que sale de auth-service. */
export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface AuthResult {
  accessToken: string;
  user: PublicUser;
}

/**
 * Error que auth-service envía dentro de un RpcException. El gateway lo
 * traduce a una respuesta HTTP con el mismo statusCode.
 */
export interface RpcErrorPayload {
  statusCode: number;
  message: string;
}

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @IsString({ message: 'El nombre es obligatorio' })
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(100, { message: 'El nombre no puede superar los 100 caracteres' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(254, { message: 'El correo es demasiado largo' })
  @Transform(normalizeEmail)
  email: string;

  @IsString({ message: 'La contraseña es obligatoria' })
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @MaxLength(128, { message: 'La contraseña no puede superar los 128 caracteres' })
  password: string;
}

export class LoginDto {
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(254, { message: 'El correo es demasiado largo' })
  @Transform(normalizeEmail)
  email: string;

  // Sin reglas de largo en el login: las contraseñas creadas con reglas anteriores siguen sirviendo.
  @IsString({ message: 'La contraseña es obligatoria' })
  @MaxLength(1024, { message: 'La contraseña es demasiado larga' })
  password: string;
}

export class ChangePasswordDto {
  @IsString({ message: 'Escribe tu contraseña actual' })
  @MaxLength(1024, { message: 'La contraseña es demasiado larga' })
  currentPassword: string;

  @IsString({ message: 'La contraseña nueva es obligatoria' })
  @MinLength(8, { message: 'La contraseña nueva debe tener al menos 8 caracteres' })
  @MaxLength(128, { message: 'La contraseña nueva no puede superar los 128 caracteres' })
  newPassword: string;
}

export interface ChangePasswordPayload extends ChangePasswordDto {
  userId: string;
}

export interface VerifyTokenPayload {
  token: string;
}
