import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';

const ERROR_LOG_INTERVAL_MS = 30_000;

export function buildRedisOptions(config: AppConfig): RedisOptions {
  return {
    keyPrefix: config.REDIS_KEY_PREFIX,
    lazyConnect: true, // connects on the first command (no socket during tests or cold starts)
    connectTimeout: 2_000,
    commandTimeout: 1_000, // Redis is a cache, never block a request on it
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 2_000),
  };
}

/**
 * Redis is NOT a source of truth (ARQUITECTURA §10): callers must catch errors and fall back
 * to Postgres. Commands fail fast (1 s) when Redis is down.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private lastErrorLog = 0;
  readonly client: Redis;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.client = new Redis(config.REDIS_URL, buildRedisOptions(config));
    // Without a listener, ioredis emits unhandled 'error' events. Log at most every 30 s.
    this.client.on('error', (error: Error) => {
      const now = Date.now();
      if (now - this.lastErrorLog < ERROR_LOG_INTERVAL_MS) return;
      this.lastErrorLog = now;
      this.logger.warn(`redis error (${error.name}:${errorCode(error) ?? 'n/a'})`);
    });
  }

  /** PING with the command timeout. Never throws; returns latency in ms or null when down. */
  async ping(): Promise<number | null> {
    const started = performance.now();
    try {
      const reply = await this.client.ping();
      return reply === 'PONG' ? Math.round(performance.now() - started) : null;
    } catch {
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status === 'wait' || this.client.status === 'end') {
      this.client.disconnect();
      return;
    }
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}

function errorCode(error: Error): string | undefined {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}
