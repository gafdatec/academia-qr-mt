import { runGlobal, runInAcademy } from '@alq/database';
import { ACADEMY_SLUG_RE } from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';
import { ThrottledWarn } from '../redis/throttled-warn.js';
import { PrismaService } from './prisma.service.js';

export interface ResolvedAcademy {
  id: string;
  slug: string;
  /** Commercial name (emails and legal texts of a pool). */
  name: string;
}

/** Scheduled jobs of a pool (CHECK of `academy_jobs.job`). */
export type AcademyJobName = 'billing' | 'reminders' | 'maintenance' | 'purge';

/** Cached value: `<uuid>|<name>`. */
const CACHED = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\|(.+)$/s;
const FOUND_SECONDS = 60;
/** Short: an academy created right after someone tried its address must open at once. */
const MISSING_SECONDS = 10;
const MISSING = '-';

/**
 * B40 (ADR-0001 §4) · subdomain → academy, cached in Redis (`academy:slug:<slug>`, id and name) with
 * a Postgres fallback. An unknown slug and an academy being deleted (DELETING) answer the same
 * `null`. Suspension is not decided here (see SubscriptionService). Rejects when the database is
 * down and nothing is cached.
 *
 * B41 · also the only place of the API that lists academies (identity only, through SECURITY
 * DEFINER functions) and opens the scope of one of them for background work.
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
      const found = cached ? CACHED.exec(cached) : null;
      if (found) return { id: found[1] ?? '', slug, name: found[2] ?? '' };
    } catch (error) {
      this.cacheWarn.warn('read', error, 'reading Postgres');
    }
    const academy = await this.lookup(slug);
    try {
      const value = academy ? `${academy.id}|${academy.name}` : MISSING;
      await this.redis.client.set(key, value, 'EX', academy ? FOUND_SECONDS : MISSING_SECONDS);
    } catch (error) {
      this.cacheWarn.warn('write', error, 'the next request reads Postgres again');
    }
    return academy;
  }

  /** F41: the next request asks Postgres again (an academy was just created at this address). */
  async forget(slug: string): Promise<void> {
    try {
      await this.redis.client.del(`academy:slug:${slug}`);
    } catch (error) {
      this.cacheWarn.warn('clear', error, 'the old answer may be served for some seconds');
    }
  }

  /** Runs `fn` for `academy`, with its subdomain and name in the scope. */
  run<T>(academy: ResolvedAcademy, fn: () => T): T {
    return runInAcademy(academy.id, fn, academy.slug, academy.name);
  }

  /** Academies whose `job` is not done on `today` (Lima) nor running; repeated failures last. */
  forJob(job: AcademyJobName, today: string): Promise<ResolvedAcademy[]> {
    return runGlobal(
      `academies for ${job}`,
      () => this.prisma.client.$queryRaw<ResolvedAcademy[]>`
        SELECT id::text AS id, slug, name FROM public.alq_academies_for_job(${job}, ${today}::date)`,
    );
  }

  /** Academies with emails due now, the one that waits longest first. */
  withDueEmail(limit: number): Promise<ResolvedAcademy[]> {
    return runGlobal(
      'academies with due email',
      () => this.prisma.client.$queryRaw<ResolvedAcademy[]>`
        SELECT id::text AS id, slug, name FROM public.alq_academies_with_due_email(${limit}::int)`,
    );
  }

  private async lookup(slug: string): Promise<ResolvedAcademy | null> {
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
      db.academy.findUnique({ where: { id }, select: { status: true, name: true } }),
    );
    return row && row.status !== 'DELETING' ? { id, slug, name: row.name } : null;
  }
}
