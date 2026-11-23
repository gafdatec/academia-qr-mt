import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENABLED_EMAIL_TEMPLATES,
  EMAIL_TEMPLATES,
  EmailOutboxListQuerySchema,
  NotificationListQuerySchema,
} from './notifications.js';

describe('notifications contracts', () => {
  it('list query: page size 20 by default, at most 50, unread flag', () => {
    expect(NotificationListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20, unread: false });
    expect(NotificationListQuerySchema.parse({ unread: 'true', pageSize: '50' })).toMatchObject({
      unread: true,
      pageSize: 50,
    });
    expect(NotificationListQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
    expect(NotificationListQuerySchema.safeParse({ unread: 'yes' }).success).toBe(false);
  });

  it('attendance and password reset are on by default (11-nov-2026); debt reminders by hand too (B13); legal proof (B17), privacy updates (B18) and retention notices (B19)', () => {
    expect(DEFAULT_ENABLED_EMAIL_TEMPLATES).toEqual([
      'ATTENDANCE_CONFIRMATION',
      'PASSWORD_RESET',
      'PAYMENT_OVERDUE',
      'LEGAL_ACCEPTANCE',
      'LEGAL_PRIVACY_UPDATE',
      'RETENTION_NOTICE',
    ]);
    for (const t of DEFAULT_ENABLED_EMAIL_TEMPLATES) expect(EMAIL_TEMPLATES).toContain(t);
  });

  it('outbox query validates status, template and dates', () => {
    expect(
      EmailOutboxListQuerySchema.safeParse({ status: 'FAILED', from: '2026-11-01' }).success,
    ).toBe(true);
    expect(EmailOutboxListQuerySchema.safeParse({ status: 'LOST' }).success).toBe(false);
    expect(EmailOutboxListQuerySchema.safeParse({ from: '01/11/2026' }).success).toBe(false);
  });
});
