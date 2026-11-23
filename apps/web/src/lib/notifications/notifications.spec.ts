import { describe, expect, it } from 'vitest';
import { STUDENT_ID } from '@/test/fixtures';
import { notification } from '@/test/notification-fixtures';
import { notificationHref, notificationsHref } from './links';
import { notificationsPath, scopeKey } from './notifications-api';

const ADMIN = { area: 'admin', siteId: null } as const;
const PORTAL = { area: 'portal' } as const;

describe('notificationHref', () => {
  it('opens the child page in the portal and the student record in the admin area', () => {
    const n = notification();
    expect(notificationHref(n, PORTAL)).toBe(`/portal/alumno?id=${STUDENT_ID}`);
    expect(notificationHref(n, ADMIN)).toBe(`/admin/alumnos/ficha?id=${STUDENT_ID}`);
  });

  it('sends staff summaries to billing and sync conflicts to the sync tray', () => {
    const summary = notification({
      type: 'PAYMENT_OVERDUE',
      data: { summary: true, date: '2026-11-11', overdue: 3, dueSoon: 1 },
    });
    expect(notificationHref(summary, ADMIN)).toBe('/admin/pagos');
    const conflicts = notification({
      type: 'SYSTEM',
      data: { deviceId: '0190a000-0000-7000-8000-0000000000d9', conflicts: 2 },
    });
    expect(notificationHref(conflicts, ADMIN)).toBe('/admin/sincronizacion');
    expect(notificationHref(conflicts, PORTAL)).toBeNull();
    // F24: the retention notice (count + date) opens the list of who.
    const retention = notification({
      type: 'SYSTEM',
      data: { retention: true, students: 3, anonymizeOn: '2026-12-23' },
    });
    expect(notificationHref(retention, ADMIN)).toBe('/admin/datos-por-anonimizar');
    expect(notificationHref(retention, PORTAL)).toBeNull();
  });

  it('never builds a link from something that is not a UUID', () => {
    for (const studentId of ['../../admin', 'x?y=1', 42, null]) {
      expect(notificationHref(notification({ data: { studentId } }), PORTAL)).toBeNull();
    }
    expect(notificationHref(notification({ data: null }), ADMIN)).toBeNull();
    expect(
      notificationHref(notification({ type: 'SYSTEM', data: { deviceId: 'abc' } }), ADMIN),
    ).toBeNull();
  });

  it('points "Ver todas" to the list of each area', () => {
    expect(notificationsHref(ADMIN)).toBe('/admin/notificaciones');
    expect(notificationsHref(PORTAL)).toBe('/portal/notificaciones');
  });
});

describe('notificationsPath and scopeKey', () => {
  it('asks for unread only when filtered', () => {
    expect(notificationsPath('all', 2, 20)).toBe('/notifications?page=2&pageSize=20');
    expect(notificationsPath('unread', 1, 5)).toBe('/notifications?page=1&pageSize=5&unread=true');
  });

  it('keys the cache by area and site', () => {
    expect(scopeKey(ADMIN)).toBe('admin:all');
    expect(scopeKey({ area: 'admin', siteId: 'abc' })).toBe('admin:abc');
    expect(scopeKey(PORTAL)).toBe('portal');
  });
});
