import { Controller } from '@nestjs/common';
import { MessagePattern } from '@nestjs/microservices';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthPatterns } from '../contracts/auth.contracts.js';
import type { ServiceHealth } from '../contracts/health.contracts.js';

/** Responde auth.health si la base de datos contesta (lo consulta GET /api/ready del gateway). */
@Controller()
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @MessagePattern(AuthPatterns.health)
  async health(): Promise<ServiceHealth> {
    await this.dataSource.query('SELECT 1');
    return { service: 'auth-service', database: 'up' };
  }
}
