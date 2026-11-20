import type { ImportBatchDto, ImportIssue, ImportPreviewDto, ImportSummary } from '@alq/shared';

/** F17 · B15 DTOs for the bulk load screen tests (counts and row numbers only). */
export const SHA = 'a1'.repeat(32);
export const BATCH_ID = '0190a000-0000-7000-8000-0000000000b5';

export function importSummary(
  over: { studentsCreated?: number; consentPending?: number } = {},
): ImportSummary {
  const students = over.studentsCreated ?? 3;
  return {
    sites: { rows: 1, matched: 1, skipped: 0 },
    groups: { rows: 2, created: 1, existing: 1, skipped: 0, schedules: 2 },
    feePlans: { rows: 1, created: 0, existing: 1, skipped: 0 },
    guardians: {
      rows: 3,
      created: 2,
      existing: 0,
      skipped: 1,
      consentPending: over.consentPending ?? 1,
    },
    students: { rows: 4, created: students, existing: 0, skipped: 1 },
    enrollments: students,
    debts: { count: 1, amount: '240.00' },
    uniformDeliveries: 2,
    errors: 2,
    warnings: 1,
  };
}

export const ISSUES: ImportIssue[] = [
  { sheet: 'Apoderados', row: 4, column: 'N° doc', level: 'error', code: 'INVALID_DOCUMENT' },
  { sheet: 'Alumnos', row: 4, column: 'Fecha nac.', level: 'error', code: 'INVALID_DATE' },
  {
    sheet: 'Alumnos',
    row: 3,
    column: 'Fecha del próximo pago',
    level: 'warning',
    code: 'NEXT_PAYMENT_ASSUMED',
  },
];

export function importPreview(over: Partial<ImportPreviewDto> = {}): ImportPreviewDto {
  return {
    fileName: 'carga borja.xlsx',
    sha256: SHA,
    summary: importSummary(),
    issues: ISSUES,
    issuesTruncated: false,
    ...over,
  };
}

export function importBatch(over: Partial<ImportBatchDto> = {}): ImportBatchDto {
  return {
    id: BATCH_ID,
    fileName: 'carga borja.xlsx',
    sha256: SHA,
    createdAt: '2026-11-17T20:00:00.000Z',
    createdBy: { id: '0190a000-0000-7000-8000-000000000001', firstName: 'Ana', lastName: 'Pérez' },
    summary: importSummary(),
    skipped: ISSUES.filter((i) => i.level === 'error'),
    ...over,
  };
}

/** A small .xlsx-named file (the bytes do not matter: the fake API answers by path). */
export function xlsxFile(name = 'carga borja.xlsx', size = 2048): File {
  return new File([new Uint8Array(size)], name, { type: '' });
}
