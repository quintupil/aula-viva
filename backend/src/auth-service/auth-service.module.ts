import { PasswordHasher } from '@nestjs/authentication';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CreateUsers1764072000000 } from './migrations/1764072000000-create-users.js';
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
        autoLoadEntities: true,
        synchronize: false,
        // Las migraciones se importan como clases: no dependen de rutas de archivos en dist/.
        migrations: [CreateUsers1764072000000],
        migrationsRun: true,
      }),
    }),
    TypeOrmModule.forFeature([User]),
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
  controllers: [AuthController],
  providers: [
    AuthService,
    UsersRepository,
    // scrypt; sin AuthenticationModule porque este servicio no atiende HTTP.
    { provide: PasswordHasher, useValue: new PasswordHasher() },
  ],
})
export class AuthServiceModule {}
