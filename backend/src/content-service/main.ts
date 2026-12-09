import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type MicroserviceOptions, Transport } from '@nestjs/microservices';
import { ContentServiceModule } from './content-service.module.js';

async function bootstrap() {
  // Igual que auth-service: en Docker hace falta 0.0.0.0 para que el gateway se conecte.
  const host = process.env.CONTENT_SERVICE_BIND_HOST ?? '0.0.0.0';
  const port = Number(process.env.CONTENT_SERVICE_PORT ?? 3002);

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(ContentServiceModule, {
    transport: Transport.TCP,
    options: { host, port },
  });
  app.enableShutdownHooks();
  await app.listen();
  Logger.log(`content-service escuchando por TCP en ${host}:${port}`, 'Bootstrap');
}
await bootstrap();
