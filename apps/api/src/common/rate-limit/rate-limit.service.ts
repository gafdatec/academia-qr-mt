import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { scopedKey } from '../../infra/redis/academy-key.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { MemoryRateStore } from './memory-store.js';

export interface RateLimitRule {
  /** Bucket name, e.g. "login". Keys: `a:<academyId>:rl:<name>:<identity>` (+ Redis prefix). */
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

/** Hashes identifiers that are personal data (emails, usernames) before using them as keys. */
export function hashIdentity(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 32);
}

/**
 * Fixed-window rate limiter on Redis (`INCR` + `EXPIRE NX`, atomic in MULTI). Redis is not a
 * source of truth: when it fails the limiter degrades to per-instance memory counters instead
 * of letting traffic through unlimited or failing the request.
 */
@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly memory = new MemoryRateStore();

  constructor(private readonly redis: RedisService) {}

  async hit(rule: RateLimitRule, identity: string): Promise<RateLimitResult> {
    // B41: each academy of a pool has its own counters (also the fallback in memory).
    const key = scopedKey(`rl:${rule.name}:${identity}`);
    const { count, ttlSeconds } = await this.increment(key, rule.windowSeconds);
    return {
      allowed: count <= rule.limit,
      count,
      retryAfterSeconds: Math.max(1, ttlSeconds),
    };
  }

  private async increment(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; ttlSeconds: number }> {
    try {
      const replies = await this.redis.client
        .multi()
        .incr(key)
        .expire(key, windowSeconds, 'NX')
        .ttl(key)
        .exec();
      const count = Number(replies?.[0]?.[1]);
      const ttl = Number(replies?.[2]?.[1]);
      if (!replies || replies.some(([error]) => error) || !Number.isFinite(count)) {
        throw new Error('unexpected MULTI reply');
      }
      return { count, ttlSeconds: ttl > 0 ? ttl : windowSeconds };
    } catch (error) {
      this.logger.warn(`rate limit falling back to memory (${(error as Error).name})`);
      return this.memory.hit(key, windowSeconds);
    }
  }
}
