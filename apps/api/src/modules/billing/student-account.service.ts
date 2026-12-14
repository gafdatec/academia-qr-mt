import {
  type AccountStatusName,
  addDaysIso,
  centsToMoney,
  discountCents,
  type EnrollmentBillingDto,
  limaClock,
  type StudentAccountDto,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { type AccessContext, isStaff } from '../../common/auth/access-context.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { nextPeriodStart } from '../enrollments/enrollments.mapper.js';
import { studentNotFound } from '../people/people.db.js';
import { fromDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { cents, creditCents } from './billing.db.js';
import { CHARGE_SELECT, PAYMENT_SELECT, toChargeDto, toPaymentDto } from './billing.mapper.js';

/** Closed charges and payments shown with the account (most recent first). */
const HISTORY = 24;

/**
 * `GET /students/:id/billing` (ARQUITECTURA §7.3): what the student owes, what was paid, the
 * credit and the next payment date. Staff in scope and the student's guardians (without
 * internal payment notes); the `billing` resource is not granted to the STUDENT role.
 */
@Injectable()
export class StudentAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async get(ctx: AccessContext, studentId: string): Promise<StudentAccountDto> {
    const db = this.prisma.client;
    const student = await db.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true, site: { select: { paymentGraceDays: true, dueSoonReminderDays: true } } },
    });
    if (!student) throw studentNotFound();
    const today = limaClock(this.clock.now()).date;
    const staff = isStaff(ctx);
    const [open, closed, payments, enrollments, credit] = await Promise.all([
      db.charge.findMany({
        where: { studentId, status: { in: ['PENDING', 'PARTIALLY_PAID'] } },
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
        select: CHARGE_SELECT,
      }),
      db.charge.findMany({
        where: { studentId, status: { notIn: ['PENDING', 'PARTIALLY_PAID'] } },
        orderBy: [{ dueDate: 'desc' }, { id: 'desc' }],
        take: HISTORY,
        select: CHARGE_SELECT,
      }),
      db.payment.findMany({
        where: { studentId },
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        take: HISTORY,
        select: PAYMENT_SELECT,
      }),
      db.enrollment.findMany({
        where: { studentId, group: { deletedAt: null } },
        orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
        take: 10,
        select: {
          id: true,
          status: true,
          discountAmount: true,
          discountPercent: true,
          billingAnchorDate: true,
          billingPeriodsIssued: true,
          group: { select: { name: true } },
          feePlan: {
            select: { id: true, name: true, amount: true, billingMode: true, dueDay: true },
          },
        },
      }),
      creditCents(db, studentId),
    ]);

    const charges = open.map((c) => toChargeDto(c, today, staff));
    const overdue = charges.filter((c) => c.overdue);
    const soon = addDaysIso(today, student.site.dueSoonReminderDays);
    const sum = (list: typeof charges) => list.reduce((acc, c) => acc + cents(c.balance), 0);
    // B13: money still to pay that is not overdue yet, by date. Without a plan, the balance of a
    // charge not overdue; with a plan, every part not paid nor overdue (also the later parts of a
    // charge whose first part is already overdue).
    const dues = charges
      .flatMap((c) =>
        c.installments.length > 0
          ? c.installments
              .filter((i) => i.status === 'PENDING' || i.status === 'PARTIAL')
              .map((i) => ({ date: i.dueDate, cents: cents(i.amount) - cents(i.paid) }))
          : c.overdue
            ? []
            : [{ date: c.dueDate, cents: cents(c.balance) }],
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    const status: AccountStatusName =
      overdue.length > 0 ? 'OVERDUE' : dues.some((d) => d.date <= soon) ? 'DUE_SOON' : 'UP_TO_DATE';

    const billing: EnrollmentBillingDto[] = enrollments.map((e) => {
      const base = e.feePlan ? cents(e.feePlan.amount) : null;
      return {
        enrollmentId: e.id,
        groupName: e.group.name,
        status: e.status,
        feePlan: e.feePlan
          ? { id: e.feePlan.id, name: e.feePlan.name, amount: e.feePlan.amount.toFixed(2) }
          : null,
        discountAmount: e.discountAmount.toFixed(2),
        discountPercent: e.discountPercent,
        netMonthlyFee:
          base === null
            ? null
            : centsToMoney(
                base -
                  discountCents(base, {
                    amountCents: cents(e.discountAmount),
                    percent: e.discountPercent,
                  }),
              ),
        billingAnchorDate: fromDbDate(e.billingAnchorDate),
        nextPeriodStart: nextPeriodStart(e),
      };
    });

    // Next payment date: the oldest money not overdue yet, else the next period to issue.
    const next = dues[0];
    const nextPeriod = billing
      .filter((b) => b.status === 'ACTIVE' && b.nextPeriodStart && b.netMonthlyFee !== '0.00')
      .sort((a, b) => (a.nextPeriodStart ?? '').localeCompare(b.nextPeriodStart ?? ''))[0];
    return {
      studentId,
      status,
      overdueCharges: overdue.length,
      overdueAmount: centsToMoney(overdue.reduce((acc, c) => acc + cents(c.overdueAmount), 0)),
      pendingAmount: centsToMoney(sum(charges)),
      creditBalance: centsToMoney(credit),
      nextDueDate: next?.date ?? nextPeriod?.nextPeriodStart ?? null,
      nextDueAmount: (next ? centsToMoney(next.cents) : null) ?? nextPeriod?.netMonthlyFee ?? null,
      enrollments: billing,
      charges: [...charges, ...closed.map((c) => toChargeDto(c, today, staff))],
      payments: payments.map((p) => toPaymentDto(p, staff)),
    };
  }
}
