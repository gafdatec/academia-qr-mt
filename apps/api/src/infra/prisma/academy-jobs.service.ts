import { currentAcademyScope } from '@alq/database';
import { limaClock, type PoolRunResultDto } from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import {
  AcademyDirectory,
  type AcademyJobName,
  type ResolvedAcademy,
} from './academy-directory.service.js';
import { PrismaService } from './prisma.service.js';

/** New academies start until then; below the 300 s the cron service waits for an answer. */
export const JOB_BUDGET_MS = 240_000;
/** A run that died keeps its academy this long; far above what one academy needs. */
const LEASE_SECONDS = 900;

/**
 * B41 (ADR-0001 §6) · a scheduled job of a pool runs once per academy and Lima day, one academy
 * after another, each in its own scope (RLS). `academy_jobs` holds a lease (two schedulers never
 * run the same academy at once), what is done today (a repeated call goes on where the last one
 * stopped) and the failures in a row. One failing academy never stops the rest: it is tried again
 * in the next call. A request that names its academy (dedicated installation, or `X-Academy` by
 * hand) runs the job for that academy only, always, as before B41.
 */
@Injectable()
export class AcademyJobs {
  private readonly logger = new Logger(AcademyJobs.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: AcademyDirectory,
    private readonly clock: Clock,
  ) {}

  async run<T extends object>(
    job: AcademyJobName,
    fn: () => Promise<T>,
    budgetMs = JOB_BUDGET_MS,
  ): Promise<T | PoolRunResultDto> {
    return currentAcademyScope()?.academyId ? fn() : this.runPool(job, fn, budgetMs);
  }

  /** Every academy of the pool that still needs `job` today. */
  async runPool(
    job: AcademyJobName,
    fn: () => Promise<object>,
    budgetMs = JOB_BUDGET_MS,
  ): Promise<PoolRunResultDto> {
    const deadline = Date.now() + budgetMs;
    const today = limaClock(this.clock.now()).date;
    const academies = await this.directory.forJob(job, today);
    const out: PoolRunResultDto = {
      scope: 'pool',
      job,
      academiesDone: 0,
      academiesFailed: 0,
      academiesPending: 0,
      totals: {},
    };
    for (const [i, academy] of academies.entries()) {
      if (Date.now() >= deadline) {
        out.academiesPending = academies.length - i;
        break;
      }
      const result = await this.one(job, academy, today, fn);
      if (result === 'failed') out.academiesFailed += 1;
      else if (result !== 'busy') {
        out.academiesDone += 1;
        addCounts(out.totals, result);
      }
    }
    return out;
  }

  private async one(
    job: AcademyJobName,
    academy: ResolvedAcademy,
    today: string,
    fn: () => Promise<object>,
  ): Promise<object | 'busy' | 'failed'> {
    try {
      return await this.directory.run(academy, async () => {
        const lease = await this.claim(job, today);
        if (!lease) return 'busy' as const;
        try {
          const result = await fn();
          await this.close(job, lease, today, null);
          return result;
        } catch (error) {
          await this.close(job, lease, null, describe(error));
          throw error;
        }
      });
    } catch (error) {
      // Id and error class only: a message can carry personal data.
      this.logger.error(`${job} failed for academy ${academy.id} (${describe(error)})`);
      return 'failed';
    }
  }

  /** The lease (its start, the proof of ownership) or null when another run got there first. */
  private async claim(job: AcademyJobName, today: string): Promise<Date | null> {
    const rows = await this.prisma.client.$queryRaw<{ started_at: Date }[]>`
      INSERT INTO academy_jobs AS j (job, started_at, lease_until)
      VALUES (${job}, now(), now() + make_interval(secs => ${LEASE_SECONDS}::double precision))
      ON CONFLICT (academy_id, job) DO UPDATE
         SET started_at = excluded.started_at, lease_until = excluded.lease_until
       WHERE j.completed_on IS DISTINCT FROM ${today}::date
         AND (j.lease_until IS NULL OR j.lease_until <= now())
      RETURNING started_at`;
    return rows[0]?.started_at ?? null;
  }

  private async close(
    job: AcademyJobName,
    lease: Date,
    completedOn: string | null,
    failure: string | null,
  ): Promise<void> {
    await this.prisma.client.$executeRaw`
      UPDATE academy_jobs
         SET lease_until = NULL, finished_at = now(),
             completed_on = coalesce(${completedOn}::date, completed_on),
             failures = CASE WHEN ${failure}::text IS NULL THEN 0 ELSE failures + 1 END,
             last_error = ${failure}
       WHERE job = ${job} AND started_at = ${lease}`;
  }
}

function addCounts(totals: Record<string, number>, result: object): void {
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'number') totals[key] = (totals[key] ?? 0) + value;
  }
}

function describe(error: unknown): string {
  return (error instanceof Error ? error.name : 'unknown').slice(0, 60);
}
