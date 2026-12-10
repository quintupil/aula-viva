import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { ApiGatewayModule } from './api-gateway.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(ApiGatewayModule);
  // POST /api/import/catalog lleva el Markdown de un curso entero (el resto de las rutas, poco).
  app.useBodyParser('json', { limit: process.env.GATEWAY_JSON_LIMIT ?? '25mb' });

  // El endpoint MCP queda en /mcp (fase 3), como lo registra Claude Code.
  app.setGlobalPrefix('api', { exclude: ['mcp'] });
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // En desarrollo el frontend usa el proxy de Vite (mismo origen); CORS cubre el acceso directo.
  app.enableCors({
    origin: (process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173').split(','),
    credentials: true,
  });
  app.enableShutdownHooks();

  const port = Number(process.env.GATEWAY_PORT ?? 3000);
  await app.listen(port);
  Logger.log(`api-gateway escuchando en http://localhost:${port}/api`, 'Bootstrap');
}
await bootstrap();
