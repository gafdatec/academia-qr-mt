import { Prisma } from '@alq/database';
import {
  ANONYMIZED_TEXT,
  addDaysIso,
  limaClock,
  limaInstant,
  type RetentionDates,
  retentionDates,
} from '@alq/shared';

export type Tx = Prisma.TransactionClient;

/** Whole-snapshot marker accepted by the `audit_logs` trigger (migration b19_retention). */
export const AUDIT_REDACTED = { redacted: 'retention' } as const;

/** Snapshot keys that hold free text written by staff (may name people or health issues). */
export const FREE_TEXT_KEYS = [
  'notes',
  'reason',
  'discountReason',
  'voidReason',
  'waivedReason',
  'revokeReason',
  'cancelReason',
] as const;

/**
 * Unique, valid (`^[A-Z0-9]{4,20}$`, type OTHER) and meaningless document number: "X" + the
 * last 19 hex digits of the row id (the random part of a UUID v7).
 */
export function anonymizedDocument(id: string): string {
  return `X${id.replaceAll('-', '').slice(-19).toUpperCase()}`;
}

/**
 * Limits of one run, all derived from the same `now` (Clock) and compared with `<`: each one
 * is 00:00 in Lima of the day AFTER the matching `RetentionDates` day (whole days only).
 */
export interface Cutoffs {
  now: Date;
  today: string;
  dates: RetentionDates;
  /** left_at before this → the 2 years are over. */
  leftBefore: Date;
  /** left_at before this → inside the 30-day notice window. */
  noticeLeftBefore: Date;
  /** purge_notice_at before this → the 30 days of notice are over. */
  noticedBefore: Date;
  /** paid_at before this → the 5 tax years are over. */
  paidBefore: Date;
}

export function cutoffs(now: Date): Cutoffs {
  const today = limaClock(now).date;
  const dates = retentionDates(today);
  const endOf = (date: string) => limaInstant(addDaysIso(date, 1), '00:00');
  return {
    now,
    today,
    dates,
    leftBefore: endOf(dates.leftOnOrBefore),
    noticeLeftBefore: endOf(dates.noticeLeftOnOrBefore),
    noticedBefore: endOf(dates.noticedOnOrBefore),
    paidBefore: endOf(dates.paidOnOrBefore),
  };
}

/** Lets this transaction redact audit snapshots (the only change the trigger accepts). */
export async function allowAuditRedaction(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT set_config('alq.audit_redaction', 'on', true)`;
}

/** Replaces the snapshots of `entity` rows with the marker (ids, actor, date and action stay). */
export async function redactAudit(tx: Tx, entity: string, ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const marker = JSON.stringify(AUDIT_REDACTED);
  return tx.$executeRaw`
    UPDATE audit_logs
       SET before = CASE WHEN before IS NULL THEN NULL ELSE ${marker}::jsonb END,
           after = CASE WHEN after IS NULL THEN NULL ELSE ${marker}::jsonb END
     WHERE entity = ${entity} AND entity_id = ANY(${[...ids]}::text[])
       AND (COALESCE(before, ${marker}::jsonb) <> ${marker}::jsonb
            OR COALESCE(after, ${marker}::jsonb) <> ${marker}::jsonb)`;
}

const scrubbed = (column: Prisma.Sql) => Prisma.sql`
  CASE WHEN ${column} IS NULL OR jsonb_typeof(${column}) <> 'object' THEN ${column}
       ELSE COALESCE((
         SELECT jsonb_object_agg(e.key, CASE
                  WHEN e.key = ANY(${[...FREE_TEXT_KEYS]}::text[]) AND e.value <> 'null'::jsonb
                  THEN to_jsonb(${ANONYMIZED_TEXT}::text) ELSE e.value END)
           FROM jsonb_each(${column}) e), ${column})
  END`;

/**
 * Free text in the audit of the student's attendance, enrollments, charges, payments, leaves
 * and uniform deliveries becomes "Anonimizado" (same keys; amounts, dates and states stay).
 */
export async function scrubStudentAudit(tx: Tx, studentId: string): Promise<number> {
  const keys = [...FREE_TEXT_KEYS];
  return tx.$executeRaw`
    UPDATE audit_logs a
       SET before = ${scrubbed(Prisma.sql`a.before`)}, after = ${scrubbed(Prisma.sql`a.after`)}
     WHERE (a.before ?| ${keys}::text[] OR a.after ?| ${keys}::text[])
       AND (a.entity, a.entity_id) IN (
         SELECT 'attendance', id::text FROM attendances WHERE student_id = ${studentId}::uuid
         UNION ALL SELECT 'enrollment', id::text FROM enrollments WHERE student_id = ${studentId}::uuid
         UNION ALL SELECT 'charge', id::text FROM charges WHERE student_id = ${studentId}::uuid
         UNION ALL SELECT 'payment', id::text FROM payments WHERE student_id = ${studentId}::uuid
         UNION ALL SELECT 'enrollment_leave', id::text FROM enrollment_leaves WHERE student_id = ${studentId}::uuid
         UNION ALL SELECT 'uniform_delivery', id::text FROM uniform_deliveries WHERE student_id = ${studentId}::uuid)`;
}

/**
 * Portal account of an anonymized person: names, login and contact replaced, no password,
 * INACTIVE and deleted; sessions, reset tokens and its notifications are removed.
 */
export async function anonymizeAccount(tx: Tx, userId: string | null, now: Date): Promise<boolean> {
  if (!userId) return false;
  await tx.$executeRaw`
    UPDATE users
       SET username = 'anon-' || id::text, email = NULL, phone = NULL,
           first_name = ${ANONYMIZED_TEXT}, last_name = ${ANONYMIZED_TEXT},
           password_hash = '!', status = 'INACTIVE', must_change_password = true,
           failed_login_count = 0, locked_until = NULL,
           deleted_at = COALESCE(deleted_at, ${now}::timestamptz), updated_at = ${now}::timestamptz
     WHERE id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM sessions WHERE user_id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM password_reset_tokens WHERE user_id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM notifications WHERE user_id = ${userId}::uuid`;
  await redactAudit(tx, 'user', [userId]);
  return true;
}
