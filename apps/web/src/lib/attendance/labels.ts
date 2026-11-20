import { APP_TIMEZONE, type AttendanceMethodName, type AttendanceStatusName } from '@alq/shared';

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatusName, string> = {
  PRESENT: 'Presente',
  LATE: 'Tardanza',
  EXCUSED: 'Justificada',
  ABSENT: 'Falta',
};

export const ATTENDANCE_STATUS_TONES = {
  PRESENT: 'success',
  LATE: 'warning',
  EXCUSED: 'neutral',
  ABSENT: 'danger',
} as const satisfies Record<AttendanceStatusName, string>;

export const ATTENDANCE_METHOD_LABELS: Record<AttendanceMethodName, string> = {
  QR: 'QR',
  MANUAL: 'Manual',
};

/** Order of the status buttons in the manual and correction dialogs. */
export const STATUS_CHOICES: readonly AttendanceStatusName[] = [
  'PRESENT',
  'LATE',
  'EXCUSED',
  'ABSENT',
];

export const ATTENDANCE_HREF = '/admin/asistencia';
export const SCANNER_HREF = '/admin/escaner';

/** Roll call of a group on a day (static page, params validated before any request). */
export function rollCallHref(groupId: string, date?: string): string {
  const query = new URLSearchParams({ grupo: groupId });
  if (date) query.set('fecha', date);
  return `${ATTENDANCE_HREF}/clase?${query.toString()}`;
}

/** "17:05" in Lima from an instant (check-in time). */
const TIME = new Intl.DateTimeFormat('es-PE', {
  timeZone: APP_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatLimaTime(iso: string): string {
  return TIME.format(new Date(iso));
}
