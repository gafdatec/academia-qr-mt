import { runGlobal, runInAcademy } from '@alq/database';
import { ACADEMY_SLUG_RE } from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';
import { ThrottledWarn } from '../redis/throttled-warn.js';
import { PrismaService } from './prisma.service.js';

export interface ResolvedAcademy {
  id: string;
  slug: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FOUND_SECONDS = 60;
/** Short: an academy created right after someone tried its address must open at once. */
const MISSING_SECONDS = 10;
const MISSING = '-';

/**
 * B40 (ADR-0001 §4) · subdomain → academy, cached in Redis (`academy:slug:<slug>`, ids only) with
 * a Postgres fallback. An unknown slug and an academy being deleted (DELETING) answer the same
 * `null`. Suspension is not decided here (see SubscriptionService). Rejects when the database is
 * down and nothing is cached.
 */
@Injectable()
export class AcademyDirectory {
  private readonly cacheWarn = new ThrottledWarn(
    new Logger(AcademyDirectory.name),
    'cache academy:slug',
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async resolve(slug: string): Promise<ResolvedAcademy | null> {
    if (!ACADEMY_SLUG_RE.test(slug)) return null;
    const key = `academy:slug:${slug}`;
    try {
      const cached = await this.redis.client.get(key);
      if (cached === MISSING) return null;
      if (cached && UUID.test(cached)) return { id: cached, slug };
    } catch (error) {
      this.cacheWarn.warn('read', error, 'reading Postgres');
    }
    const id = await this.lookup(slug);
    try {
      await this.redis.client.set(key, id ?? MISSING, 'EX', id ? FOUND_SECONDS : MISSING_SECONDS);
    } catch (error) {
      this.cacheWarn.warn('write', error, 'the next request reads Postgres again');
    }
    return id ? { id, slug } : null;
  }

  private async lookup(slug: string): Promise<string | null> {
    const db = this.prisma.client;
    const rows = await runGlobal(
      'academy of a subdomain',
      () =>
        db.$queryRaw<{ id: string | null }[]>`SELECT public.alq_academy_id(${slug})::text AS id`,
    );
    const id = rows[0]?.id;
    if (!id) return null;
    // RLS only shows an academy to itself.
    const row = await runInAcademy(id, () =>
      db.academy.findUnique({ where: { id }, select: { status: true } }),
    );
    return row && row.status !== 'DELETING' ? id : null;
  }
}
