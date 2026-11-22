import { z } from 'zod';
import { PageQuerySchema } from './auth.js';

/**
 * B15 · bulk load of the academy's Excel (decision 28): sites must already exist; groups (with
 * their schedules) and fee plans are created when missing; guardians and students are loaded
 * family by family. Rows with errors are skipped (never half a family) and listed; a student
 * already in the system is skipped, so the corrected file can be uploaded again.
 * SYSTEM_ADMIN only. Template: `apps/web/public/plantillas/` (sent to the client).
 */
export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Upload limit of the .xlsx (bytes). */
export const IMPORT_MAX_BYTES = 5_000_000;
/** Rows read per sheet (more → the file is refused). */
export const IMPORT_MAX_ROWS = 2_000;
/** Issues returned by a preview (the counts are always complete). */
export const IMPORT_MAX_ISSUES = 2_000;

export const IMPORT_SHEETS = ['Locales', 'Grupos', 'Planes', 'Apoderados', 'Alumnos'] as const;
export type ImportSheet = (typeof IMPORT_SHEETS)[number];

/** What is wrong with a cell or a row. Spanish texts: `IMPORT_ISSUE_MESSAGES`. */
export const IMPORT_ISSUE_CODES = [
  // any sheet
  'REQUIRED',
  'INVALID_TEXT',
  'INVALID_DOCUMENT',
  'INVALID_DATE',
  'INVALID_TIME',
  'INVALID_NUMBER',
  'INVALID_MONEY',
  'INVALID_OPTION',
  'INVALID_EMAIL',
  'INVALID_PHONE',
  'DUPLICATE_IN_FILE',
  'SITE_NOT_FOUND',
  'SITE_NOT_ACTIVE',
  // Grupos
  'SCHEDULE_DURATION',
  'SCHEDULE_OVERLAP',
  'SCHEDULE_LIMIT',
  'BIRTH_YEARS_ORDER',
  'GROUP_EXISTS',
  'GROUP_NAME_TAKEN',
  'GROUP_NOT_ACTIVE',
  // Planes
  'PLAN_DUE_DAY',
  'PLAN_EXISTS',
  'PLAN_NOT_ACTIVE',
  // Apoderados
  'GUARDIAN_EXISTS',
  'GUARDIAN_DELETED',
  'CONSENT_PENDING',
  'GUARDIAN_WITHOUT_CHILDREN',
  'ADDRESS_IGNORED',
  // Alumnos
  'STUDENT_EXISTS',
  'STUDENT_DELETED',
  'BIRTH_AFTER_ENROLLMENT',
  'ENROLLMENT_DATE_RANGE',
  'GROUP_NOT_FOUND',
  'GROUP_INVALID',
  'GROUP_FULL',
  'OUT_OF_CATEGORY',
  'PLAN_NOT_FOUND',
  'PLAN_INVALID',
  'DISCOUNT_INCOMPLETE',
  'DISCOUNT_TOO_HIGH',
  'NEXT_PAYMENT_PAST',
  'NEXT_PAYMENT_TOO_FAR',
  'NEXT_PAYMENT_ASSUMED',
  'NO_PLAN',
  'GUARDIAN_NOT_FOUND',
  'GUARDIAN_INVALID',
  'SAME_GUARDIAN_TWICE',
] as const;
export type ImportIssueCode = (typeof IMPORT_ISSUE_CODES)[number];

export type ImportIssueLevel = 'error' | 'warning';

/**
 * One problem. `row` is the Excel row number (1 = headers); `column` the header as written in
 * the template. Never carries the cell value (personal data stays in the file).
 */
export interface ImportIssue {
  sheet: ImportSheet;
  row: number | null;
  column: string | null;
  level: ImportIssueLevel;
  code: ImportIssueCode;
}

export interface ImportCount {
  /** Rows with data in the file. */
  rows: number;
  /** Will be created (preview) / were created (result). */
  created: number;
  /** Already in the system: reused (groups, plans, guardians) or skipped (students). */
  existing: number;
  /** Rows not loaded because of an error (or, for guardians, without a loaded child). */
  skipped: number;
}

export interface ImportSummary {
  sites: { rows: number; matched: number; skipped: number };
  groups: ImportCount & { schedules: number };
  feePlans: ImportCount;
  guardians: ImportCount & { consentPending: number };
  students: ImportCount;
  enrollments: number;
  /** "Deuda pendiente hoy": one OTHER charge per student, due on the load date. */
  debts: { count: number; amount: string };
  uniformDeliveries: number;
  errors: number;
  warnings: number;
}

export interface ImportPreviewDto {
  fileName: string;
  /** Hex SHA-256 of the file: the confirmation must send it back (same file). */
  sha256: string;
  summary: ImportSummary;
  issues: ImportIssue[];
  /** True when more than IMPORT_MAX_ISSUES issues were found (the counts stay complete). */
  issuesTruncated: boolean;
  /** B17: room left in the plan (limit null = no limit). The load is rejected when it does not fit. */
  planSlots?: { limit: number | null; used: number; free: number | null };
}

export interface ImportBatchDto {
  id: string;
  fileName: string;
  sha256: string;
  createdAt: string;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  summary: ImportSummary;
  /** Rows not loaded, with the reason (row numbers only, never personal data). */
  skipped: ImportIssue[];
}

export type ImportBatchSummaryDto = Omit<ImportBatchDto, 'skipped'>;

/** Name of the uploaded file as shown in the history: no path separators or control characters. */
const FileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => ![...v].some((c) => c.charCodeAt(0) < 0x20) && !/[\\/:*?"<>|]/.test(v), {
    message: 'must be a plain file name',
  });

export const ImportPreviewQuerySchema = z
  .object({ fileName: FileNameSchema.default('carga.xlsx') })
  .strict();
export type ImportPreviewQuery = z.output<typeof ImportPreviewQuerySchema>;

export const ImportCommitQuerySchema = z
  .object({
    fileName: FileNameSchema.default('carga.xlsx'),
    sha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[0-9a-f]{64}$/, { message: 'must be the sha256 of the preview' }),
  })
  .strict();
export type ImportCommitQuery = z.output<typeof ImportCommitQuerySchema>;

export const ImportListQuerySchema = PageQuerySchema;
export type ImportListQuery = z.output<typeof ImportListQuerySchema>;
