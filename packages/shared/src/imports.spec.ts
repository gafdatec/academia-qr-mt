import { describe, expect, it } from 'vitest';
import {
  IMPORT_BILLING_MODES,
  IMPORT_ISSUE_MESSAGES,
  IMPORT_RELATIONSHIPS,
  IMPORT_WEEKDAYS,
  IMPORT_YES_NO,
  importKey,
} from './import-labels.js';
import {
  IMPORT_ISSUE_CODES,
  ImportCommitQuerySchema,
  ImportPreviewQuerySchema,
} from './imports.js';

describe('B15 · import contracts', () => {
  it('importKey ignores accents, case, asterisks, parentheses and extra spaces', () => {
    expect(importKey('  N° de documento * ')).toBe('n° de documento');
    expect(importKey('Autoriza tratamiento de datos (Ley 29733) *')).toBe(
      'autoriza tratamiento de datos ley 29733',
    );
    expect(importKey('MIÉRCOLES')).toBe('miercoles');
  });

  it('drop-down values of the template map to the enums', () => {
    expect(IMPORT_RELATIONSHIPS.get(importKey('Abuelo(a)'))).toBe('GRANDPARENT');
    expect(IMPORT_RELATIONSHIPS.get(importKey('madre'))).toBe('MOTHER');
    expect(IMPORT_YES_NO.get(importKey('SI'))).toBe('yes');
    expect(IMPORT_WEEKDAYS.get(importKey('Sábado'))).toBe('SATURDAY');
    expect(IMPORT_BILLING_MODES.get(importKey('Cada 30 días desde la inscripción'))).toBe(
      'ENROLLMENT_CYCLE',
    );
  });

  it('every issue code has a Spanish message', () => {
    for (const code of IMPORT_ISSUE_CODES) expect(IMPORT_ISSUE_MESSAGES[code]).toMatch(/\.$/);
  });

  it('file names are plain names; the confirmation needs the sha256 of the preview', () => {
    expect(ImportPreviewQuerySchema.parse({}).fileName).toBe('carga.xlsx');
    expect(ImportPreviewQuerySchema.safeParse({ fileName: '../x.xlsx' }).success).toBe(false);
    expect(ImportPreviewQuerySchema.safeParse({ fileName: 'a\u0001.xlsx' }).success).toBe(false);
    expect(ImportCommitQuerySchema.safeParse({ sha256: 'abc' }).success).toBe(false);
    expect(ImportCommitQuerySchema.parse({ sha256: 'A'.repeat(64) }).sha256).toBe('a'.repeat(64));
  });
});
