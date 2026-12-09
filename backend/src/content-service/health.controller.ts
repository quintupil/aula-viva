import { Controller } from '@nestjs/common';
import { MessagePattern } from '@nestjs/microservices';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ContentPatterns } from '../contracts/content.contracts.js';
import type { ServiceHealth } from '../contracts/health.contracts.js';

/** Responde content.health si la base de datos contesta (lo consulta GET /api/ready del gateway). */
@Controller()
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @MessagePattern(ContentPatterns.health)
  async health(): Promise<ServiceHealth> {
    await this.dataSource.query('SELECT 1');
    return { service: 'content-service', database: 'up' };
  }
}
