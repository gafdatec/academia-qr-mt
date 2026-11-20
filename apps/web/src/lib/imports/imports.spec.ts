import { IMPORT_ISSUE_CODES, IMPORT_ISSUE_MESSAGES, type ImportIssue } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import { importSummary } from '@/test/import-fixtures';
import { checkImportFile, fileProblems, importFileName } from './import-file';
import { hasWork, importLoadPath, importPreviewPath, importsListPath } from './imports-api';
import { filterIssues, issuesCsv, issuesCsvName, sheetsWithIssues } from './issues';

const issue = (over: Partial<ImportIssue> = {}): ImportIssue => ({
  sheet: 'Alumnos',
  row: 5,
  column: 'N° doc',
  level: 'error',
  code: 'INVALID_DOCUMENT',
  ...over,
});

const invalid = (errors: { path: string; message: string }[]) =>
  new ApiError(422, 'IMPORT_FILE_INVALID', {
    problem: {
      type: 'x',
      title: 'x',
      status: 422,
      code: 'IMPORT_FILE_INVALID',
      requestId: 'r',
      errors,
    },
  });

describe('F17 · file checks', () => {
  it('sends a plain file name (no path separators, control characters or more than 200)', () => {
    expect(importFileName({ name: 'Carga final.xlsx' })).toBe('Carga final.xlsx');
    expect(importFileName({ name: 'a/b\\c:d*?"<>|.xlsx' })).toBe('a_b_c_d______.xlsx');
    expect(importFileName({ name: '  ' })).toBe('carga.xlsx');
    const long = importFileName({ name: `${'x'.repeat(300)}.xlsx` });
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long.endsWith('.xlsx')).toBe(true);
  });

  it('refuses before sending: not .xlsx, empty or over 5 MB', () => {
    expect(checkImportFile({ name: 'alumnos.xlsx', size: 1000 })).toBeNull();
    expect(checkImportFile({ name: 'ALUMNOS.XLSX', size: 1000 })).toBeNull();
    expect(checkImportFile({ name: 'alumnos.xls', size: 1000 })).toMatch(/Libro de Excel/);
    expect(checkImportFile({ name: 'alumnos.csv', size: 1000 })).toMatch(/\.xlsx/);
    expect(checkImportFile({ name: 'a.xlsx', size: 0 })).toBe('El archivo está vacío.');
    expect(checkImportFile({ name: 'a.xlsx', size: 5_000_001 })).toMatch(/5 MB/);
  });

  it('explains a 422 IMPORT_FILE_INVALID line by line (sheet, column, reason)', () => {
    expect(
      fileProblems(
        invalid([
          { path: 'Alumnos.N° doc', message: 'COLUMN_MISSING' },
          { path: 'Apoderados', message: 'SHEET_MISSING' },
          { path: 'file', message: 'NOT_XLSX' },
          { path: 'Alumnos', message: 'TOO_MANY_ROWS' },
          { path: 'Alumnos', message: 'NO_ROWS' },
          { path: 'Grupos', message: 'SHEET_DUPLICATE' },
          { path: 'file', message: 'SOMETHING_NEW' },
        ]),
      ),
    ).toEqual([
      'Hoja "Alumnos": falta la columna "N° doc". No cambies los títulos de la fila 1.',
      'Falta la hoja "Apoderados". Usa la plantilla oficial.',
      'El archivo no es un libro de Excel (.xlsx). Ábrelo en Excel y usa "Guardar como" → "Libro de Excel".',
      'La hoja "Alumnos" tiene más de 2000 filas.',
      'La hoja "Alumnos" no tiene alumnos (la fila 2 de ejemplo no cuenta).',
      'Hay dos hojas llamadas "Grupos" (solo cambian tildes o mayúsculas).',
      'El archivo no sigue la plantilla.',
    ]);
    expect(fileProblems(new ApiError(409, 'CONFLICT'))).toEqual([]);
    expect(fileProblems(new Error('x'))).toEqual([]);
  });
});

describe('F17 · API paths', () => {
  const file = new File(['x'], 'mi carga.xlsx');
  it('names the file and sends the sha256 of the preview', () => {
    expect(importPreviewPath(file)).toBe('/imports/preview?fileName=mi+carga.xlsx');
    expect(importLoadPath(file, 'ab'.repeat(32))).toBe(
      `/imports?fileName=mi+carga.xlsx&sha256=${'ab'.repeat(32)}`,
    );
    expect(importsListPath(2, 50)).toBe('/imports?page=2&pageSize=50');
  });

  it('has work when a student, group or plan would be created (same rule as the API)', () => {
    const base = importSummary({ studentsCreated: 0 });
    const none = { ...base, groups: { ...base.groups, created: 0 } };
    expect(hasWork(none)).toBe(false);
    expect(hasWork(importSummary({ studentsCreated: 1 }))).toBe(true);
    expect(hasWork({ ...none, groups: { ...none.groups, created: 1 } })).toBe(true);
    expect(hasWork({ ...none, feePlans: { ...none.feePlans, created: 1 } })).toBe(true);
  });
});

describe('F17 · issues', () => {
  const list = [
    issue(),
    issue({ sheet: 'Apoderados', row: 3, column: 'Correo', code: 'INVALID_EMAIL' }),
    issue({ level: 'warning', code: 'NEXT_PAYMENT_ASSUMED', column: 'Fecha del próximo pago' }),
  ];

  it('every issue code has a Spanish message', () => {
    for (const code of IMPORT_ISSUE_CODES) expect(IMPORT_ISSUE_MESSAGES[code]).toBeTruthy();
  });

  it('filters by sheet and type; lists only the sheets with issues, in template order', () => {
    expect(filterIssues(list, 'Alumnos', 'all')).toHaveLength(2);
    expect(filterIssues(list, 'all', 'warning')).toHaveLength(1);
    expect(filterIssues(list, 'Apoderados', 'warning')).toHaveLength(0);
    expect(sheetsWithIssues(list)).toEqual(['Apoderados', 'Alumnos']);
  });

  it('CSV for Excel: BOM, ";" columns, Spanish texts, formulas neutralized', async () => {
    const blob = issuesCsv([...list, issue({ column: '=HYPERLINK("x")', row: null })]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(blob.type).toBe('text/csv;charset=utf-8');
    const lines = new TextDecoder().decode(bytes).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Hoja;Fila;Columna;Tipo;Mensaje');
    expect(lines[1]).toBe('Alumnos;5;N° doc;Error;Documento inválido (DNI = 8 dígitos).');
    expect(lines[3]).toContain(';Aviso;');
    expect(lines[4]).toBe(
      `Alumnos;;"'=HYPERLINK(""x"")";Error;Documento inválido (DNI = 8 dígitos).`,
    );
  });

  it('names the CSV after the uploaded file (safe characters only)', () => {
    expect(issuesCsvName('Carga Borja (nov).xlsx')).toBe('observaciones-Carga-Borja-nov.csv');
    expect(issuesCsvName('.xlsx')).toBe('observaciones-carga.csv');
  });
});
