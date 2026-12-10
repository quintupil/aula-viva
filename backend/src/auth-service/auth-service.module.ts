import { PasswordHasher } from '@nestjs/authentication';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AUTH_SCHEMA, initAuthDataSource } from './database/auth-data-source.js';
import { HealthController } from './health.controller.js';
import { CreateUsers1764072000000 } from './migrations/1764072000000-create-users.js';
import { ReindexUsersAfterPgvectorImage1796852160296 } from './migrations/1796852160296-reindex-users-after-pgvector-image.js';
import { CreateApiTokens1797000000000 } from './migrations/1797000000000-create-api-tokens.js';
import { ApiToken } from './tokens/api-token.entity.js';
import { ApiTokensController } from './tokens/api-tokens.controller.js';
import { ApiTokensService } from './tokens/api-tokens.service.js';
import { User } from './users/user.entity.js';
import { UsersRepository } from './users/users.repository.js';

@Module({
  imports: [
    // En local se lee app-doc-curso/.env; en Docker las variables llegan desde docker-compose.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('POSTGRES_HOST', 'localhost'),
        port: Number(config.get('POSTGRES_PORT', 5432)),
        username: config.getOrThrow<string>('POSTGRES_USER'),
        password: config.getOrThrow<string>('POSTGRES_PASSWORD'),
        database: config.getOrThrow<string>('POSTGRES_DB'),
        // Dueño del esquema `auth`: sus tablas y su historial (auth.migrations).
        schema: AUTH_SCHEMA,
        // Las migraciones usan nombres sin esquema ("users"): search_path los resuelve en auth.
        extra: { options: `-c search_path=${AUTH_SCHEMA}` },
        autoLoadEntities: true,
        synchronize: false,
        // Las migraciones se importan como clases: no dependen de rutas de archivos en dist/.
        migrations: [CreateUsers1764072000000, ReindexUsersAfterPgvectorImage1796852160296, CreateApiTokens1797000000000],
        // Las corre initAuthDataSource, después de crear el esquema y trasladar las tablas de public.
        migrationsRun: false,
      }),
      dataSourceFactory: async (options) => {
        if (!options) throw new Error('Faltan las opciones de TypeORM de auth-service');
        return initAuthDataSource(options);
      },
    }),
    TypeOrmModule.forFeature([User, ApiToken]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.getOrThrow<string>('JWT_SECRET');
        if (Buffer.byteLength(secret) < 32) {
          throw new Error('JWT_SECRET debe tener al menos 32 bytes (openssl rand -base64 32)');
        }
        return {
          secret,
          signOptions: { expiresIn: Number(config.get('SESSION_TTL_SECONDS', 3600)) },
        };
      },
    }),
  ],
  controllers: [AuthController, HealthController, ApiTokensController],
  providers: [
    AuthService,
    UsersRepository,
    ApiTokensService,
    // scrypt; sin AuthenticationModule porque este servicio no atiende HTTP.
    { provide: PasswordHasher, useValue: new PasswordHasher() },
  ],
})
export class AuthServiceModule {}
