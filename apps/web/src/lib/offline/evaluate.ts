import {
  type AttendancePersonRef,
  limaClock,
  openCheckInSlots,
  type ParsedQr,
  type RosterDebtDto,
  type RosterStudentDto,
  type SlotCandidate,
} from '@alq/shared';
import { normalizeText, queryTokens } from '@/lib/search/text-match';
import type { QueuedCommand, RosterRecord } from './db';

/**
 * What the phone can tell from its roster copy when the API cannot be reached (§7.6). It is
 * PROVISIONAL: the server recomputes window, lateness, enrollment and debt at the corrected
 * capture time and may answer differently (conflicts tray). Pure (unit-tested).
 */
export interface TodaySlot {
  groupId: string;
  groupName: string;
  startTime: string;
  endTime: string;
}

export type LocalScanVerdict =
  /** Queue it. `student` null = not in the copy (new student or stale copy): the server decides. */
  | {
      kind: 'queue';
      student: AttendancePersonRef | null;
      group: { id: string; name: string } | null;
      status: 'PRESENT' | 'LATE' | null;
      debt: RosterDebtDto | null;
    }
  /** Already captured today on this phone for that class: not queued again. */
  | { kind: 'already'; student: AttendancePersonRef; groupName: string | null }
  | { kind: 'no-class'; student: AttendancePersonRef; todaySlots: TodaySlot[] }
  /**
   * Not queued. B13: `not-enrolled` / `paused` / `on-leave` = the copy shows no enrollment in
   * force today (the client's rule: a student without an enrollment never checks in).
   */
  | {
      kind: 'refused';
      reason: 'qr-replaced' | 'not-active' | 'not-enrolled' | 'paused' | 'on-leave';
      student: AttendancePersonRef;
      /** `on-leave`: last day of rest. */
      until?: string;
    };

type RosterEnrollment = RosterStudentDto['enrollments'][number];

/** Leave (descanso, B13) of an enrollment that covers `date`. Old copies have no `leaves`. */
function leaveOn(enrollment: RosterEnrollment, date: string) {
  return (enrollment.leaves ?? []).find((l) => l.startDate <= date && l.endDate >= date);
}

/** B13: why the student may not attend any class today according to the copy (null = may). */
export function standingToday(
  student: RosterStudentDto,
  date: string,
): { reason: 'not-enrolled' | 'paused' | 'on-leave'; until?: string } | null {
  const started = student.enrollments.filter((e) => e.status === 'ACTIVE' && e.startDate <= date);
  if (started.some((e) => !leaveOn(e, date))) return null;
  if (started.length > 0) {
    const until = started
      .map((e) => leaveOn(e, date)?.endDate ?? date)
      .sort()
      .at(-1);
    return { reason: 'on-leave', until };
  }
  if (student.enrollments.some((e) => e.status === 'PAUSED')) return { reason: 'paused' };
  return { reason: 'not-enrolled' };
}

const person = (s: RosterStudentDto): AttendancePersonRef => ({
  id: s.id,
  firstName: s.firstName,
  lastName: s.lastName,
});

/** Today's slots of a student's ACTIVE enrollments that already started (Lima date). */
export function studentSlotsToday(
  roster: RosterRecord,
  student: RosterStudentDto,
  now: Date,
): Array<SlotCandidate & { groupName: string }> {
  const clock = limaClock(now);
  const slots: Array<SlotCandidate & { groupName: string }> = [];
  for (const enrollment of student.enrollments) {
    if (enrollment.status !== 'ACTIVE' || enrollment.startDate > clock.date) continue;
    if (leaveOn(enrollment, clock.date)) continue;
    const group = roster.groups.find((g) => g.id === enrollment.groupId);
    if (!group) continue;
    for (const s of group.schedules) {
      if (s.weekday !== clock.weekday) continue;
      slots.push({
        groupId: group.id,
        groupName: group.name,
        scheduleId: s.id,
        startTime: s.startTime,
        endTime: s.endTime,
      });
    }
  }
  return slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
}

/** A capture of this phone for the student, group and Lima day that is still alive. */
export function capturedBefore(
  commands: readonly QueuedCommand[],
  studentId: string,
  groupId: string | null,
  sessionDate: string,
): QueuedCommand | undefined {
  return commands.find(
    (c) =>
      c.type !== 'PAYMENT' &&
      c.state !== 'rejected' &&
      c.local.studentId === studentId &&
      c.local.sessionDate === sessionDate &&
      (groupId === null || c.local.groupId === null || c.local.groupId === groupId),
  );
}

export function evaluateScan(
  roster: RosterRecord | null,
  qr: ParsedQr,
  commands: readonly QueuedCommand[],
  now: Date,
): LocalScanVerdict {
  const student = roster?.students.find((s) => s.id === qr.studentId);
  if (!roster || !student) {
    const earlier = capturedBefore(commands, qr.studentId, null, limaClock(now).date);
    if (earlier?.local.student) {
      return {
        kind: 'already',
        student: earlier.local.student,
        groupName: earlier.local.groupName,
      };
    }
    return { kind: 'queue', student: null, group: null, status: null, debt: null };
  }
  const who = person(student);
  // An older version was replaced (rotation); a newer one means the copy is behind: queue it.
  if (qr.qrVersion < student.qrVersion)
    return { kind: 'refused', reason: 'qr-replaced', student: who };
  if (student.status !== 'ACTIVE') return { kind: 'refused', reason: 'not-active', student: who };

  const clock = limaClock(now);
  const standing = standingToday(student, clock.date);
  if (standing) return { kind: 'refused', ...standing, student: who };
  const slots = studentSlotsToday(roster, student, now);
  const [open] = openCheckInSlots(slots, clock.minutes, roster.site);
  if (!open) {
    return {
      kind: 'no-class',
      student: who,
      todaySlots: slots.map(({ groupId, groupName, startTime, endTime }) => ({
        groupId,
        groupName,
        startTime,
        endTime,
      })),
    };
  }
  const groupName = slots.find((s) => s.groupId === open.groupId)?.groupName ?? '';
  if (capturedBefore(commands, student.id, open.groupId, clock.date)) {
    return { kind: 'already', student: who, groupName };
  }
  const debt = roster.debts.find((d) => d.studentId === student.id && d.overdueCharges > 0);
  return {
    kind: 'queue',
    student: who,
    group: { id: open.groupId, name: groupName },
    status: open.status,
    debt: debt ?? null,
  };
}

/** Offline search by name (accents ignored) or DNI on the roster, at most `limit` results. */
export function searchRoster(
  roster: RosterRecord | null,
  query: string,
  limit = 8,
): RosterStudentDto[] {
  if (!roster) return [];
  const digits = query.replace(/\D/g, '');
  const tokens = queryTokens(query);
  if (digits.length >= 3 && digits.length === query.replace(/\s/g, '').length) {
    return roster.students.filter((s) => s.documentNumber.includes(digits)).slice(0, limit);
  }
  if (tokens.length === 0) return [];
  return roster.students
    .filter((s) => {
      const name = normalizeText(`${s.firstName} ${s.lastName}`);
      return tokens.every((t) => name.includes(t));
    })
    .sort((a, b) => a.lastName.localeCompare(b.lastName, 'es'))
    .slice(0, limit);
}

/** Groups the student may get a manual record in offline: ACTIVE enrollments already started. */
export function manualGroupsOf(
  roster: RosterRecord,
  student: RosterStudentDto,
  today: string,
): Array<{ id: string; name: string }> {
  return student.enrollments
    .filter((e) => e.status === 'ACTIVE' && e.startDate <= today && !leaveOn(e, today))
    .map((e) => roster.groups.find((g) => g.id === e.groupId))
    .filter((g): g is NonNullable<typeof g> => g !== undefined)
    .map((g) => ({ id: g.id, name: g.name }));
}
