import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import type { Tx } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';

export const makeupUnavailable = (detail: string) =>
  new AppException(HttpStatus.CONFLICT, 'MAKEUP_CREDIT_UNAVAILABLE', { detail });

/** Makeup credits of a student at a site usable on `date` (not used, revoked or expired). */
export function availableCreditsWhere(studentId: string, siteId: string, date: string) {
  return {
    studentId,
    siteId,
    usedAt: null,
    revokedAt: null,
    expiresOn: { gte: toDbDate(date) },
  };
}

export function countAvailableCredits(
  db: Pick<Tx, 'makeupCredit'>,
  studentId: string,
  siteId: string,
  date: string,
): Promise<number> {
  return db.makeupCredit.count({ where: availableCreditsWhere(studentId, siteId, date) });
}

/**
 * Consumes a makeup credit for the attendance just created (same transaction): the credit is
 * locked, must belong to the student and site, be unused, not revoked, not expired on `date`
 * and not used for a class before it was granted. 409 MAKEUP_CREDIT_UNAVAILABLE otherwise.
 */
export async function consumeCredit(
  tx: Tx,
  input: {
    creditId: string;
    studentId: string;
    siteId: string;
    date: string;
    attendanceId: string;
  },
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM makeup_credits WHERE id = ${input.creditId}::uuid FOR UPDATE`;
  const credit = await tx.makeupCredit.findFirst({
    where: { id: input.creditId, studentId: input.studentId, siteId: input.siteId },
    select: {
      usedAt: true,
      revokedAt: true,
      expiresOn: true,
      cancellation: { select: { sessionDate: true } },
    },
  });
  if (!credit)
    throw makeupUnavailable('The makeup credit is not one of this student at this site.');
  if (credit.usedAt) throw makeupUnavailable('The makeup credit was already used.');
  if (credit.revokedAt) throw makeupUnavailable('The makeup credit was revoked.');
  if (credit.expiresOn < toDbDate(input.date)) {
    throw makeupUnavailable('The makeup credit expired before that date.');
  }
  if (toDbDate(input.date) < credit.cancellation.sessionDate) {
    throw makeupUnavailable('A makeup class must be on or after the cancelled session.');
  }
  await tx.makeupCredit.update({
    where: { id: input.creditId },
    data: { usedAttendanceId: input.attendanceId, usedAt: new Date() },
  });
}
