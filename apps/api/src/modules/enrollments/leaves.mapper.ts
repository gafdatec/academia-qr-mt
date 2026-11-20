import type { Prisma } from '@alq/database';
import { type LeaveDto, leaveDays, leaveState } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { ddmmyyyy } from '../billing/family-notices.js';
import { inAppUserIds, noticeGuardians } from '../people/notice-recipients.js';
import type { Tx } from '../people/people.db.js';
import { fromDbDate, iso } from '../people/people.mapper.js';

export const LEAVE_SELECT = {
  id: true,
  enrollmentId: true,
  studentId: true,
  siteId: true,
  startDate: true,
  endDate: true,
  reason: true,
  shiftDays: true,
  cancelledAt: true,
  createdAt: true,
} satisfies Prisma.EnrollmentLeaveSelect;

export type LeaveRow = Prisma.EnrollmentLeaveGetPayload<{ select: typeof LEAVE_SELECT }>;

export function toLeaveDto(row: LeaveRow, today: string, staff: boolean): LeaveDto {
  const startDate = fromDbDate(row.startDate);
  const endDate = fromDbDate(row.endDate);
  return {
    id: row.id,
    enrollmentId: row.enrollmentId,
    studentId: row.studentId,
    startDate,
    endDate,
    days: leaveDays(startDate, endDate),
    reason: staff ? row.reason : null,
    shiftDays: row.shiftDays,
    state: leaveState({ startDate, endDate, cancelled: row.cancelledAt !== null }, today),
    cancelledAt: iso(row.cancelledAt),
    createdAt: row.createdAt.toISOString(),
  };
}

export const leaveNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Leave not found.' });

export const leaveNotOpen = (detail: string) =>
  new AppException(HttpStatus.CONFLICT, 'LEAVE_NOT_OPEN', { detail });

/** In-app notice to the guardians with a live portal account (no email, B13). */
export async function notifyLeave(tx: Tx, row: LeaveRow, next: string | null): Promise<void> {
  const userIds = inAppUserIds(await noticeGuardians(tx, row.studentId));
  if (userIds.length === 0) return;
  const start = ddmmyyyy(fromDbDate(row.startDate));
  const end = ddmmyyyy(fromDbDate(row.endDate));
  const body =
    `Se registró un descanso del ${start} al ${end}: esos días no hay clase.` +
    (row.shiftDays > 0 && next ? ` Su próximo vencimiento pasa al ${ddmmyyyy(next)}.` : '');
  await tx.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      siteId: row.siteId,
      type: 'SYSTEM' as const,
      title: 'Descanso registrado',
      body,
      data: { leaveId: row.id, studentId: row.studentId },
      dedupeKey: `leave:${row.id}:${userId}`,
    })),
    skipDuplicates: true,
  });
}
