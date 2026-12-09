import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AuthServiceModule } from './auth-service.module.js';

async function bootstrap() {
  // Desde Nest 12.5, sin host se escucha solo en localhost: en Docker hace falta 0.0.0.0
  // para que el gateway (otro contenedor) pueda conectarse.
  const host = process.env.AUTH_SERVICE_BIND_HOST ?? '0.0.0.0';
  const port = Number(process.env.AUTH_SERVICE_PORT ?? 3001);

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AuthServiceModule, {
    transport: Transport.TCP,
    options: { host, port },
  });
  app.enableShutdownHooks();
  await app.listen();
  Logger.log(`auth-service escuchando por TCP en ${host}:${port}`, 'Bootstrap');
}
await bootstrap();
