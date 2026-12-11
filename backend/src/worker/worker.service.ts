import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ClientProxy } from '@nestjs/microservices';
import { StorageDisk } from '@nestjs/storage';
import { firstValueFrom, timeout } from 'rxjs';
import sharp from 'sharp';
import { storageKeyFor } from '../api-gateway/content/attachment-storage.js';
import { outlineFromBookmarks } from '../content-service/book/book-rules.js';
import type { WorkerClaim, WorkerPage, WorkerPageImage } from '../contracts/book.contracts.js';
import { CONTENT_SERVICE, ContentPatterns } from '../contracts/content.contracts.js';
import { openPdf, type RawPageImage } from './pdf-extractor.js';

const DEFAULT_POLL_MS = 5000;
const RPC_TIMEOUT_MS = 30_000;
/** Ancho máximo de una imagen guardada: de sobra para leer una figura en pantalla. */
const IMAGE_MAX_WIDTH = 1600;

/**
 * Worker de la cola (fase 4, D12-a): toma los trabajos `worker_local` de content-service por
 * TCP, lee el archivo del almacén y devuelve el resultado. Uno a la vez; si no hay trabajo,
 * espera `WORKER_POLL_MS` y vuelve a preguntar.
 */
@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkerService.name);
  private readonly workerId = `worker@${hostname()}#${process.pid}`;
  private readonly pollMs: number;
  private running = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(CONTENT_SERVICE) private readonly content: ClientProxy,
    private readonly disk: StorageDisk,
    config: ConfigService,
  ) {
    const ms = Number(config.get('WORKER_POLL_MS', DEFAULT_POLL_MS));
    this.pollMs = Number.isFinite(ms) && ms >= 500 ? ms : DEFAULT_POLL_MS;
  }

  onApplicationBootstrap() {
    this.running = true;
    this.logger.log(`${this.workerId} esperando trabajos (cada ${this.pollMs} ms)`);
    this.schedule(0);
  }

  onApplicationShutdown() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule(ms: number) {
    if (!this.running) return;
    this.timer = setTimeout(() => void this.tick(), ms);
  }

  /** Procesa trabajos mientras haya; sin trabajo (o sin content-service), espera. */
  private async tick() {
    let claimed = false;
    try {
      const job = await this.rpc<WorkerClaim | null>(ContentPatterns.workerClaim, { workerId: this.workerId });
      if (job) {
        claimed = true;
        await this.process(job);
      }
    } catch (error) {
      this.logger.warn(`No se pudo consultar la cola: ${(error as Error).message}`);
    }
    this.schedule(claimed ? 0 : this.pollMs);
  }

  private async process(job: WorkerClaim) {
    this.logger.log(`Tomé ${job.task} ${job.jobId} (${job.filename})`);
    try {
      if (job.task !== 'extract_pdf_outline') throw new Error(`Tarea desconocida para el worker: ${job.task}`);
      await this.extractPdf(job);
    } catch (error) {
      const message = (error as Error).message || 'Error desconocido';
      this.logger.error(`Falló ${job.jobId}: ${message}`);
      await this.rpc(ContentPatterns.workerFail, { jobId: job.jobId, workerId: this.workerId, message: `No se pudo leer el PDF: ${message}` }).catch(
        (e: Error) => this.logger.error(`No se pudo informar el error: ${e.message}`),
      );
    }
  }

  private async extractPdf(job: WorkerClaim) {
    for (const key of job.staleStorageKeys ?? []) await this.disk.delete(key).catch(() => undefined);
    const { body } = await this.disk.get(job.storageKey);
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    const pdf = await openPdf(new Uint8Array(Buffer.concat(chunks)));
    try {
      let imageCount = 0;
      const textPages = await pdf.readPages(async (pages: WorkerPage[], raw: RawPageImage[]) => {
        await this.rpc(ContentPatterns.workerSavePages, { jobId: job.jobId, workerId: this.workerId, pages });
        if (!raw.length) return;
        const images = await this.storeImages(raw);
        try {
          await this.rpc(ContentPatterns.workerSavePageImages, { jobId: job.jobId, workerId: this.workerId, images });
        } catch (error) {
          for (const image of images) await this.disk.delete(image.storageKey).catch(() => undefined);
          throw error;
        }
        imageCount += images.length;
      });
      const { outline, warnings } = outlineFromBookmarks(pdf.bookmarks, pdf.pageCount);
      await this.rpc(ContentPatterns.workerCompletePdf, {
        jobId: job.jobId,
        workerId: this.workerId,
        pageCount: pdf.pageCount,
        textPages,
        outline,
        warnings: pdf.bookmarks.length ? warnings : ['El PDF no trae índice: pega el índice del libro.'],
      });
      this.logger.log(`Listo ${job.jobId}: ${pdf.pageCount} páginas, ${textPages} con texto, ${imageCount} imágenes, índice ${outline ? 'sí' : 'no'}`);
    } finally {
      await pdf.close();
    }
  }

  /** Convierte las imágenes a PNG (reducidas a `IMAGE_MAX_WIDTH`) y las guarda en el almacén. */
  private async storeImages(raw: RawPageImage[]): Promise<WorkerPageImage[]> {
    const stored: WorkerPageImage[] = [];
    for (const image of raw) {
      const { data, info } = await sharp(Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength), {
        raw: { width: image.width, height: image.height, channels: 4 },
      })
        .resize({ width: IMAGE_MAX_WIDTH, withoutEnlargement: true })
        .png({ compressionLevel: 9, palette: true })
        .toBuffer({ resolveWithObject: true });
      const fileId = randomUUID();
      const storageKey = storageKeyFor(fileId);
      await this.disk.put(storageKey, data, { contentType: 'image/png' });
      stored.push({ page: image.page, position: image.position, fileId, storageKey, width: info.width, height: info.height, sizeBytes: data.length });
    }
    return stored;
  }

  private rpc<T>(pattern: string, payload: unknown): Promise<T> {
    return firstValueFrom(this.content.send<T>(pattern, payload).pipe(timeout(RPC_TIMEOUT_MS)));
  }
}
