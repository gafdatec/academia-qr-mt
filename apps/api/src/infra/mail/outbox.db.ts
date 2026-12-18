import type { PrismaClient } from '@alq/database';

/** A row claimed for sending (status PROCESSING, attempt already counted). */
export interface ClaimedEmail {
  id: string;
  template: string;
  to_email: string;
  to_name: string | null;
  subject: string;
  payload: unknown;
  attempts: number;
  max_attempts: number;
}

/** How long a claim stays ours before another dispatcher may take the row again. */
export const LEASE_SECONDS = 120;
/** Wait before attempt n+1 (index = attempts already made − 1): 1, 5, 15, 60 min. */
export const BACKOFF_SECONDS = [60, 300, 900, 3_600] as const;

export function backoffSeconds(attempts: number): number {
  return BACKOFF_SECONDS[Math.min(Math.max(attempts, 1), BACKOFF_SECONDS.length) - 1] ?? 3_600;
}

type Db = Pick<PrismaClient, '$queryRaw' | '$executeRaw'>;

/** `only` filter: null = every row. */
const ids = (only: readonly string[] | null) => (only ? [...only] : null);

/** PENDING rows of templates that are switched off never leave: CANCELLED. */
export function cancelDisabled(
  db: Db,
  enabled: readonly string[],
  only: readonly string[] | null = null,
): Promise<number> {
  return db.$executeRaw`
    UPDATE email_outbox
       SET status = 'CANCELLED', last_error = 'TEMPLATE_DISABLED', updated_at = now()
     WHERE status = 'PENDING' AND NOT (template::text = ANY(${[...enabled]}::text[]))
       AND (${ids(only)}::uuid[] IS NULL OR id = ANY(${ids(only)}::uuid[]))`;
}

/** B42 · the quota of the month is used up: what is waiting (except `exempt`) never leaves. */
export function cancelOverQuota(
  db: Db,
  exempt: readonly string[],
  only: readonly string[] | null = null,
): Promise<number> {
  return db.$executeRaw`
    UPDATE email_outbox
       SET status = 'CANCELLED', last_error = 'QUOTA_EXCEEDED', updated_at = now()
     WHERE status = 'PENDING' AND NOT (template::text = ANY(${[...exempt]}::text[]))
       AND (${ids(only)}::uuid[] IS NULL OR id = ANY(${ids(only)}::uuid[]))`;
}

/** A claim that expired on its last attempt (process died while sending): FAILED. */
export function failAbandoned(db: Db, only: readonly string[] | null = null): Promise<number> {
  return db.$executeRaw`
    UPDATE email_outbox
       SET status = 'FAILED', last_error = 'SEND_INTERRUPTED', updated_at = now()
     WHERE status = 'PROCESSING' AND next_attempt_at <= now() AND attempts >= max_attempts
       AND (${ids(only)}::uuid[] IS NULL OR id = ANY(${ids(only)}::uuid[]))`;
}

/**
 * Takes up to `limit` due rows (PENDING, or PROCESSING whose lease expired) with
 * `FOR UPDATE SKIP LOCKED`: two dispatchers (API process + cron, or two replicas) never get the
 * same row. Password resets first, then the oldest due. `only` narrows the claim to some rows
 * (the e2e test files share one database and run in parallel).
 */
export function claim(
  db: Db,
  enabled: readonly string[],
  limit: number,
  only: readonly string[] | null = null,
): Promise<ClaimedEmail[]> {
  return db.$queryRaw<ClaimedEmail[]>`
    WITH picked AS (
      SELECT id FROM email_outbox
       WHERE status IN ('PENDING', 'PROCESSING')
         AND next_attempt_at <= now()
         AND attempts < max_attempts
         AND template::text = ANY(${[...enabled]}::text[])
         AND (${ids(only)}::uuid[] IS NULL OR id = ANY(${ids(only)}::uuid[]))
       ORDER BY (template = 'PASSWORD_RESET') DESC, next_attempt_at, id
       LIMIT ${limit}::int
       FOR UPDATE SKIP LOCKED
    )
    UPDATE email_outbox o
       SET status = 'PROCESSING',
           attempts = o.attempts + 1,
           next_attempt_at = now() + make_interval(secs => ${LEASE_SECONDS}::double precision),
           updated_at = now()
      FROM picked
     WHERE o.id = picked.id
    RETURNING o.id, o.template::text AS template, o.to_email, o.to_name, o.subject, o.payload,
              o.attempts, o.max_attempts`;
}

/** Only the owner of the claim (same attempt) may close it. */
export function markSent(db: Db, row: ClaimedEmail, messageId: string): Promise<number> {
  return db.$executeRaw`
    UPDATE email_outbox
       SET status = 'SENT', sent_at = now(), provider_message_id = ${messageId},
           last_error = NULL, updated_at = now()
     WHERE id = ${row.id}::uuid AND status = 'PROCESSING' AND attempts = ${row.attempts}`;
}

export function markRetry(db: Db, row: ClaimedEmail, reason: string): Promise<number> {
  return db.$executeRaw`
    UPDATE email_outbox
       SET status = 'PENDING', last_error = ${reason},
           next_attempt_at = now() + make_interval(secs => ${backoffSeconds(row.attempts)}::double precision),
           updated_at = now()
     WHERE id = ${row.id}::uuid AND status = 'PROCESSING' AND attempts = ${row.attempts}`;
}

export function markFailed(db: Db, row: ClaimedEmail, reason: string): Promise<number> {
  return db.$executeRaw`
    UPDATE email_outbox
       SET status = 'FAILED', last_error = ${reason}, updated_at = now()
     WHERE id = ${row.id}::uuid AND status = 'PROCESSING' AND attempts = ${row.attempts}`;
}
