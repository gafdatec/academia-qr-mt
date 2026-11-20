import type { Prisma } from '@alq/database';
import type { EmailGate } from '../../infra/mail/email-gate.js';
import { emailRecipient, inAppUserIds, noticeGuardians } from '../people/notice-recipients.js';
import type { Tx } from '../people/people.db.js';

type NotificationType = 'PAYMENT_RECEIVED' | 'CLASS_CANCELLED';
type EmailTemplate = 'PAYMENT_RECEIPT' | 'CLASS_CANCELLED';

export interface FamilyNotice {
  studentId: string;
  siteId: string;
  type: NotificationType;
  template: EmailTemplate;
  title: string;
  /** In-app text (Spanish, Peru). */
  body: string;
  subject: string;
  /** Email template data (no secrets); `guardianFirstName` is added per recipient. */
  payload: Record<string, Prisma.InputJsonValue | null>;
  /** In-app `data` (ids only). */
  data: Record<string, Prisma.InputJsonValue | null>;
  /** Unique per event: `<event>:<id>` (one email per event, to the primary guardian). */
  idempotencyKey: string;
  relatedEntity: string;
  relatedId: string;
}

/**
 * In-app notification for every guardian of the student with a live portal account (links with
 * `receivesNotifications`), and ONE `email_outbox` row to the primary guardian (B11) when the
 * template is enabled (EMAIL_ENABLED_TEMPLATES; receipts and cancellations are off by default),
 * written in the caller's transaction. The idempotency key makes a replay harmless.
 */
export async function queueFamilyNotice(
  tx: Tx,
  n: FamilyNotice,
  gate: EmailGate,
): Promise<{ emails: number; notifications: number }> {
  const guardians = await noticeGuardians(tx, n.studentId);
  const notifications = inAppUserIds(guardians).map((userId) => ({
    userId,
    siteId: n.siteId,
    type: n.type,
    title: n.title.slice(0, 120),
    body: n.body.slice(0, 1000),
    data: { ...n.data, studentId: n.studentId },
  }));
  if (notifications.length > 0) await tx.notification.createMany({ data: notifications });
  const to = emailRecipient(guardians);
  if (!to || !gate.isEnabled(n.template)) return { emails: 0, notifications: notifications.length };
  const { count } = await tx.emailOutbox.createMany({
    data: [
      {
        template: n.template,
        toEmail: to.email,
        toName: `${to.firstName} ${to.lastName}`.slice(0, 160),
        subject: n.subject.slice(0, 200),
        payload: { ...n.payload, guardianFirstName: to.firstName },
        idempotencyKey: n.idempotencyKey,
        siteId: n.siteId,
        relatedEntity: n.relatedEntity,
        relatedId: n.relatedId,
      },
    ],
    skipDuplicates: true,
  });
  return { emails: count, notifications: notifications.length };
}

export function ddmmyyyy(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}
