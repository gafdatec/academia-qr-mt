import {
  type EnrollmentDto,
  type EnrollmentEndData,
  type EnrollmentUpdateData,
  limaToday,
  moneyToCents,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { billingHorizon, issuePeriods, lockBilling, settle } from '../billing/billing.db.js';
import type { Tx } from '../people/people.db.js';
import { auditDiff, fromDbDate, toDbDate } from '../people/people.mapper.js';
import { invalidField } from '../students/students.rules.js';
import {
  checkPlanAndDiscount,
  enrollmentEnded,
  groupNotActive,
  lockEnrollment,
  enrollmentNotFound as notFound,
  studentNotActive,
} from './enrollment-rules.js';
import {
  enrollmentSnapshot,
  nextPeriodStart,
  readEnrollment,
  toEnrollmentDto,
} from './enrollments.mapper.js';

/**
 * Changes to an open enrollment: fee plan / discount, pause ↔ resume, end (terminal).
 * The group never changes: end the enrollment and create a new one.
 * B10 billing: changes of plan or discount apply to the periods issued afterwards. Resuming
 * after periods were skipped while PAUSED (or adding the first plan) restarts the monthly cycle
 * on the resume day; due periods are issued right away.
 */
@Injectable()
export class EnrollmentChangesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
  ) {}

  async update(
    ctx: AccessContext,
    id: string,
    input: EnrollmentUpdateData,
    meta: RequestMeta,
  ): Promise<EnrollmentDto> {
    // Lock order: billing (per student) → enrollment row (same as payments and the cron).
    const owner = await this.prisma.client.enrollment.findUnique({
      where: { id },
      select: { studentId: true },
    });
    if (!owner) throw notFound();
    const dto = await this.prisma.client.$transaction(async (tx) => {
      await lockBilling(tx, owner.studentId);
      const e = await lockEnrollment(tx, ctx, id);
      if (e.status === 'ENDED') throw enrollmentEnded();
      const feePlanId = input.feePlanId === undefined ? e.feePlanId : input.feePlanId;
      // One kind of discount: setting one clears the other unless both are sent.
      const discountAmount =
        input.discountAmount ?? ((input.discountPercent ?? 0) > 0 ? '0.00' : e.discountAmount);
      const discountPercent =
        input.discountPercent ??
        (input.discountAmount !== undefined && moneyToCents(input.discountAmount) > 0
          ? 0
          : e.discountPercent);
      const discountReason =
        moneyToCents(discountAmount) === 0 && discountPercent === 0
          ? null
          : input.discountReason === undefined
            ? e.discountReason
            : input.discountReason;
      const plan = await checkPlanAndDiscount(tx, ctx, {
        siteId: e.siteId,
        feePlanId,
        newlyChosen: feePlanId !== e.feePlanId,
        discountAmount,
        discountPercent,
        discountReason,
      });
      if (input.status === 'ACTIVE' && e.status === 'PAUSED') {
        const student = await tx.student.findUniqueOrThrow({
          where: { id: e.studentId },
          select: { status: true },
        });
        const group = await tx.group.findUniqueOrThrow({
          where: { id: e.groupId },
          select: { status: true, deletedAt: true },
        });
        if (student.status !== 'ACTIVE') throw studentNotActive();
        if (group.status !== 'ACTIVE' || group.deletedAt) throw groupNotActive();
      }
      const before = await readEnrollment(tx, id);
      const status = input.status ?? e.status;
      const today = limaToday();
      const restart =
        status === 'ACTIVE' &&
        plan !== null &&
        (restartsOnResume(e, plan, input.status, today) || firstPlanLate(e, today));
      // ISO dates compare as strings; the anchor never goes before the start date.
      const anchor = [today, fromDbDate(e.startDate)].sort()[1] ?? today;
      await tx.enrollment.update({
        where: { id },
        data: {
          feePlanId,
          discountAmount,
          discountPercent,
          discountReason,
          status: input.status,
          ...(restart ? { billingAnchorDate: toDbDate(anchor), billingPeriodsIssued: 0 } : {}),
        },
      });
      if (status === 'ACTIVE' && plan) {
        const site = await tx.site.findUniqueOrThrow({
          where: { id: e.siteId },
          select: { dueSoonReminderDays: true },
        });
        const issued = await issuePeriods(tx, id, {
          until: billingHorizon(today, site.dueSoonReminderDays),
        });
        if (issued.length > 0) await settle(tx, e.studentId);
      }
      const after = await readEnrollment(tx, id);
      const diff = auditDiff(enrollmentSnapshot(before), enrollmentSnapshot(after));
      if (Object.keys(diff.after).length > 0) {
        await this.record(tx, ctx, meta, {
          action: 'UPDATE',
          entity: 'enrollment',
          entityId: id,
          siteId: e.siteId,
          before: diff.before,
          after: diff.after,
        });
      }
      return toEnrollmentDto(after);
    });
    await this.debts.invalidate(owner.studentId);
    return dto;
  }

  /** ENDED is terminal; the end date defaults to today (or the start date if still ahead). */
  async end(
    ctx: AccessContext,
    id: string,
    input: EnrollmentEndData,
    meta: RequestMeta,
  ): Promise<EnrollmentDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const e = await lockEnrollment(tx, ctx, id);
      if (e.status === 'ENDED') throw enrollmentEnded();
      const start = fromDbDate(e.startDate);
      const today = limaToday();
      // ISO dates compare as strings (Math.max would coerce them to NaN).
      const latest = [today, start].sort()[1] ?? today;
      const endDate = input.endDate ?? latest;
      if (endDate < start) throw invalidField('endDate', 'must not be before the start date');
      if (endDate > latest) throw invalidField('endDate', 'must not be in the future');
      await tx.enrollment.update({
        where: { id },
        // B13: the instant matters (offline captures taken before it still count).
        data: { status: 'ENDED', endDate: toDbDate(endDate), endedAt: this.clock.now() },
      });
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'enrollment',
        entityId: id,
        siteId: e.siteId,
        before: { status: e.status, endDate: null },
        after: { status: 'ENDED', endDate, ...(input.reason ? { reason: input.reason } : {}) },
      });
      return toEnrollmentDto(await readEnrollment(tx, id));
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}

/**
 * Resuming (PAUSED → ACTIVE) when the next period to issue already started: periods that began
 * while paused are not charged, and the cycle restarts on the resume day.
 */
function restartsOnResume(
  e: { status: string; billingAnchorDate: Date; billingPeriodsIssued: number },
  plan: { billingMode: string; dueDay: number | null },
  requested: string | undefined,
  today: string,
): boolean {
  if (requested !== 'ACTIVE' || e.status !== 'PAUSED') return false;
  const next = nextPeriodStart({ ...e, status: 'ACTIVE', feePlan: plan });
  return next !== null && next < today;
}

/** The first plan added to an enrollment whose anchor is already past: bill from today. */
function firstPlanLate(
  e: { feePlanId: string | null; billingAnchorDate: Date; billingPeriodsIssued: number },
  today: string,
): boolean {
  return !e.feePlanId && e.billingPeriodsIssued === 0 && fromDbDate(e.billingAnchorDate) < today;
}
