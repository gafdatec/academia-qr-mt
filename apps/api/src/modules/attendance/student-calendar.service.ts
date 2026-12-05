import {
  addDaysIso,
  limaClock,
  STUDENT_CALENDAR_MONTHS_AHEAD,
  STUDENT_CALENDAR_MONTHS_BACK,
  type StudentCalendarDto,
  type StudentCalendarQuery,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, isStaff, scopeWhere } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { studentNotFound } from '../people/people.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { buildStudentCalendar, daysOfMonth } from './student-calendar.js';

/** `YYYY-MM` shifted by whole months. */
function shiftMonth(month: string, delta: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

const time = (d: Date) => d.toISOString().slice(11, 16);

/** Monthly calendar of one student: loads the rows, `buildStudentCalendar` decides. */
@Injectable()
export class StudentCalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async calendar(
    ctx: AccessContext,
    studentId: string,
    q: StudentCalendarQuery,
  ): Promise<StudentCalendarDto> {
    const db = this.prisma.client;
    const today = limaClock(this.clock.now()).date;
    const current = today.slice(0, 7);
    const month = q.month ?? current;
    if (
      month < shiftMonth(current, -STUDENT_CALENDAR_MONTHS_BACK) ||
      month > shiftMonth(current, STUDENT_CALENDAR_MONTHS_AHEAD)
    ) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
        detail: 'The request contains invalid fields.',
        errors: [
          {
            path: 'month',
            message: `must be between ${STUDENT_CALENDAR_MONTHS_BACK} months ago and ${STUDENT_CALENDAR_MONTHS_AHEAD} months ahead`,
          },
        ],
      });
    }
    const student = await db.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true },
    });
    if (!student) throw studentNotFound();

    const days = daysOfMonth(month);
    const first = toDbDate(days[0] ?? `${month}-01`);
    const last = toDbDate(days[days.length - 1] ?? addDaysIso(`${month}-01`, 27));
    const [enrollments, leaves, attendances] = await Promise.all([
      db.enrollment.findMany({
        where: {
          studentId,
          status: { in: ['ACTIVE', 'ENDED'] },
          startDate: { lte: last },
          OR: [{ endDate: null }, { endDate: { gte: first } }],
        },
        select: {
          id: true,
          groupId: true,
          status: true,
          startDate: true,
          endDate: true,
          group: {
            select: {
              name: true,
              schedules: { select: { id: true, weekday: true, startTime: true } },
            },
          },
        },
      }),
      db.enrollmentLeave.findMany({
        where: {
          studentId,
          cancelledAt: null,
          startDate: { lte: last },
          endDate: { gte: first },
        },
        select: { enrollmentId: true, startDate: true, endDate: true },
      }),
      db.attendance.findMany({
        where: {
          studentId,
          ...(isStaff(ctx) ? scopeWhere(ctx) : {}),
          sessionDate: { gte: first, lte: last },
        },
        orderBy: [{ sessionDate: 'asc' }, { checkedInAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          groupId: true,
          sessionDate: true,
          status: true,
          group: { select: { name: true } },
        },
      }),
    ]);
    const groupIds = [...new Set(enrollments.map((e) => e.groupId))];
    const [cancellations, credits] = await Promise.all([
      groupIds.length === 0
        ? []
        : db.classCancellation.findMany({
            where: {
              groupId: { in: groupIds },
              revokedAt: null,
              sessionDate: { gte: first, lte: last },
            },
            select: { groupId: true, groupScheduleId: true, sessionDate: true, reason: true },
          }),
      db.makeupCredit.findMany({
        where: {
          studentId,
          revokedAt: null,
          OR: [
            { cancellation: { sessionDate: { gte: first, lte: last } } },
            { usedAttendance: { sessionDate: { gte: first, lte: last } } },
            { usedAttendanceId: null, expiresOn: { gte: toDbDate(today) } },
          ],
        },
        select: {
          id: true,
          expiresOn: true,
          usedAttendanceId: true,
          usedAttendance: { select: { sessionDate: true } },
          cancellation: {
            select: { sessionDate: true, reason: true, group: { select: { name: true } } },
          },
        },
      }),
    ]);
    const leavesOf = (id: string) =>
      leaves
        .filter((l) => l.enrollmentId === id)
        .map((l) => ({ startDate: fromDbDate(l.startDate), endDate: fromDbDate(l.endDate) }));
    return buildStudentCalendar({
      studentId,
      month,
      today,
      enrollments: enrollments.map((e) => ({
        groupId: e.groupId,
        groupName: e.group.name,
        status: e.status as 'ACTIVE' | 'PAUSED' | 'ENDED',
        startDate: fromDbDate(e.startDate),
        endDate: e.endDate ? fromDbDate(e.endDate) : null,
        leaves: leavesOf(e.id),
        slots: e.group.schedules.map((s) => ({
          id: s.id,
          weekday: s.weekday,
          startTime: time(s.startTime),
        })),
      })),
      cancellations: cancellations.map((c) => ({
        groupId: c.groupId,
        groupScheduleId: c.groupScheduleId,
        sessionDate: fromDbDate(c.sessionDate),
        reason: c.reason,
      })),
      attendances: attendances.map((a) => ({
        id: a.id,
        groupId: a.groupId,
        groupName: a.group.name,
        sessionDate: fromDbDate(a.sessionDate),
        status: a.status,
      })),
      credits: credits.map((c) => ({
        id: c.id,
        cancelledOn: fromDbDate(c.cancellation.sessionDate),
        groupName: c.cancellation.group.name,
        reason: c.cancellation.reason,
        expiresOn: fromDbDate(c.expiresOn),
        usedAttendanceId: c.usedAttendanceId,
        usedOn: c.usedAttendance ? fromDbDate(c.usedAttendance.sessionDate) : null,
      })),
    });
  }
}
