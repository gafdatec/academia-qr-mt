import { z } from 'zod';
import { PAYMENT_METHODS } from './billing.js';
import { IsoDateSchema } from './dates.js';
import { BooleanQuerySchema } from './text.js';

/**
 * Reports and exports (B12, decision 19): `GET /reports/<name>?format=csv|xlsx&…` with the
 * active site (`x-site-id`), `reports.read` (GENERAL_ADMIN included: exporting is a read).
 * Staff get full data (student DNI, primary guardian name and phone), never emails or
 * addresses. Every export is audited (`EXPORT`, entity `report`) without personal data.
 */
export const REPORT_NAMES = ['students', 'attendance', 'payments', 'overdue'] as const;
export type ReportName = (typeof REPORT_NAMES)[number];
export const REPORT_FORMATS = ['csv', 'xlsx'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** More rows than this → 422 REPORT_TOO_LARGE (narrow the filters). */
export const REPORT_MAX_ROWS = 20_000;
export const ATTENDANCE_REPORT_MAX_DAYS = 92;
export const PAYMENTS_REPORT_MAX_DAYS = 366;

/** Days from `from` to `to`, both included. */
export function reportRangeDays(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

const FormatSchema = z.enum(REPORT_FORMATS).default('xlsx');

/** Cross-field checks of a `from`/`to` range: ordered and at most `maxDays` days. */
function checkRange(maxDays: number) {
  return (q: { from: string; to: string }, ctx: z.RefinementCtx) => {
    if (q.from > q.to) {
      ctx.addIssue({ code: 'custom', message: 'must be on or after from', path: ['to'] });
    } else if (reportRangeDays(q.from, q.to) > maxDays) {
      ctx.addIssue({
        code: 'custom',
        message: `the range can cover at most ${maxDays} days`,
        path: ['to'],
      });
    }
  };
}

export const StudentsReportQuerySchema = z.object({
  format: FormatSchema,
  status: z.enum(['active', 'all']).default('active'),
  groupId: z.uuid().optional(),
});
export type StudentsReportQuery = z.output<typeof StudentsReportQuerySchema>;

export const ATTENDANCE_REPORT_VIEWS = ['detail', 'summary'] as const;
export const AttendanceReportQuerySchema = z
  .object({
    format: FormatSchema,
    from: IsoDateSchema,
    to: IsoDateSchema,
    groupId: z.uuid().optional(),
    view: z.enum(ATTENDANCE_REPORT_VIEWS).default('detail'),
  })
  .superRefine(checkRange(ATTENDANCE_REPORT_MAX_DAYS));
export type AttendanceReportQuery = z.output<typeof AttendanceReportQuerySchema>;

export const PaymentsReportQuerySchema = z
  .object({
    format: FormatSchema,
    from: IsoDateSchema,
    to: IsoDateSchema,
    method: z.enum(PAYMENT_METHODS).optional(),
    includeVoided: BooleanQuerySchema,
  })
  .superRefine(checkRange(PAYMENTS_REPORT_MAX_DAYS));
export type PaymentsReportQuery = z.output<typeof PaymentsReportQuerySchema>;

/** Overdue list as of today (Lima): only the format. */
export const OverdueReportQuerySchema = z.object({ format: FormatSchema });
export type OverdueReportQuery = z.output<typeof OverdueReportQuerySchema>;
