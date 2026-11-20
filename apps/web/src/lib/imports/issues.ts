import {
  IMPORT_ISSUE_MESSAGES,
  IMPORT_SHEETS,
  type ImportIssue,
  type ImportIssueLevel,
  type ImportSheet,
} from '@alq/shared';

/** F17 · the problems of a preview or the rows skipped by a load (B15: never cell values). */
export const LEVEL_LABELS: Record<ImportIssueLevel, string> = {
  error: 'Error',
  warning: 'Aviso',
};

export function issueMessage(issue: Pick<ImportIssue, 'code'>): string {
  return IMPORT_ISSUE_MESSAGES[issue.code] ?? 'Observación sin descripción.';
}

export type LevelFilter = ImportIssueLevel | 'all';
export type SheetFilter = ImportSheet | 'all';

export function filterIssues(
  issues: readonly ImportIssue[],
  sheet: SheetFilter,
  level: LevelFilter,
): ImportIssue[] {
  return issues.filter(
    (i) => (sheet === 'all' || i.sheet === sheet) && (level === 'all' || i.level === level),
  );
}

/** Sheets that have at least one issue, in the template's order (for the filter). */
export function sheetsWithIssues(issues: readonly ImportIssue[]): ImportSheet[] {
  const present = new Set(issues.map((i) => i.sheet));
  return IMPORT_SHEETS.filter((s) => present.has(s));
}

/**
 * One CSV field: `;` separated (Excel in Spanish opens it in columns), quoted when needed, and a
 * leading `= + - @` neutralized so a spreadsheet never runs it as a formula.
 */
function field(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** "Descargar observaciones (CSV)": UTF-8 with BOM so Excel shows the accents. */
export function issuesCsv(issues: readonly ImportIssue[]): Blob {
  const lines = [
    ['Hoja', 'Fila', 'Columna', 'Tipo', 'Mensaje'].join(';'),
    ...issues.map((i) =>
      [i.sheet, i.row, i.column, LEVEL_LABELS[i.level], issueMessage(i)].map(field).join(';'),
    ),
  ];
  return new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
}

/** `observaciones-<file without extension>.csv` (safe characters only). */
export function issuesCsvName(fileName: string): string {
  const stem = fileName
    .replace(/\.xlsx$/i, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `observaciones-${stem || 'carga'}.csv`;
}
