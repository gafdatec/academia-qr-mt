import type { AttendancePersonRef, NoEnrollmentCode } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import type { Tx } from '../people/people.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';

type Db = Pick<Tx, 'enrollment'>;

/** Live leave (descanso, B13) that covers `day`. */
export function leaveOn(day: Date) {
  return { cancelledAt: null, startDate: { lte: day }, endDate: { gte: day } } as const;
}

/**
 * Enrollments "in force" at an instant: ACTIVE, or (offline capture, B9) ENDED **after** the
 * capture instant. B13: the comparison is by instant (`ended_at`), no longer by day, so a QR
 * read after "Finalizar matrícula" is never accepted, not even the same day.
 */
export function inForceWhere(capturedAt: Date | null) {
  return [
    { status: 'ACTIVE' as const },
    ...(capturedAt ? [{ status: 'ENDED' as const, endedAt: { gt: capturedAt } }] : []),
  ];
}

export type Standing =
  | { kind: 'ok' }
  | { kind: Exclude<NoEnrollmentCode, 'STUDENT_ON_LEAVE' | 'STUDENT_NOT_ENROLLED'> }
  | { kind: 'STUDENT_NOT_ENROLLED'; startsOn: string | null }
  | { kind: 'STUDENT_ON_LEAVE'; leaveUntil: string };

/**
 * B13 (client feedback: "un alumno sin matrícula no debe pasar asistencia"): may the student
 * attend ANY class of the site on `date`? Looks at the enrollments in active groups of the site:
 * one in force and not on leave → ok; all in force are on leave → STUDENT_ON_LEAVE; only paused
 * ones → ENROLLMENT_PAUSED; otherwise STUDENT_NOT_ENROLLED (with the start of a future one).
 */
export async function enrollmentStanding(
  db: Db,
  studentId: string,
  siteId: string,
  date: string,
  capturedAt: Date | null = null,
): Promise<Standing> {
  const day = toDbDate(date);
  const rows = await db.enrollment.findMany({
    where: {
      studentId,
      group: { siteId, status: 'ACTIVE', deletedAt: null },
      OR: [...inForceWhere(capturedAt), { status: 'PAUSED' }],
    },
    select: {
      status: true,
      startDate: true,
      leaves: { where: leaveOn(day), select: { endDate: true } },
    },
  });
  const started = rows.filter((r) => r.status !== 'PAUSED' && r.startDate <= day);
  if (started.some((r) => r.leaves.length === 0)) return { kind: 'ok' };
  if (started.length > 0) {
    const until = started
      .flatMap((r) => r.leaves.map((l) => fromDbDate(l.endDate)))
      .sort()
      .at(-1);
    return { kind: 'STUDENT_ON_LEAVE', leaveUntil: until ?? date };
  }
  if (rows.some((r) => r.status === 'PAUSED')) return { kind: 'ENROLLMENT_PAUSED' };
  const next = rows
    .filter((r) => r.status === 'ACTIVE')
    .map((r) => fromDbDate(r.startDate))
    .sort()[0];
  return { kind: 'STUDENT_NOT_ENROLLED', startsOn: next ?? null };
}

const DETAILS: Record<NoEnrollmentCode, string> = {
  STUDENT_NOT_ENROLLED:
    'The student has no active enrollment at this site: no attendance recorded.',
  ENROLLMENT_PAUSED: 'The enrollment of the student is paused: no attendance recorded.',
  STUDENT_ON_LEAVE: 'The student is on leave on that date: no attendance recorded.',
};

/** Throws the 409 of a standing that is not ok (the scanner shows a red alert). */
export function assertStanding(standing: Standing, student: AttendancePersonRef): void {
  if (standing.kind === 'ok') return;
  throw new AppException(HttpStatus.CONFLICT, standing.kind, {
    detail: DETAILS[standing.kind],
    extensions: {
      student,
      ...(standing.kind === 'STUDENT_NOT_ENROLLED' && standing.startsOn
        ? { startsOn: standing.startsOn }
        : {}),
      ...(standing.kind === 'STUDENT_ON_LEAVE' ? { leaveUntil: standing.leaveUntil } : {}),
    },
  });
}
