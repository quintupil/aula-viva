import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Token de inyección del ClientProxy que el gateway usa para hablar con auth-service. */
export const AUTH_SERVICE = 'AUTH_SERVICE';

/** Patrones de mensaje (request-response por TCP) que expone auth-service. */
export const AuthPatterns = {
  register: 'auth.register',
  login: 'auth.login',
  verify: 'auth.verify',
  health: 'auth.health',
  changePassword: 'auth.changePassword',
  // Fase 3: tokens de API (CLI y Claude Code por MCP).
  tokensList: 'auth.tokens.list',
  tokenCreate: 'auth.tokens.create',
  tokenDelete: 'auth.tokens.delete',
  tokenFind: 'auth.tokens.find',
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

// ── Tokens de API (fase 3) ──

/**
 * Permisos de un token de API. Una sesión del navegador (cookie) puede todo; un token solo
 * lo que dicen sus scopes:
 * - `content:read`: rutas REST de lectura (GET);
 * - `content:write`: rutas REST que cambian datos (la CLI: `aula importar`, `aula migrar`);
 * - `jobs:process`: el endpoint MCP `/mcp` (Claude Code con la skill aula-procesar).
 * La gestión de tokens y de la cuenta exige siempre la sesión del navegador.
 */
export const API_TOKEN_SCOPES = ['content:read', 'content:write', 'jobs:process'] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** Prefijo de los tokens: `aula_<id>_<secreto>` (lo reconocen los escáneres de secretos). */
export const API_TOKEN_PREFIX = 'aula';

/** Un token como lo ve su dueño: nunca el token en claro ni su hash. */
export interface ApiTokenView {
  id: string;
  name: string;
  /** Parte pública del token (`aula_<keyId>_…`), para reconocerlo. */
  keyId: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export class CreateApiTokenDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'El nombre es obligatorio' })
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(60, { message: 'El nombre no puede superar los 60 caracteres' })
  name: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Elige al menos un permiso' })
  @ArrayMaxSize(API_TOKEN_SCOPES.length)
  @IsIn(API_TOKEN_SCOPES, { each: true, message: 'Permiso desconocido' })
  scopes: ApiTokenScope[];

  /** Días de validez; sin valor, no vence. */
  @IsOptional()
  @IsInt({ message: 'Los días de validez son un número entero' })
  @Min(1)
  @Max(3650)
  expiresInDays?: number;
}

/** Lo que el gateway le manda a auth-service: el token lo genera el gateway y solo viaja su hash. */
export interface CreateApiTokenPayload {
  userId: string;
  name: string;
  keyId: string;
  hash: string;
  scopes: ApiTokenScope[];
  expiresAt: string | null;
}

export interface DeleteApiTokenPayload {
  userId: string;
  id: string;
}

export interface FindApiTokenPayload {
  keyId: string;
}

/** El token guardado con su usuario, para que el gateway compare el hash. null si no existe. */
export interface ApiTokenRecord {
  hash: string;
  user: PublicUser;
  scopes: ApiTokenScope[];
  expiresAt: string | null;
}
