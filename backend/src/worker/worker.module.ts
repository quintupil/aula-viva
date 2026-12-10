import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { LocalDisk, StorageModule } from '@nestjs/storage';
import { CONTENT_SERVICE } from '../contracts/content.contracts.js';
import { WorkerService } from './worker.service.js';

/**
 * Worker (fase 4, D12-a): sin HTTP. Habla con content-service por TCP y lee los archivos del
 * mismo almacén que el gateway (D10-c; en Docker, el volumen `files` en solo lectura).
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    ClientsModule.registerAsync([
      {
        name: CONTENT_SERVICE,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP as const,
          options: {
            host: config.get<string>('CONTENT_SERVICE_HOST', 'localhost'),
            port: Number(config.get('CONTENT_SERVICE_PORT', 3002)),
          },
        }),
      },
    ]),
    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        disks: { files: new LocalDisk({ root: config.get<string>('FILES_DIR', './data/files') }) },
      }),
    }),
  ],
  providers: [WorkerService],
})
export class WorkerModule {}
