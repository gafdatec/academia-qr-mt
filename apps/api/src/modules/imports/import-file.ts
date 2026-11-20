import { createHash } from 'node:crypto';
import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  IMPORT_SHEETS,
  type ImportSheet,
  importKey,
} from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { readXlsx, XlsxReadError } from '../../infra/import/xlsx-reader.js';
import type { SheetRows } from '../../infra/import/xlsx-xml.js';
import { IssueLog } from './import-cells.js';
import { type MappedSheet, mapSheet } from './import-columns.js';
import {
  type GroupRow,
  type GuardianRow,
  type PlanRow,
  parseGroups,
  parseGuardians,
  parsePlans,
  parseSites,
  parseStudents,
  type SiteRow,
  type StudentRow,
} from './import-rows.js';

/** Sheets the file must have; Locales, Grupos and Planes may be left out (system data is used). */
const REQUIRED_SHEETS: readonly ImportSheet[] = ['Apoderados', 'Alumnos'];
const MAX_COLUMNS = 40;

export interface ParsedFile {
  sha256: string;
  log: IssueLog;
  sites: SiteRow[];
  groups: GroupRow[];
  plans: PlanRow[];
  guardians: GuardianRow[];
  students: StudentRow[];
}

const READ_ERRORS: Record<string, string> = {
  NOT_XLSX: 'The file is not an .xlsx workbook (save it as "Libro de Excel").',
  CORRUPT: 'The file is damaged or could not be read.',
  TOO_LARGE: 'The workbook is too large once uncompressed.',
  TOO_MANY_ROWS: `A sheet has more than ${IMPORT_MAX_ROWS} rows.`,
  SHEET_MISSING: 'A required sheet is missing.',
  SHEET_DUPLICATE: 'Two sheets have the same name (differing only in accents or case).',
};

function fileInvalid(errors: Array<{ path: string; message: string }>, detail?: string) {
  return new AppException(HttpStatus.UNPROCESSABLE_ENTITY, 'IMPORT_FILE_INVALID', {
    detail: detail ?? 'The file does not follow the template.',
    errors,
  });
}

export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Bytes of the upload (raw body), or 400/413 when there is nothing usable. */
export function uploadBytes(body: unknown): Uint8Array {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new AppException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'UNSUPPORTED_MEDIA_TYPE', {
      detail:
        'Send the .xlsx file as the request body (application/vnd.openxmlformats-officedocument.spreadsheetml.sheet).',
    });
  }
  if (body.length > IMPORT_MAX_BYTES) {
    throw new AppException(HttpStatus.PAYLOAD_TOO_LARGE, 'PAYLOAD_TOO_LARGE');
  }
  return new Uint8Array(body.buffer, body.byteOffset, body.length);
}

/** Reads the workbook and every row of the template sheets (no database access). */
export function parseFile(bytes: Uint8Array): ParsedFile {
  let sheets: Map<string, SheetRows>;
  let date1904: boolean;
  try {
    ({ sheets, date1904 } = readXlsx(bytes, {
      sheets: IMPORT_SHEETS,
      maxRows: IMPORT_MAX_ROWS,
      maxColumns: MAX_COLUMNS,
      sheetKey: importKey,
    }));
  } catch (error) {
    if (!(error instanceof XlsxReadError)) throw error;
    throw fileInvalid(
      [{ path: error.sheet ?? 'file', message: error.reason }],
      READ_ERRORS[error.reason],
    );
  }
  const found = new Map([...sheets].map(([name, rows]) => [importKey(name), rows]));
  const errors: Array<{ path: string; message: string }> = [];
  const mapped = <S extends ImportSheet>(sheet: S): MappedSheet<S> => {
    const rows = found.get(importKey(sheet));
    if (!rows) {
      if (REQUIRED_SHEETS.includes(sheet)) errors.push({ path: sheet, message: 'SHEET_MISSING' });
      return { records: [], missing: [] };
    }
    const m = mapSheet(sheet, rows);
    for (const header of m.missing)
      errors.push({ path: `${sheet}.${header}`, message: 'COLUMN_MISSING' });
    return m;
  };
  const locales = mapped('Locales');
  const grupos = mapped('Grupos');
  const planes = mapped('Planes');
  const apoderados = mapped('Apoderados');
  const alumnos = mapped('Alumnos');
  if (errors.length > 0) throw fileInvalid(errors);
  if (alumnos.records.length === 0) {
    throw fileInvalid([{ path: 'Alumnos', message: 'NO_ROWS' }], 'The sheet Alumnos has no rows.');
  }
  const log = new IssueLog();
  return {
    sha256: sha256Of(bytes),
    log,
    sites: parseSites(locales, log, date1904),
    groups: parseGroups(grupos, log, date1904),
    plans: parsePlans(planes, log, date1904),
    guardians: parseGuardians(apoderados, log, date1904),
    students: parseStudents(alumnos, log, date1904),
  };
}
