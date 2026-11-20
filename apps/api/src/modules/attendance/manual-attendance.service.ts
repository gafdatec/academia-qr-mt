import {
  ATTENDED_STATUSES,
  type AttendanceCorrectionData,
  type AttendanceDto,
  type AttendanceManualData,
  addDaysIso,
  limaClock,
  limaInstant,
  MANUAL_ATTENDANCE_MAX_DAYS_BACK,
  weekdayOf,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { consumeCredit } from '../class-cancellations/makeup.db.js';
import { fromDbTime, groupNotFound } from '../groups/catalog.db.js';
import { studentNotFound, type Tx } from '../people/people.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';
import { invalidField } from '../students/students.rules.js';
import {
  ATTENDANCE_SELECT,
  type AttendanceRow,
  attendanceSnapshot,
  toAttendanceDto,
} from './attendance.mapper.js';
import { queueAttendanceNotices } from './attendance-notices.js';
import {
  attendanceNotFound,
  clientRefConflict,
  coveringEnrollment,
  lockStudentAttendance,
  notEnrolled,
} from './attendance-rules.js';
import { DebtService } from './debt.service.js';
import { assertStanding, enrollmentStanding } from './enrollment-standing.js';

/** Manual record captured offline (B9): corrected capture instant and the caller's device. */
export interface OfflineCapture {
  capturedAt: Date;
  deviceId: string;
}

/**
 * Manual records (no QR, makeup class with a credit (B10), excused absence) and corrections. Both need a reason,
 * both are audited (CREATE / ATTENDANCE_OVERRIDE). Only PRESENT/LATE records notify guardians.
 */
@Injectable()
export class ManualAttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
    private readonly mail: MailService,
  ) {}

  async create(
    ctx: AccessContext,
    input: AttendanceManualData,
    meta: RequestMeta,
    offline?: OfflineCapture,
  ): Promise<AttendanceDto> {
    const now = this.clock.now();
    const today = limaClock(now).date;
    // Offline (B9): the session is the Lima date of the corrected capture instant.
    const date = offline ? limaClock(offline.capturedAt).date : (input.sessionDate ?? today);
    if (date > today) throw invalidField('sessionDate', 'must not be in the future');
    if (date < addDaysIso(today, -MANUAL_ATTENDANCE_MAX_DAYS_BACK)) {
      throw invalidField(
        'sessionDate',
        `must be within the last ${MANUAL_ATTENDANCE_MAX_DAYS_BACK} days`,
      );
    }
    const db = this.prisma.client;
    const student = await db.student.findFirst({
      where: { AND: [{ id: input.studentId }, scopeWhere(ctx)], deletedAt: null },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        site: {
          select: { id: true, name: true, paymentGraceDays: true, sendAttendanceEmails: true },
        },
      },
    });
    if (!student) throw studentNotFound();
    const group = await db.group.findFirst({
      where: { id: input.groupId, siteId: student.site.id, deletedAt: null },
      select: {
        id: true,
        status: true,
        schedules: {
          where: { weekday: weekdayOf(date) },
          orderBy: { startTime: 'asc' },
          select: { id: true, startTime: true },
          take: 1,
        },
      },
    });
    if (!group) throw groupNotFound();
    const debt = await this.debts.summary(student.id, today, student.site.paymentGraceDays);

    const row = await db.$transaction(async (tx) => {
      await lockStudentAttendance(tx, student.id);
      const replay = await tx.attendance.findUnique({
        where: { clientRef: input.clientRef },
        select: ATTENDANCE_SELECT,
      });
      if (replay) {
        const same =
          replay.studentId === student.id &&
          replay.groupId === group.id &&
          toAttendanceDto(replay, true).sessionDate === date;
        if (!same) throw clientRefConflict();
        return replay;
      }
      if (input.makeupCreditId) {
        // B10 makeup class: any ACTIVE group of the student's site; the credit is the right.
        if (group.status !== 'ACTIVE') throw notEnrolled('The group is not active.');
        // B13: the credit alone is not enough, the student must still be enrolled at the site.
        assertStanding(
          await enrollmentStanding(tx, student.id, student.site.id, date, offline?.capturedAt),
          { id: student.id, firstName: student.firstName, lastName: student.lastName },
        );
      } else {
        const enrollment = await coveringEnrollment(tx, student.id, group.id, date);
        if (!enrollment) {
          throw notEnrolled('The student is not enrolled in this group on that date.');
        }
        if (enrollment.status === 'PAUSED') throw notEnrolled('The enrollment is paused.');
        // B13: an ended enrollment only covers classes that began before it was ended.
        const slotStart = group.schedules[0];
        const classAt =
          offline?.capturedAt ??
          limaInstant(date, slotStart ? fromDbTime(slotStart.startTime) : '12:00');
        if (enrollment.endedAt && classAt.getTime() >= enrollment.endedAt.getTime()) {
          throw notEnrolled('The enrollment was ended before that class.');
        }
        const leave = enrollment.leaves[0];
        if (leave) {
          assertStanding(
            { kind: 'STUDENT_ON_LEAVE', leaveUntil: fromDbDate(leave.endDate) },
            { id: student.id, firstName: student.firstName, lastName: student.lastName },
          );
        }
      }
      const taken = await tx.attendance.findUnique({
        where: {
          studentId_groupId_sessionDate: {
            studentId: student.id,
            groupId: group.id,
            sessionDate: toDbDate(date),
          },
        },
        select: { id: true },
      });
      if (taken) {
        throw new AppException(HttpStatus.CONFLICT, 'ATTENDANCE_ALREADY_RECORDED', {
          detail: 'There is already an attendance for this student, group and date: correct it.',
          extensions: { attendanceId: taken.id },
        });
      }
      const slot = group.schedules[0];
      const created = await tx.attendance.create({
        data: {
          studentId: student.id,
          siteId: student.site.id,
          groupId: group.id,
          groupScheduleId: slot?.id ?? null,
          sessionDate: toDbDate(date),
          checkedInAt:
            offline?.capturedAt ??
            (date === today ? now : limaInstant(date, slot ? fromDbTime(slot.startTime) : '12:00')),
          status: input.status,
          method: 'MANUAL',
          recordedById: ctx.userId,
          hadOverdueDebt: debt.hasOverdue,
          clientRef: input.clientRef,
          notes: input.notes,
          deviceId: offline?.deviceId ?? null,
          capturedOffline: !!offline,
          syncedAt: offline ? now : null,
        },
        select: ATTENDANCE_SELECT,
      });
      if (input.makeupCreditId) {
        await consumeCredit(tx, {
          creditId: input.makeupCreditId,
          studentId: student.id,
          siteId: student.site.id,
          date,
          attendanceId: created.id,
        });
      }
      await this.record(tx, ctx, meta, {
        action: 'CREATE',
        entity: 'attendance',
        entityId: created.id,
        siteId: created.siteId,
        after: {
          ...attendanceSnapshot(created),
          ...(input.makeupCreditId ? { makeupCreditId: input.makeupCreditId } : {}),
        },
      });
      if (ATTENDED_STATUSES.includes(created.status)) {
        await queueAttendanceNotices(
          tx,
          {
            attendanceId: created.id,
            siteId: student.site.id,
            siteName: student.site.name,
            sendEmails: student.site.sendAttendanceEmails,
            student: created.student,
            groupName: created.group.name,
            sessionDate: date,
            checkedInAt: created.checkedInAt,
            status: created.status,
            debt,
          },
          this.mail,
        );
      }
      return created;
    });
    this.mail.kick();
    return toAttendanceDto(row, true);
  }

  /** Status and/or note of an existing record. Student, group and date never change. */
  async correct(
    ctx: AccessContext,
    id: string,
    input: AttendanceCorrectionData,
    meta: RequestMeta,
  ): Promise<AttendanceDto> {
    const row = await this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM attendances WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.attendance.findFirst({
        where: { AND: [{ id }, scopeWhere(ctx)] },
        select: ATTENDANCE_SELECT,
      });
      if (!before) throw attendanceNotFound();
      const after: AttendanceRow = await tx.attendance.update({
        where: { id },
        data: { status: input.status ?? before.status, notes: input.notes },
        select: ATTENDANCE_SELECT,
      });
      await this.record(tx, ctx, meta, {
        action: 'ATTENDANCE_OVERRIDE',
        entity: 'attendance',
        entityId: id,
        siteId: after.siteId,
        before: { status: before.status, notes: before.notes },
        after: { status: after.status, notes: after.notes },
      });
      return after;
    });
    return toAttendanceDto(row, true);
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
