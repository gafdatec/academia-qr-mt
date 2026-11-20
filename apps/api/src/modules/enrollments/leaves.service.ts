import {
  addDaysIso,
  LEAVE_MAX_DAYS,
  LEAVE_MAX_DAYS_AHEAD,
  LEAVE_MAX_DAYS_BACK,
  type LeaveCancelData,
  type LeaveCreateData,
  type LeaveDto,
  type LeaveEndEarlyData,
  type LeaveResultDto,
  leaveDays,
  limaClock,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, isStaff, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { AuditService } from '../audit/audit.service.js';
import { lockBilling } from '../billing/billing.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { invalidField } from '../students/students.rules.js';
import {
  enrollmentEnded,
  lockEnrollment,
  enrollmentNotFound as notFound,
} from './enrollment-rules.js';
import { afterShift, shiftBilling } from './leave-billing.js';
import {
  LEAVE_SELECT,
  leaveNotFound,
  leaveNotOpen,
  notifyLeave,
  toLeaveDto,
} from './leaves.mapper.js';

/**
 * B13 leaves (descanso por lesión u otro motivo, client feedback of 16-nov-2026). A leave
 * belongs to one ACTIVE enrollment: on its days the student has no class (scanner and manual
 * records answer STUDENT_ON_LEAVE, expected sessions skip them) and the monthly cycle moves the
 * same number of days (`shiftBilling`). Ending early or cancelling gives the unused days back.
 * Lock order as everywhere: billing (student) → enrollment row → charges.
 */
@Injectable()
export class LeavesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
  ) {}

  private today(): string {
    return limaClock(this.clock.now()).date;
  }

  /** Staff in scope and the student's family (without the reason). */
  async list(ctx: AccessContext, enrollmentId: string): Promise<LeaveDto[]> {
    const enrollment = await this.prisma.client.enrollment.findFirst({
      where: { id: enrollmentId, student: { AND: [studentVisibleWhere(ctx)], deletedAt: null } },
      select: { id: true },
    });
    if (!enrollment) throw notFound();
    const rows = await this.prisma.client.enrollmentLeave.findMany({
      where: { enrollmentId },
      orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
      take: 50,
      select: LEAVE_SELECT,
    });
    const today = this.today();
    return rows.map((r) => toLeaveDto(r, today, isStaff(ctx)));
  }

  async create(
    ctx: AccessContext,
    enrollmentId: string,
    input: LeaveCreateData,
    meta: RequestMeta,
  ): Promise<LeaveResultDto> {
    const today = this.today();
    const days = leaveDays(input.startDate, input.endDate);
    if (days > LEAVE_MAX_DAYS) {
      throw invalidField('endDate', `a leave lasts at most ${LEAVE_MAX_DAYS} days`);
    }
    if (input.startDate < addDaysIso(today, -LEAVE_MAX_DAYS_BACK)) {
      throw invalidField('startDate', `must be within the last ${LEAVE_MAX_DAYS_BACK} days`);
    }
    if (input.startDate > addDaysIso(today, LEAVE_MAX_DAYS_AHEAD)) {
      throw invalidField('startDate', `must be at most ${LEAVE_MAX_DAYS_AHEAD} days ahead`);
    }
    const studentId = await this.ownerOf(enrollmentId);
    const out = await this.prisma.client.$transaction(async (tx) => {
      await lockBilling(tx, studentId);
      const e = await lockEnrollment(tx, ctx, enrollmentId);
      if (e.status === 'ENDED') throw enrollmentEnded();
      if (e.status === 'PAUSED') {
        throw new AppException(HttpStatus.CONFLICT, 'ENROLLMENT_PAUSED', {
          detail: 'The enrollment is paused: resume it before registering a leave.',
        });
      }
      if (input.startDate < fromDbDate(e.startDate)) {
        throw invalidField('startDate', 'must not be before the start of the enrollment');
      }
      const range = {
        startDate: { lte: toDbDate(input.endDate) },
        endDate: { gte: toDbDate(input.startDate) },
      };
      const overlap = await tx.enrollmentLeave.findFirst({
        where: { enrollmentId, cancelledAt: null, ...range },
        select: { id: true },
      });
      if (overlap) {
        throw new AppException(HttpStatus.CONFLICT, 'LEAVE_OVERLAP', {
          detail: 'The enrollment already has a leave on those dates.',
          extensions: { leaveId: overlap.id },
        });
      }
      const attended = await tx.attendance.count({
        where: {
          studentId: e.studentId,
          groupId: e.groupId,
          sessionDate: { gte: toDbDate(input.startDate), lte: toDbDate(input.endDate) },
        },
      });
      if (attended > 0) {
        throw new AppException(HttpStatus.CONFLICT, 'LEAVE_HAS_ATTENDANCE', {
          detail: 'There are attendance records on those dates: choose other dates.',
          extensions: { attendances: attended },
        });
      }
      const shift = await shiftBilling(tx, enrollmentId, input.startDate, days);
      const row = await tx.enrollmentLeave.create({
        data: {
          enrollmentId,
          studentId: e.studentId,
          siteId: e.siteId,
          startDate: toDbDate(input.startDate),
          endDate: toDbDate(input.endDate),
          reason: input.reason,
          shiftDays: shift.shiftDays,
          createdById: ctx.userId,
        },
        select: LEAVE_SELECT,
      });
      const next = await afterShift(tx, enrollmentId, e.studentId, shift, this.clock.now());
      await notifyLeave(tx, row, next);
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'LEAVE_REGISTERED',
          entity: 'enrollment_leave',
          entityId: row.id,
          siteId: e.siteId,
          after: {
            enrollmentId,
            studentId: e.studentId,
            startDate: input.startDate,
            endDate: input.endDate,
            reason: input.reason,
            shiftDays: shift.shiftDays,
            shiftedCharges: shift.charges,
          },
        },
        meta,
      );
      return {
        leave: toLeaveDto(row, today, true),
        shiftedCharges: shift.charges,
        nextPeriodStart: next,
      };
    });
    await this.debts.invalidate(studentId);
    return out;
  }

  /** The student came back sooner: the days not used are given back to the cycle. */
  endEarly(ctx: AccessContext, id: string, input: LeaveEndEarlyData, meta: RequestMeta) {
    return this.shorten(ctx, id, meta, (leave) => {
      if (input.lastDay < leave.startDate) {
        throw invalidField('lastDay', 'must not be before the start of the leave');
      }
      if (input.lastDay >= leave.endDate) {
        throw invalidField('lastDay', 'must be before the current end of the leave');
      }
      return { lastDay: input.lastDay, reason: null };
    });
  }

  /** Registered by mistake: the whole leave is undone (kept as CANCELLED with its reason). */
  cancel(ctx: AccessContext, id: string, input: LeaveCancelData, meta: RequestMeta) {
    return this.shorten(ctx, id, meta, () => ({ lastDay: null, reason: input.reason }));
  }

  private async shorten(
    ctx: AccessContext,
    id: string,
    meta: RequestMeta,
    decide: (leave: { startDate: string; endDate: string }) => {
      lastDay: string | null;
      reason: string | null;
    },
  ): Promise<LeaveResultDto> {
    const today = this.today();
    const now = this.clock.now();
    const found = await this.prisma.client.enrollmentLeave.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: { studentId: true, enrollmentId: true },
    });
    if (!found) throw leaveNotFound();
    const out = await this.prisma.client.$transaction(async (tx) => {
      await lockBilling(tx, found.studentId);
      await lockEnrollment(tx, ctx, found.enrollmentId);
      const before = await tx.enrollmentLeave.findUniqueOrThrow({
        where: { id },
        select: LEAVE_SELECT,
      });
      const startDate = fromDbDate(before.startDate);
      const endDate = fromDbDate(before.endDate);
      if (before.cancelledAt) throw leaveNotOpen('The leave was cancelled.');
      if (endDate < today) throw leaveNotOpen('The leave already finished.');
      const later = await tx.enrollmentLeave.count({
        where: {
          enrollmentId: before.enrollmentId,
          cancelledAt: null,
          startDate: { gt: before.endDate },
        },
      });
      if (later > 0) throw leaveNotOpen('Change the later leave of this enrollment first.');
      const { lastDay, reason } = decide({ startDate, endDate });
      const used = lastDay ? leaveDays(startDate, lastDay) : 0;
      // Give back the days not used, never more than what the cycle was moved.
      const back = Math.max(0, before.shiftDays - used);
      const shift = await shiftBilling(tx, before.enrollmentId, startDate, -back);
      const row = await tx.enrollmentLeave.update({
        where: { id },
        data: lastDay
          ? { endDate: toDbDate(lastDay), shiftDays: before.shiftDays - shift.shiftDays }
          : {
              cancelledAt: now,
              cancelledById: ctx.userId,
              cancelReason: reason,
              shiftDays: before.shiftDays - shift.shiftDays,
            },
        select: LEAVE_SELECT,
      });
      const next = await afterShift(tx, before.enrollmentId, before.studentId, shift, now);
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'enrollment_leave',
          entityId: id,
          siteId: before.siteId,
          before: { endDate, shiftDays: before.shiftDays, cancelled: false },
          after: {
            endDate: lastDay ?? endDate,
            shiftDays: row.shiftDays,
            cancelled: lastDay === null,
            ...(reason ? { reason } : {}),
          },
        },
        meta,
      );
      return {
        leave: toLeaveDto(row, today, true),
        shiftedCharges: shift.charges,
        nextPeriodStart: next,
      };
    });
    await this.debts.invalidate(found.studentId);
    return out;
  }

  private async ownerOf(enrollmentId: string): Promise<string> {
    const owner = await this.prisma.client.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { studentId: true },
    });
    if (!owner) throw notFound();
    return owner.studentId;
  }
}
