import { AuthenticationModule } from '@nestjs/authentication';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { McpModule } from '@nestjs/mcp';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { TerminusModule } from '@nestjs/terminus';
import { AUTH_SERVICE } from '../contracts/auth.contracts.js';
import { CONTENT_SERVICE } from '../contracts/content.contracts.js';
import { ApiKeyAuth } from './auth/api-key-auth.provider.js';
import { AuthClient } from './auth/auth-client.service.js';
import { AuthController } from './auth/auth.controller.js';
import { CookieAuth } from './auth/cookie-auth.provider.js';
import { TokensController } from './auth/tokens.controller.js';
import { CatalogController } from './content/catalog.controller.js';
import { ContentClient } from './content/content-client.service.js';
import { StudioController } from './content/studio.controller.js';
import { HealthController } from './health/health.controller.js';
import { AulaTools } from './mcp/aula-tools.js';
import { MCP_INSTRUCTIONS } from './mcp/instructions.js';

/** ClientProxy TCP hacia un microservicio, con host y puerto desde la configuración. */
const tcpClient = (name: string, hostVar: string, portVar: string, defaultPort: number) => ({
  name,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    transport: Transport.TCP as const,
    options: {
      host: config.get<string>(hostVar, 'localhost'),
      port: Number(config.get(portVar, defaultPort)),
    },
  }),
});

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    ClientsModule.registerAsync([
      tcpClient(AUTH_SERVICE, 'AUTH_SERVICE_HOST', 'AUTH_SERVICE_PORT', 3001),
      tcpClient(CONTENT_SERVICE, 'CONTENT_SERVICE_HOST', 'CONTENT_SERVICE_PORT', 3002),
    ]),
    // Guard global: toda ruta exige sesión salvo @Public(). Los tokens los firma
    // auth-service, así que aquí no se configura accessToken.
    AuthenticationModule.forRoot({}),
    TerminusModule.forRoot({ gracefulShutdownTimeoutMs: 2000 }),
    // Fase 3: servidor MCP en /mcp (fuera del prefijo /api, ver main.ts). Lo protege el guard
    // global: cookie de sesión o token de API con el scope jobs:process (ApiKeyAuth).
    McpModule.forRoot({
      name: 'aula-viva',
      title: 'Aula viva',
      version: '0.3.0',
      instructions: MCP_INSTRUCTIONS,
    }),
  ],
  controllers: [AuthController, TokensController, HealthController, CatalogController, StudioController],
  providers: [AuthClient, CookieAuth, ApiKeyAuth, ContentClient, AulaTools],
})
export class ApiGatewayModule {}
