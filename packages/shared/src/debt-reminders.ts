/**
 * B13 debt reminders by email (client feedback of 16-nov-2026), sent by hand: one student, or
 * every student of the active site with overdue money. At most one email per student and day,
 * to the primary guardian. The three admin roles may send them (`billing.remind`): it is the
 * only write a GENERAL_ADMIN can do.
 */
export const DEBT_REMINDER_BULK_MAX = 500;

export type DebtReminderOutcome = 'QUEUED' | 'ALREADY_SENT';

export interface DebtReminderResultDto {
  studentId: string;
  outcome: DebtReminderOutcome;
  overdueAmount: string;
}

/** `GET /debt-reminders/preview` (active site). */
export interface DebtReminderPreviewDto {
  /** Students of the site with overdue money today. */
  overdueStudents: number;
  alreadySentToday: number;
  /** No guardian that receives notices. */
  withoutRecipient: number;
  toSend: number;
  /** false = the PAYMENT_OVERDUE template is switched off (EMAIL_ENABLED_TEMPLATES). */
  emailEnabled: boolean;
  /** `log` = nothing leaves the server (development). */
  provider: string;
}

/** `POST /debt-reminders` (active site). */
export interface DebtReminderBulkResultDto {
  queued: number;
  alreadySent: number;
  withoutRecipient: number;
}
