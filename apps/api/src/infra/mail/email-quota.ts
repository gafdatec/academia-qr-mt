import { type PrismaClient, requireAcademyId } from '@alq/database';
import { emailQuotaOf, limaInstant, limaToday } from '@alq/shared';

export interface EmailQuota {
  /** Emails per month of its plan. */
  limit: number;
  /** Sent since the first day of the Lima month. */
  used: number;
  /** YYYY-MM. */
  month: string;
}

/**
 * B42 · quota of the current academy (pool only). The plan counts like in `readPoolPlan`: without
 * something paid it is the trial, whatever the status says.
 */
export async function readEmailQuota(
  db: Pick<PrismaClient, 'academy' | 'emailOutbox'>,
  now: Date,
): Promise<EmailQuota> {
  const month = limaToday(now).slice(0, 7);
  const [academy, used] = await Promise.all([
    db.academy.findUniqueOrThrow({
      where: { id: requireAcademyId() },
      select: { status: true, plan: true, paidUntil: true },
    }),
    db.emailOutbox.count({
      where: { status: 'SENT', sentAt: { gte: limaInstant(`${month}-01`, '00:00') } },
    }),
  ]);
  const paid = academy.status !== 'TRIAL' && academy.paidUntil !== null;
  return { limit: emailQuotaOf(paid ? academy.plan : null), used, month };
}
