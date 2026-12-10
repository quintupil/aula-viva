import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { ApiTokenScope } from '../../contracts/auth.contracts.js';

/** Token de API (fase 3). La tabla la crea la migración CreateApiTokens. */
@Entity('api_tokens')
export class ApiToken {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 60 }) name: string;
  @Column({ name: 'key_id', type: 'varchar', length: 32 }) keyId: string;
  // select: false → el hash solo se carga para verificar un token (ApiTokensRepository.findByKeyId).
  @Column({ name: 'token_hash', type: 'varchar', length: 64, select: false }) tokenHash: string;
  @Column({ type: 'text', array: true, default: () => `'{}'` }) scopes: ApiTokenScope[];
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true }) lastUsedAt: Date | null;
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true }) expiresAt: Date | null;
}
