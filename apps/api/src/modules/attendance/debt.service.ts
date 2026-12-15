import { addDaysIso, type DebtSummaryDto } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { academyKey } from '../../infra/redis/academy-key.js';
import { RedisService } from '../../infra/redis/redis.service.js';

const TTL_SECONDS = 600;
const key = (studentId: string) => academyKey(`debt:${studentId}`);

interface Cached {
  cutoff: string;
  summary: DebtSummaryDto;
}

/**
 * Overdue debt of a student (ARQUITECTURA §7.3): PENDING / PARTIALLY_PAID charges whose
 * `due_date + paymentGraceDays < today (Lima)`; with a payment plan (B13) only the parts whose
 * date passed (SQL `charge_overdue_amount`). Debt is an ALERT only, it never blocks
 * attendance. Cached 10 min in Redis (`debt:{studentId}`, keyed by the cut-off date so a new
 * day never reuses yesterday's answer); Redis failures fall back to Postgres. Billing (B10)
 * MUST call {@link invalidate} after creating, paying, voiding or cancelling charges.
 */
@Injectable()
export class DebtService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async summary(studentId: string, today: string, graceDays: number): Promise<DebtSummaryDto> {
    const cutoff = addDaysIso(today, -graceDays);
    const cached = await this.read(studentId);
    if (cached?.cutoff === cutoff) return cached.summary;
    const rows = await this.prisma.client.$queryRaw<{ n: number; total: string }[]>`
      SELECT (count(*) FILTER (WHERE x.od > 0))::int AS n,
             coalesce(sum(x.od), 0)::numeric(12, 2)::text AS total
      FROM (
        SELECT charge_overdue_amount(id, amount - discount, amount_paid, due_date, ${cutoff}::date) AS od
        FROM charges
        WHERE student_id = ${studentId}::uuid
          AND status IN ('PENDING', 'PARTIALLY_PAID')
      ) x`;
    const n = rows[0]?.n ?? 0;
    const summary: DebtSummaryDto = {
      hasOverdue: n > 0,
      overdueCharges: n,
      overdueAmount: rows[0]?.total ?? '0.00',
    };
    await this.write(studentId, { cutoff, summary });
    return summary;
  }

  async invalidate(studentId: string): Promise<void> {
    try {
      await this.redis.client.del(key(studentId));
    } catch {
      // Redis is a cache: a stale entry expires in TTL_SECONDS at most.
    }
  }

  private async read(studentId: string): Promise<Cached | null> {
    try {
      const raw = await this.redis.client.get(key(studentId));
      return raw ? (JSON.parse(raw) as Cached) : null;
    } catch {
      return null;
    }
  }

  private async write(studentId: string, value: Cached): Promise<void> {
    try {
      await this.redis.client.set(key(studentId), JSON.stringify(value), 'EX', TTL_SECONDS);
    } catch {
      // ignore: Postgres stays the source of truth
    }
  }
}
