import { AuthenticationModule } from '@nestjs/authentication';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { AUTH_SERVICE } from '../contracts/auth.contracts.js';
import { AuthClient } from './auth/auth-client.service.js';
import { AuthController } from './auth/auth.controller.js';
import { CookieAuth } from './auth/cookie-auth.provider.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    ClientsModule.registerAsync([
      {
        name: AUTH_SERVICE,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.get<string>('AUTH_SERVICE_HOST', 'localhost'),
            port: Number(config.get('AUTH_SERVICE_PORT', 3001)),
          },
        }),
      },
    ]),
    // Guard global: toda ruta exige sesión salvo @Public(). Los tokens los firma
    // auth-service, así que aquí no se configura accessToken.
    AuthenticationModule.forRoot({}),
  ],
  controllers: [AuthController],
  providers: [AuthClient, CookieAuth],
})
export class ApiGatewayModule {}
