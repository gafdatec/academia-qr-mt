import { type BillingRunResultDto, limaClock, periodOf } from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { fromDbDate } from '../people/people.mapper.js';
import { billingHorizon, issuePeriods, lockBilling, settle } from './billing.db.js';

/**
 * Daily job (`POST /cron/billing`, 00:05 Lima): issues the monthly periods that start within the
 * horizon (7 days, or the site's reminder days if longer) for every ACTIVE enrollment with a
 * plan, then applies the student's credit. One transaction per enrollment; idempotent (a second
 * run the same day issues nothing). One failing enrollment never stops the rest.
 */
@Injectable()
export class BillingCronService {
  private readonly logger = new Logger(BillingCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
  ) {}

  async run(): Promise<BillingRunResultDto> {
    const today = limaClock(this.clock.now()).date;
    const rows = await this.prisma.client.enrollment.findMany({
      where: {
        status: 'ACTIVE',
        feePlanId: { not: null },
        student: { deletedAt: null },
        group: { site: { deletedAt: null } },
      },
      select: {
        id: true,
        studentId: true,
        billingAnchorDate: true,
        billingPeriodsIssued: true,
        feePlan: { select: { billingMode: true, dueDay: true } },
        group: { select: { site: { select: { dueSoonReminderDays: true } } } },
      },
      orderBy: { id: 'asc' },
    });
    let enrollments = 0;
    let issued = 0;
    let failures = 0;
    for (const e of rows) {
      if (!e.feePlan) continue;
      const until = billingHorizon(today, e.group.site.dueSoonReminderDays);
      const next = periodOf(e.feePlan, fromDbDate(e.billingAnchorDate), e.billingPeriodsIssued);
      if (!next || next.start > until) continue;
      enrollments++;
      try {
        const ids = await this.prisma.client.$transaction(async (tx) => {
          await lockBilling(tx, e.studentId);
          const created = await issuePeriods(tx, e.id, { until });
          if (created.length > 0) await settle(tx, e.studentId);
          return created;
        });
        issued += ids.length;
        if (ids.length > 0) await this.debts.invalidate(e.studentId);
      } catch (error) {
        failures++;
        // Ids only: no personal data in the logs.
        this.logger.error(
          `billing run failed for enrollment ${e.id} (${error instanceof Error ? error.name : 'unknown'})`,
        );
      }
    }
    return { today, enrollments, chargesIssued: issued, failures };
  }
}
