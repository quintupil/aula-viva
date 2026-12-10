import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';

/** Worker de la cola (fase 4): un contexto de aplicación, sin servidor HTTP ni TCP propio. */
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  await app.init();
  Logger.log('worker iniciado', 'Bootstrap');
}
await bootstrap();
