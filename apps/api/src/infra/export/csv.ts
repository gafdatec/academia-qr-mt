import { type Cell, type CellType, peruDate, type Sheet } from './table.js';

const BOM = '﻿';
const SEPARATOR = ';';
const EOL = '\r\n';

/**
 * Text that a spreadsheet could run as a formula gets a leading apostrophe (OWASP CSV
 * injection): `= + - @`, tab or CR at the start, also after leading spaces (B12.1) and their
 * full-width forms `＝ ＋ － ＠` (some locales convert them). Only text cells: numbers stay numbers.
 */
const FORMULA_START = /^(?:[\t\r]|[\s\u3000]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/;

export function neutralizeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

function quote(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function format(value: Cell, type: CellType): string {
  if (value === null || value === '') return '';
  switch (type) {
    case 'int':
      return String(Math.trunc(Number(value)));
    case 'money':
      return Number(value).toFixed(2);
    case 'percent':
      return `${(Number(value) * 100).toFixed(1)}%`;
    case 'date':
      return peruDate(String(value));
    case 'datetime':
      return `${peruDate(String(value).slice(0, 10))} ${String(value).slice(11, 16)}`;
    default:
      return quote(neutralizeFormula(String(value)));
  }
}

/**
 * CSV that opens well in Excel (Peru): UTF-8 with BOM, `;` separator, CRLF line ends, dates
 * `dd/mm/aaaa`, money with 2 decimals and a dot.
 */
export function toCsv(sheet: Sheet): Buffer {
  const lines = [sheet.columns.map((c) => quote(neutralizeFormula(c.header))).join(SEPARATOR)];
  for (const row of sheet.rows) {
    lines.push(sheet.columns.map((c, i) => format(row[i] ?? null, c.type)).join(SEPARATOR));
  }
  return Buffer.from(BOM + lines.join(EOL) + EOL, 'utf8');
}
