import type { Prisma } from '@alq/database';
import type { ClassCancellationDto, MakeupCreditDto, MakeupCreditState } from '@alq/shared';
import { fromDbTime } from '../groups/catalog.db.js';
import { fromDbDate, iso } from '../people/people.mapper.js';

export const CANCELLATION_SELECT = {
  id: true,
  siteId: true,
  groupScheduleId: true,
  sessionDate: true,
  reason: true,
  createdAt: true,
  revokedAt: true,
  revokeReason: true,
  group: { select: { id: true, name: true } },
  groupSchedule: { select: { startTime: true, endTime: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  credits: { select: { usedAt: true } },
} satisfies Prisma.ClassCancellationSelect;

export type CancellationRow = Prisma.ClassCancellationGetPayload<{
  select: typeof CANCELLATION_SELECT;
}>;

export function toCancellationDto(row: CancellationRow): ClassCancellationDto {
  return {
    id: row.id,
    siteId: row.siteId,
    group: row.group,
    groupScheduleId: row.groupScheduleId,
    slot: row.groupSchedule
      ? {
          startTime: fromDbTime(row.groupSchedule.startTime),
          endTime: fromDbTime(row.groupSchedule.endTime),
        }
      : null,
    sessionDate: fromDbDate(row.sessionDate),
    reason: row.reason,
    creditsGranted: row.credits.length,
    creditsUsed: row.credits.filter((c) => c.usedAt !== null).length,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    revokedAt: iso(row.revokedAt),
    revokeReason: row.revokeReason,
  };
}

export const CREDIT_SELECT = {
  id: true,
  studentId: true,
  siteId: true,
  expiresOn: true,
  usedAttendanceId: true,
  usedAt: true,
  revokedAt: true,
  createdAt: true,
  cancellation: {
    select: { id: true, sessionDate: true, reason: true, group: { select: { name: true } } },
  },
} satisfies Prisma.MakeupCreditSelect;

export type CreditRow = Prisma.MakeupCreditGetPayload<{ select: typeof CREDIT_SELECT }>;

/** `today` = business date (Lima): a credit is usable through its `expiresOn` day. */
export function toCreditDto(row: CreditRow, today: string): MakeupCreditDto {
  const expiresOn = fromDbDate(row.expiresOn);
  const state: MakeupCreditState = row.usedAt
    ? 'USED'
    : row.revokedAt
      ? 'REVOKED'
      : expiresOn < today
        ? 'EXPIRED'
        : 'AVAILABLE';
  return {
    id: row.id,
    studentId: row.studentId,
    siteId: row.siteId,
    state,
    expiresOn,
    cancellation: {
      id: row.cancellation.id,
      groupName: row.cancellation.group.name,
      sessionDate: fromDbDate(row.cancellation.sessionDate),
      reason: row.cancellation.reason,
    },
    usedAttendanceId: row.usedAttendanceId,
    usedAt: iso(row.usedAt),
    createdAt: row.createdAt.toISOString(),
  };
}
