import { attribute, elements } from './xml-scan.js';

/**
 * The few SpreadsheetML parts the B15 reader needs (shared strings and sheet cells), read with
 * the linear scanner of `xml-scan.ts` (element names may carry a namespace prefix, attributes
 * may use either quote). Malformed parts throw `XmlScanError`.
 */
export type CellValue = string | number | boolean | null;
/** Row number (1-based, as in Excel) → cell values by column index (0 = A). */
export type SheetRows = Map<number, CellValue[]>;

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** XML entities and Excel's `_xHHHH_` escapes (e.g. `_x000D_` for CR). Linear. */
export function decodeXml(text: string): string {
  return text
    .replace(/&(#x[0-9a-fA-F]{1,8}|#[0-9]{1,8}|lt|gt|amp|quot|apos);/g, (_, e: string) => {
      if (e.startsWith('#x')) return safeChar(Number.parseInt(e.slice(2), 16));
      if (e.startsWith('#')) return safeChar(Number.parseInt(e.slice(1), 10));
      return NAMED[e] ?? '';
    })
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, h: string) => safeChar(Number.parseInt(h, 16)));
}

function safeChar(code: number): string {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

/** Concatenated text runs of a string item, without phonetic runs (`<rPh>`). */
function itemText(xml: string): string {
  let clean = '';
  let pos = 0;
  for (const ph of elements(xml, 'rPh')) {
    clean += xml.slice(pos, ph.start);
    pos = ph.end;
  }
  clean += xml.slice(pos);
  let out = '';
  for (const t of elements(clean, 't')) out += decodeXml(t.body ?? '');
  return out;
}

export function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of elements(xml, 'si')) out.push(itemText(si.body ?? ''));
  return out;
}

/** "AB12" → 27 (column index of the cell reference). */
export function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
    if (n > 16_384) return -1;
  }
  return n - 1;
}

function first(xml: string, name: string): string | null {
  for (const e of elements(xml, name)) return e.body ?? '';
  return null;
}

function cellValue(attrs: string, body: string, strings: readonly string[]): CellValue {
  const type = attribute(attrs, 't') ?? 'n';
  if (type === 'inlineStr') {
    const is = first(body, 'is');
    return is === null ? null : itemText(is);
  }
  const v = first(body, 'v');
  if (v === null) return null;
  const raw = decodeXml(v);
  switch (type) {
    case 's':
      return strings[Number(raw)] ?? null;
    case 'b':
      return raw === '1' || raw === 'true';
    case 'e':
      return null; // #N/A, #REF!… (an error is not data)
    case 'str':
    case 'd':
      return raw;
    default: {
      const n = Number(raw);
      return raw.trim() !== '' && Number.isFinite(n) ? n : raw;
    }
  }
}

const isEmpty = (v: CellValue) => v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Cells of a worksheet. Only rows with at least one non-empty value are kept; columns beyond
 * `maxColumns` are ignored. Rows without `r` follow the previous one (allowed by the spec).
 */
export function parseSheetXml(
  xml: string,
  strings: readonly string[],
  maxColumns: number,
): SheetRows {
  const rows: SheetRows = new Map();
  let lastRow = 0;
  for (const row of elements(xml, 'row')) {
    const r = Number(attribute(row.attrs, 'r') ?? lastRow + 1);
    lastRow = Number.isInteger(r) && r > 0 ? r : lastRow + 1;
    const cells: CellValue[] = [];
    let lastCol = -1;
    let any = false;
    for (const c of elements(row.body ?? '', 'c')) {
      const ref = attribute(c.attrs, 'r');
      const col = ref ? columnIndex(ref) : lastCol + 1;
      lastCol = col;
      if (col < 0 || col >= maxColumns) continue;
      const value = c.body === null ? null : cellValue(c.attrs, c.body, strings);
      cells[col] = value;
      if (!isEmpty(value)) any = true;
    }
    if (any)
      rows.set(
        lastRow,
        Array.from(cells, (v) => v ?? null),
      );
  }
  return rows;
}
