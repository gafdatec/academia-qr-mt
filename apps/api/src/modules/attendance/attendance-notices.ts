import type { AttendanceStatusName, DebtSummaryDto } from '@alq/shared';
import { limaClock } from '@alq/shared';
import type { EmailGate } from '../../infra/mail/email-gate.js';
import { emailRecipient, inAppUserIds, noticeGuardians } from '../people/notice-recipients.js';
import type { Tx } from '../people/people.db.js';

export interface AttendanceNotice {
  attendanceId: string;
  siteId: string;
  siteName: string;
  /** Site setting `sendAttendanceEmails`. */
  sendEmails: boolean;
  student: { id: string; firstName: string; lastName: string };
  groupName: string;
  sessionDate: string;
  checkedInAt: Date;
  status: AttendanceStatusName;
  debt: DebtSummaryDto;
}

function hhmm(at: Date): string {
  const m = limaClock(at).minutes;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function ddmmyyyy(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** One attendance email per student and class day, whatever the number of groups/scans (B11). */
export function attendanceEmailKey(studentId: string, sessionDate: string): string {
  return `attendance-day:${studentId}:${sessionDate}`;
}

/**
 * "Su hijo asistió" (ARQUITECTURA §7.4), written in the SAME transaction as the attendance:
 * one in-app notification per guardian with a live portal account (links with
 * `receivesNotifications`), and ONE email per student and day to the primary guardian (B11),
 * with the overdue-fee alert. Email only when the site sends attendance emails and the
 * ATTENDANCE_CONFIRMATION template is enabled. The day key makes a second record that day (and
 * any replay) write no new email.
 */
export async function queueAttendanceNotices(
  tx: Tx,
  n: AttendanceNotice,
  gate: EmailGate,
): Promise<{ emails: number; notifications: number }> {
  const guardians = await noticeGuardians(tx, n.student.id);
  const time = hhmm(n.checkedInAt);
  const late = n.status === 'LATE' ? ' (tarde)' : '';
  const debtNote = n.debt.hasOverdue
    ? ` Tiene ${n.debt.overdueCharges} cuota(s) vencida(s) por S/ ${n.debt.overdueAmount}.`
    : '';
  const body =
    `${n.student.firstName} ${n.student.lastName} registró asistencia${late} en ` +
    `${n.groupName} – ${n.siteName}, el ${ddmmyyyy(n.sessionDate)} a las ${time}.${debtNote}`;

  const notifications = inAppUserIds(guardians).map((userId) => ({
    userId,
    siteId: n.siteId,
    type: 'ATTENDANCE_RECORDED' as const,
    title: 'Asistencia registrada',
    body: body.slice(0, 1000),
    data: { attendanceId: n.attendanceId, studentId: n.student.id, overdue: n.debt.hasOverdue },
  }));
  if (notifications.length > 0) await tx.notification.createMany({ data: notifications });

  const to = emailRecipient(guardians);
  if (!to || !n.sendEmails || !gate.isEnabled('ATTENDANCE_CONFIRMATION')) {
    return { emails: 0, notifications: notifications.length };
  }
  const { count } = await tx.emailOutbox.createMany({
    data: [
      {
        template: 'ATTENDANCE_CONFIRMATION',
        toEmail: to.email,
        toName: `${to.firstName} ${to.lastName}`.slice(0, 160),
        subject: `Asistencia de ${n.student.firstName} – ${n.siteName}`.slice(0, 200),
        payload: {
          attendanceId: n.attendanceId,
          guardianFirstName: to.firstName,
          studentFirstName: n.student.firstName,
          studentLastName: n.student.lastName,
          siteName: n.siteName,
          groupName: n.groupName,
          sessionDate: n.sessionDate,
          localTime: time,
          status: n.status,
          debt: { ...n.debt },
        },
        idempotencyKey: attendanceEmailKey(n.student.id, n.sessionDate),
        siteId: n.siteId,
        relatedEntity: 'attendance',
        relatedId: n.attendanceId,
      },
    ],
    skipDuplicates: true,
  });
  return { emails: count, notifications: notifications.length };
}
