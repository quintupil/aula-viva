import { Injectable, Logger } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import { ContentPatterns } from '../../contracts/content.contracts.js';
import { ContentClient } from './content-client.service.js';

/**
 * Borra del disco los archivos que ya no están adjuntos en ningún lugar. Es de mejor esfuerzo:
 * si falla, se registra y la petición sigue (un archivo de más en el disco no rompe nada, y la
 * próxima limpieza lo vuelve a intentar porque su referencia ya no está).
 */
@Injectable()
export class FileJanitor {
  private readonly logger = new Logger(FileJanitor.name);

  constructor(
    private readonly content: ContentClient,
    private readonly disk: StorageDisk,
  ) {}

  /** Borra un archivo del disco (la clave la devolvió content-service). */
  async delete(storageKey: string | null | undefined): Promise<void> {
    if (!storageKey) return;
    try {
      await this.disk.delete(storageKey);
    } catch (error) {
      this.logger.warn(`No se pudo borrar ${storageKey}: ${String(error)}`);
    }
  }

  /** Después de borrar un capítulo, un material o un cuaderno: sus adjuntos se borraron en cascada. */
  async purgeOrphans(ownerId: string): Promise<void> {
    try {
      const { storageKeys } = await this.content.call<{ storageKeys: string[] }>(ContentPatterns.filesPurgeOrphans, ownerId, {});
      if (storageKeys.length) await this.disk.delete(storageKeys);
    } catch (error) {
      this.logger.warn(`No se pudieron limpiar los archivos huérfanos: ${String(error)}`);
    }
  }
}
