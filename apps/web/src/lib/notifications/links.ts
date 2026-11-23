import { z } from 'zod';
import { studentRecordHref } from '../people/record-links';
import { childHref } from '../portal/routes';
import { RETENTION_HREF } from '../retention/retention-labels';
import type { NotificationItem, NotificationScope } from './types';

export const ADMIN_NOTIFICATIONS_HREF = '/admin/notificaciones';
export const PORTAL_NOTIFICATIONS_HREF = '/portal/notificaciones';

const Id = z.uuid();

/** `data` holds ids only (B11); anything that is not a UUID is ignored, never put in a URL. */
function idIn(data: NotificationItem['data'], key: string): string | null {
  const parsed = Id.safeParse(data?.[key]);
  return parsed.success ? parsed.data.toLowerCase() : null;
}

/**
 * Where a notice leads, or `null` when it is only informative. Admin: the site summary of fees
 * opens "Cuotas y pagos", an offline-sync conflict opens "Sincronización", the retention notice
 * opens "Datos por anonimizar", a notice about a
 * student opens their record. Portal: the child's page (schedule, attendance, payments).
 */
export function notificationHref(item: NotificationItem, scope: NotificationScope): string | null {
  const studentId = idIn(item.data, 'studentId');
  if (scope.area === 'portal') return studentId ? childHref(studentId) : null;
  if (item.type === 'SYSTEM' && idIn(item.data, 'deviceId')) return '/admin/sincronizacion';
  if (item.type === 'PAYMENT_OVERDUE' && item.data?.summary === true) return '/admin/pagos';
  // F24: the B19 notice gives only the count; the list shows who.
  if (item.type === 'SYSTEM' && item.data?.retention === true) return RETENTION_HREF;
  return studentId ? studentRecordHref(studentId) : null;
}

export function notificationsHref(scope: NotificationScope): string {
  return scope.area === 'admin' ? ADMIN_NOTIFICATIONS_HREF : PORTAL_NOTIFICATIONS_HREF;
}
