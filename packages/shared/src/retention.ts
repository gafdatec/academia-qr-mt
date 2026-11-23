import { z } from 'zod';
import { addDaysIso } from './dates.js';

/**
 * B19 · retention of personal data (Ley 29733 + DS 016-2024-JUS; user decisions of
 * 23-nov-2026, ARQUITECTURA decision 42). The legal documents promise these periods.
 */
export const RETENTION_POLICY = {
  /** Years after the student's first departure (withdrawn, or deleted without withdrawal). */
  studentYears: 2,
  /** Years after `paidAt` that a payment keeps its payer (tax period). */
  paymentYears: 5,
  /** The SYSTEM_ADMIN is told at least this many days before a student is anonymized. */
  noticeDays: 30,
  /** Students (and payments) handled per run; the daily job picks up the rest. */
  batchSize: 100,
} as const;

/** Same day `years` later (or earlier); 29 Feb becomes 28 Feb in a common year. */
export function addYearsIso(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const year = y + years;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Lima dates of one run (`today`). Every limit is a whole day, so a run at any hour of the day
 * gives the same result: a student who left on `leftOnOrBefore` is due today; the ones who left
 * up to `noticeLeftOnOrBefore` are announced today and anonymized on `anonymizeOn`.
 */
export function retentionDates(today: string) {
  const anonymizeOn = addDaysIso(today, RETENTION_POLICY.noticeDays);
  return {
    leftOnOrBefore: addYearsIso(today, -RETENTION_POLICY.studentYears),
    noticeLeftOnOrBefore: addYearsIso(anonymizeOn, -RETENTION_POLICY.studentYears),
    noticedOnOrBefore: addDaysIso(today, -RETENTION_POLICY.noticeDays),
    paidOnOrBefore: addYearsIso(today, -RETENTION_POLICY.paymentYears),
    anonymizeOn,
  };
}
export type RetentionDates = ReturnType<typeof retentionDates>;

/** Replaces free text and names of anonymized people (Spanish: shown on screens and reports). */
export const ANONYMIZED_TEXT = 'Anonimizado';
export const ANONYMIZED_STUDENT_NAME = { firstName: 'Alumno', lastName: 'Anonimizado' } as const;
export const ANONYMIZED_GUARDIAN_NAME = {
  firstName: 'Apoderado',
  lastName: 'Anonimizado',
} as const;

/** `POST /cron/purge?dryRun=1`: counts only, nothing is changed or sent. */
export const PurgeRunQuerySchema = z.object({
  dryRun: z
    .enum(['0', '1', 'true', 'false'])
    .default('0')
    .transform((v) => v === '1' || v === 'true'),
});
export type PurgeRunQuery = z.output<typeof PurgeRunQuerySchema>;

/** Data kept in `payments.payer_snapshot` while the tax period lasts. */
export interface PayerSnapshot {
  studentFirstName: string;
  studentLastName: string;
  /** Primary guardian when the student was anonymized (null when there was none). */
  guardianName: string | null;
  guardianDocumentType: string | null;
  guardianDocumentNumber: string | null;
}

/** Result of `POST /cron/purge` (counts only, never personal data). */
export interface PurgeRunResultDto {
  dryRun: boolean;
  /** Lima date of the run. */
  today: string;
  /** Students told to the SYSTEM_ADMIN in this run (anonymized 30 days later). */
  noticed: number;
  /** In-app notices + emails queued for the SYSTEM_ADMIN. */
  noticeMessages: number;
  students: number;
  guardians: number;
  /** Payments whose payer was cleared (5 years after payment). */
  payments: number;
  /** Students skipped because their photo could not be deleted from the bucket (retried). */
  photoErrors: number;
  /** Students still due after this batch (next run). */
  remaining: number;
}
