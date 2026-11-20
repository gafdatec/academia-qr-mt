import {
  centsToMoney,
  type DocumentTypeName,
  type ImportIssue,
  type ImportIssueCode,
  type ImportIssueLevel,
  type ImportSheet,
  importKey,
  isValidDocument,
  MAX_AMOUNT_CENTS,
} from '@alq/shared';
import type { CellValue } from '../../infra/import/xlsx-xml.js';
import { type ColumnKey, headerOf, type SheetRecord } from './import-columns.js';

/** Every issue of a load, and which rows have an error. */
export class IssueLog {
  readonly list: ImportIssue[] = [];
  private readonly failed = new Set<string>();

  add(
    sheet: ImportSheet,
    row: number | null,
    column: string | null,
    code: ImportIssueCode,
    level: ImportIssueLevel = 'error',
  ): void {
    this.list.push({ sheet, row, column, level, code });
    if (level === 'error' && row !== null) this.failed.add(`${sheet}:${row}`);
  }

  hasError(sheet: ImportSheet, row: number): boolean {
    return this.failed.has(`${sheet}:${row}`);
  }

  count(level: ImportIssueLevel): number {
    return this.list.filter((i) => i.level === level).length;
  }
}

const DAY_MS = 86_400_000;
/** Excel serial 0 = 1899-12-30 (1900 system, after its 1900-02-29 bug) or 1904-01-01. */
const EPOCH_1900 = Date.UTC(1899, 11, 30);
const EPOCH_1904 = Date.UTC(1904, 0, 1);

function isoOf(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

/** Reads typed values out of one row, logging an issue (never the value) when a cell is wrong. */
export class RowReader<S extends ImportSheet> {
  constructor(
    readonly sheet: S,
    private readonly record: SheetRecord<S>,
    private readonly issues: IssueLog,
    private readonly date1904: boolean,
  ) {}

  get row(): number {
    return this.record.row;
  }

  issue(key: ColumnKey<S> | null, code: ImportIssueCode, level: ImportIssueLevel = 'error') {
    this.issues.add(this.sheet, this.row, key ? headerOf(this.sheet, key) : null, code, level);
  }

  private raw(key: ColumnKey<S>): CellValue {
    return this.record.cells[key] ?? null;
  }

  /** Trimmed text (numbers as written, e.g. a DNI typed as a number); null when empty. */
  value(key: ColumnKey<S>, required = false): string | null {
    const v = this.raw(key);
    const text =
      typeof v === 'number'
        ? String(v)
        : typeof v === 'boolean'
          ? v
            ? 'Sí'
            : 'No'
          : (v ?? '').replace(/\s+/g, ' ').trim();
    if (text === '') {
      if (required) this.issue(key, 'REQUIRED');
      return null;
    }
    return text;
  }

  /** Human text between min and max characters, without control characters. */
  text(key: ColumnKey<S>, min: number, max: number, required = false): string | null {
    const t = this.value(key, required);
    if (t === null) return null;
    // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
    if (t.length < min || t.length > max || /[\u0000-\u001f\u007f]/.test(t)) {
      this.issue(key, 'INVALID_TEXT');
      return null;
    }
    return t;
  }

  /** Value of a drop-down list (Spanish label → enum). */
  option<T>(key: ColumnKey<S>, table: ReadonlyMap<string, T>, required = false): T | null {
    const t = this.value(key, required);
    if (t === null) return null;
    const v = table.get(importKey(t));
    if (v === undefined) this.issue(key, 'INVALID_OPTION');
    return v ?? null;
  }

  /**
   * Document number: uppercased, dots, spaces and dashes dropped. A DNI typed as a NUMBER with
   * 7 digits lost its leading zero in Excel: it is padded back to 8.
   */
  document(key: ColumnKey<S>, type: DocumentTypeName | null, required = true): string | null {
    const raw = this.raw(key);
    let t = this.value(key, required);
    if (t === null) return null;
    t = t.replace(/[.\s-]/g, '').toUpperCase();
    if (type === 'DNI' && typeof raw === 'number' && /^[0-9]{7}$/.test(t)) t = `0${t}`;
    if (!isValidDocument(type ?? 'DNI', t)) {
      this.issue(key, 'INVALID_DOCUMENT');
      return null;
    }
    return t;
  }

  /** Date as YYYY-MM-DD from an Excel date (serial) or a text dd/mm/aaaa (or aaaa-mm-dd). */
  date(key: ColumnKey<S>, required = false): string | null {
    const v = this.raw(key);
    if (typeof v === 'number') {
      if (v >= 1 && v < 2_958_466 && Number.isFinite(v)) {
        const ms = (this.date1904 ? EPOCH_1904 : EPOCH_1900) + Math.floor(v) * DAY_MS;
        return new Date(ms).toISOString().slice(0, 10);
      }
      this.issue(key, 'INVALID_DATE');
      return null;
    }
    const t = this.value(key, required);
    if (t === null) return null;
    let iso: string | null = null;
    const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
    const ymd = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(t);
    if (dmy) iso = isoOf(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
    else if (ymd) iso = isoOf(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
    if (!iso) this.issue(key, 'INVALID_DATE');
    return iso;
  }

  /** Time HH:MM from an Excel time (fraction of a day) or a text "16:00". */
  time(key: ColumnKey<S>, required = false): string | null {
    const v = this.raw(key);
    let minutes: number | null = null;
    if (typeof v === 'number') {
      const fraction = v - Math.floor(v);
      minutes = v >= 0 && v < 2 ? Math.round(fraction * 1440) % 1440 : null;
    } else {
      const t = this.value(key, required);
      if (t === null) return null;
      const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t);
      if (m && Number(m[1]) < 24 && Number(m[2]) < 60) minutes = Number(m[1]) * 60 + Number(m[2]);
    }
    if (minutes === null) {
      this.issue(key, 'INVALID_TIME');
      return null;
    }
    const h = String(Math.floor(minutes / 60)).padStart(2, '0');
    return `${h}:${String(minutes % 60).padStart(2, '0')}`;
  }

  /** Whole number in [min, max]. */
  int(key: ColumnKey<S>, min: number, max: number, required = false): number | null {
    const t = this.value(key, required);
    if (t === null) return null;
    const n = Number(t);
    if (!Number.isInteger(n) || n < min || n > max) {
      this.issue(key, 'INVALID_NUMBER');
      return null;
    }
    return n;
  }

  /** Money in soles as a normalized string ("120.50"); "S/", spaces and a decimal comma allowed. */
  money(key: ColumnKey<S>, required = false): string | null {
    const v = this.raw(key);
    let cents: number | null = null;
    if (typeof v === 'number') {
      const c = Math.round(v * 100);
      cents = Math.abs(v * 100 - c) < 1e-6 ? c : null;
    } else {
      const t = this.value(key, required);
      if (t === null) return null;
      const m = /^(?:S\/\.?)?\s*([0-9]{1,5})(?:[.,]([0-9]{1,2}))?$/i.exec(t.replace(/\s/g, ''));
      if (m) cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
    }
    if (cents === null || cents < 0 || cents > MAX_AMOUNT_CENTS) {
      this.issue(key, 'INVALID_MONEY');
      return null;
    }
    return centsToMoney(cents);
  }
}
