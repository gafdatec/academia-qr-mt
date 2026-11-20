import type { Prisma } from '@alq/database';
import type { AttendanceDto } from '@alq/shared';
import { SCHEDULE_SELECT, toScheduleDto } from '../groups/groups.mapper.js';
import { fromDbDate } from '../people/people.mapper.js';

const PERSON = { select: { id: true, firstName: true, lastName: true } } as const;

export const ATTENDANCE_SELECT = {
  id: true,
  studentId: true,
  siteId: true,
  groupId: true,
  sessionDate: true,
  checkedInAt: true,
  status: true,
  method: true,
  hadOverdueDebt: true,
  capturedOffline: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  student: PERSON,
  site: { select: { id: true, code: true, name: true } },
  group: { select: { id: true, name: true, category: true } },
  groupSchedule: { select: SCHEDULE_SELECT },
  recordedBy: PERSON,
} satisfies Prisma.AttendanceSelect;

export type AttendanceRow = Prisma.AttendanceGetPayload<{ select: typeof ATTENDANCE_SELECT }>;

/** Newest first; id breaks ties (stable pages). */
export const ATTENDANCE_ORDER: Prisma.AttendanceOrderByWithRelationInput[] = [
  { sessionDate: 'desc' },
  { checkedInAt: 'desc' },
  { id: 'desc' },
];

/** `staff` = false hides notes and who recorded it (families). */
export function toAttendanceDto(row: AttendanceRow, staff: boolean): AttendanceDto {
  return {
    id: row.id,
    student: row.student,
    site: row.site,
    group: row.group,
    schedule: row.groupSchedule ? toScheduleDto(row.groupSchedule) : null,
    sessionDate: fromDbDate(row.sessionDate),
    checkedInAt: row.checkedInAt.toISOString(),
    status: row.status,
    method: row.method,
    hadOverdueDebt: row.hadOverdueDebt,
    capturedOffline: row.capturedOffline,
    notes: staff ? row.notes : null,
    recordedBy: staff ? row.recordedBy : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Audit snapshot: ids and states only (no names, no documents). */
export function attendanceSnapshot(row: {
  studentId: string;
  groupId: string;
  sessionDate: Date;
  status: string;
  method: string;
  notes: string | null;
}): Record<string, unknown> {
  return {
    studentId: row.studentId,
    groupId: row.groupId,
    sessionDate: fromDbDate(row.sessionDate),
    status: row.status,
    method: row.method,
    notes: row.notes,
  };
}
