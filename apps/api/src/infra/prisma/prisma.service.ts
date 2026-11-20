import { createPrismaClient, type PrismaClient } from '@alq/database';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';

export const DB_PING_TIMEOUT_MS = 2_000;

/**
 * Owns the single Prisma client of the process (lazy connection, small pg pool).
 * Inject `PrismaService` and use `.client` — do not create other clients in the API.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  readonly client: PrismaClient;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.client = createPrismaClient(config.DATABASE_URL, { poolMax: config.DATABASE_POOL_MAX });
  }

  /** `SELECT 1` with a hard timeout. Never throws; returns latency in ms or null when down. */
  async ping(timeoutMs = DB_PING_TIMEOUT_MS): Promise<number | null> {
    const started = performance.now();
    try {
      await withTimeout(this.client.$queryRaw`SELECT 1`, timeoutMs);
      return Math.round(performance.now() - started);
    } catch (error) {
      this.logger.warn(`database ping failed (${describe(error)})`);
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Error summary without connection strings or query parameters. */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'UnknownError';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? `${error.name}:${code}` : error.name;
}
