import type { Prisma } from '@alq/database';
import {
  ATTENDANCE_MAX_RANGE_DAYS,
  type AttendanceDto,
  type AttendanceListQuery,
  type AttendanceSessionDto,
  type AttendanceSessionQuery,
  type AttendanceSessionStudentDto,
  addDaysIso,
  limaClock,
  type Page,
  type StudentAttendanceQuery,
  weekdayOf,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { type AccessContext, isStaff, scopeWhere } from '../../common/auth/access-context.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { groupNotFound } from '../groups/catalog.db.js';
import { SCHEDULE_SELECT, toScheduleDto } from '../groups/groups.mapper.js';
import { studentNotFound } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { ATTENDANCE_ORDER, ATTENDANCE_SELECT, toAttendanceDto } from './attendance.mapper.js';
import { attendanceNotFound } from './attendance-rules.js';
import { leaveOn } from './enrollment-standing.js';

const SPAN = ATTENDANCE_MAX_RANGE_DAYS - 1;

/** Inclusive date range: one bound given → the other is SPAN days away; none → `fallback`. */
function range(from: string | undefined, to: string | undefined, fallback: [string, string]) {
  if (from && to) return [from, to] as const;
  if (from) return [from, addDaysIso(from, SPAN)] as const;
  if (to) return [addDaysIso(to, -SPAN), to] as const;
  return fallback;
}

const between = ([from, to]: readonly [string, string]) => ({
  gte: toDbDate(from),
  lte: toDbDate(to),
});

/** Reads: staff listings and roll call (site scope), and a student's history (also families). */
@Injectable()
export class AttendanceQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  private today(): string {
    return limaClock(this.clock.now()).date;
  }

  async list(ctx: AccessContext, q: AttendanceListQuery): Promise<Page<AttendanceDto>> {
    const today = this.today();
    const days = q.date ? ([q.date, q.date] as const) : range(q.from, q.to, [today, today]);
    const where: Prisma.AttendanceWhereInput = {
      ...scopeWhere(ctx),
      sessionDate: between(days),
      ...(q.groupId ? { groupId: q.groupId } : {}),
      ...(q.studentId ? { studentId: q.studentId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.method ? { method: q.method } : {}),
    };
    return this.page(where, q.page, q.pageSize, true);
  }

  async findOne(ctx: AccessContext, id: string): Promise<AttendanceDto> {
    const row = await this.prisma.client.attendance.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: ATTENDANCE_SELECT,
    });
    if (!row) throw attendanceNotFound();
    return toAttendanceDto(row, true);
  }

  /**
   * History of one student: staff in scope (only records of their sites), the student's
   * guardians and the student (without notes / recorder). Default: the last 93 days.
   */
  async forStudent(
    ctx: AccessContext,
    studentId: string,
    q: StudentAttendanceQuery,
  ): Promise<Page<AttendanceDto>> {
    const student = await this.prisma.client.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true },
    });
    if (!student) throw studentNotFound();
    const today = this.today();
    const staff = isStaff(ctx);
    const where: Prisma.AttendanceWhereInput = {
      studentId,
      ...(staff ? scopeWhere(ctx) : {}),
      sessionDate: between(range(q.from, q.to, [addDaysIso(today, -SPAN), today])),
    };
    return this.page(where, q.page, q.pageSize, staff);
  }

  /** Roll call of a group on a date: enrolled students (and makeup records) with their status. */
  async session(ctx: AccessContext, q: AttendanceSessionQuery): Promise<AttendanceSessionDto> {
    const date = q.date ?? this.today();
    const weekday = weekdayOf(date);
    const day = toDbDate(date);
    const db = this.prisma.client;
    const group = await db.group.findFirst({
      where: { AND: [{ id: q.groupId }, scopeWhere(ctx)], deletedAt: null },
      select: {
        id: true,
        name: true,
        category: true,
        schedules: {
          where: { weekday },
          orderBy: { startTime: 'asc' },
          select: SCHEDULE_SELECT,
        },
      },
    });
    if (!group) throw groupNotFound();
    const person = { select: { id: true, firstName: true, lastName: true } } as const;
    const [enrollments, records] = await Promise.all([
      db.enrollment.findMany({
        where: {
          groupId: group.id,
          startDate: { lte: day },
          OR: [{ endDate: null }, { endDate: { gte: day } }],
          student: { deletedAt: null },
        },
        orderBy: { startDate: 'desc' },
        select: {
          status: true,
          student: person,
          leaves: { where: leaveOn(day), take: 1, select: { id: true } },
        },
      }),
      db.attendance.findMany({
        where: { groupId: group.id, sessionDate: day },
        select: { id: true, status: true, method: true, checkedInAt: true, student: person },
      }),
    ]);
    const byStudent = new Map<string, AttendanceSessionStudentDto>();
    for (const e of enrollments) {
      if (byStudent.has(e.student.id)) continue; // newest enrollment wins
      byStudent.set(e.student.id, {
        student: e.student,
        enrollmentStatus: e.status,
        onLeave: e.leaves.length > 0,
        attendance: null,
      });
    }
    for (const r of records) {
      const attendance = {
        id: r.id,
        status: r.status,
        method: r.method,
        checkedInAt: r.checkedInAt.toISOString(),
      };
      const item = byStudent.get(r.student.id);
      if (item) item.attendance = attendance;
      else {
        byStudent.set(r.student.id, {
          student: r.student,
          enrollmentStatus: null,
          onLeave: false,
          attendance,
        });
      }
    }
    const students = [...byStudent.values()].sort(
      (a, b) =>
        a.student.lastName.localeCompare(b.student.lastName, 'es') ||
        a.student.firstName.localeCompare(b.student.firstName, 'es'),
    );
    const summary = { PRESENT: 0, LATE: 0, EXCUSED: 0, ABSENT: 0, PENDING: 0 };
    for (const s of students) {
      if (s.attendance) summary[s.attendance.status] += 1;
      else if (s.enrollmentStatus === 'ACTIVE' && !s.onLeave) summary.PENDING += 1;
    }
    return {
      group: { id: group.id, name: group.name, category: group.category },
      date,
      weekday,
      schedules: group.schedules.map(toScheduleDto),
      students,
      summary,
    };
  }

  private async page(
    where: Prisma.AttendanceWhereInput,
    page: number,
    pageSize: number,
    staff: boolean,
  ): Promise<Page<AttendanceDto>> {
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([
      db.attendance.count({ where }),
      db.attendance.findMany({
        where,
        orderBy: ATTENDANCE_ORDER,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: ATTENDANCE_SELECT,
      }),
    ]);
    return { items: rows.map((r) => toAttendanceDto(r, staff)), page, pageSize, total };
  }
}
