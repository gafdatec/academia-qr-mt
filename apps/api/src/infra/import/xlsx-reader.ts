import { strFromU8, type UnzipFileInfo, unzipSync } from 'fflate';
import { decodeXml, parseSharedStrings, parseSheetXml, type SheetRows } from './xlsx-xml.js';
import { attribute, elements, XmlScanError } from './xml-scan.js';

/**
 * Minimal .xlsx READER (B15) on fflate, the zip library the reports already use (B12): reads the
 * cached values of the requested sheets and nothing else. Formulas are never evaluated (only
 * their last value is read), macros, images and external links are never unpacked.
 *
 * Zip-bomb guard: only the needed parts are inflated, each one at most `MAX_PART_BYTES` and all
 * of them at most `MAX_TOTAL_BYTES` (sizes declared in the zip directory; fflate inflates into a
 * buffer of the declared size, so a lying header cannot grow it).
 */
export const MAX_PART_BYTES = 30_000_000;
export const MAX_TOTAL_BYTES = 40_000_000;

export type XlsxReadErrorReason =
  | 'NOT_XLSX'
  | 'CORRUPT'
  | 'TOO_LARGE'
  | 'TOO_MANY_ROWS'
  | 'SHEET_MISSING'
  | 'SHEET_DUPLICATE';

export class XlsxReadError extends Error {
  constructor(
    readonly reason: XlsxReadErrorReason,
    readonly sheet?: string,
  ) {
    super(`xlsx: ${reason}${sheet ? ` (${sheet})` : ''}`);
    this.name = 'XlsxReadError';
  }
}

export interface ReadWorkbook {
  /** Workbook uses the 1904 date system (old Mac files). */
  date1904: boolean;
  /** Requested sheets that exist, by their name as written in the workbook. */
  sheets: Map<string, SheetRows>;
}

export interface ReadOptions {
  /** Sheet names to read (matched case- and accent-insensitively by `sheetKey`). */
  sheets: readonly string[];
  maxRows: number;
  maxColumns: number;
  sheetKey: (name: string) => string;
}

const WORKBOOK = 'xl/workbook.xml';
const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels';
const SHARED_STRINGS = 'xl/sharedStrings.xml';

function unzipParts(bytes: Uint8Array, wanted: (name: string) => boolean) {
  let total = 0;
  const filter = (file: UnzipFileInfo) => {
    if (!wanted(file.name)) return false;
    if (file.originalSize > MAX_PART_BYTES) throw new XlsxReadError('TOO_LARGE');
    total += file.originalSize;
    if (total > MAX_TOTAL_BYTES) throw new XlsxReadError('TOO_LARGE');
    return true;
  };
  try {
    return unzipSync(bytes, { filter });
  } catch (error) {
    if (error instanceof XlsxReadError) throw error;
    throw new XlsxReadError('CORRUPT');
  }
}

const attr = (tag: string, name: string) => {
  const v = attribute(tag, name);
  return v === null ? null : decodeXml(v);
};

/** Zip path of a relationship target; only parts under `xl/`, never `..` (B15-B PARSE-04). */
function partPath(target: string): string | null {
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const segments = path.split('/').filter((s) => s !== '.' && s !== '');
  if (segments[0] !== 'xl' || segments.includes('..')) return null;
  return segments.join('/');
}

/** Sheet name → zip path of its XML, from workbook.xml and its relationships. */
function sheetPaths(workbook: string, rels: string): Map<string, string> {
  const targets = new Map<string, string>();
  for (const r of elements(rels, 'Relationship')) {
    const id = attr(r.attrs, 'Id');
    const path = partPath(attr(r.attrs, 'Target') ?? '');
    if (id && path) targets.set(id, path);
  }
  const out = new Map<string, string>();
  for (const sheet of elements(workbook, 'sheet')) {
    const name = attr(sheet.attrs, 'name');
    const id = attr(sheet.attrs, ':id');
    const path = id ? targets.get(id) : undefined;
    if (name && path) out.set(name, path);
  }
  return out;
}

/**
 * fflate inflates each part into a buffer of its DECLARED size and never past it (a part whose
 * header lies about its size comes out truncated, i.e. invalid XML), so the declared sizes
 * checked below bound the memory (B15-B PARSE-01, covered by a unit test).
 */
const startsWithZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;

export function readXlsx(bytes: Uint8Array, opts: ReadOptions): ReadWorkbook {
  if (!startsWithZip(bytes)) throw new XlsxReadError('NOT_XLSX');
  try {
    return read(bytes, opts);
  } catch (error) {
    if (error instanceof XmlScanError) throw new XlsxReadError('CORRUPT');
    throw error;
  }
}

function read(bytes: Uint8Array, opts: ReadOptions): ReadWorkbook {
  const meta = unzipParts(
    bytes,
    (n) => n === WORKBOOK || n === WORKBOOK_RELS || n === SHARED_STRINGS,
  );
  const workbookPart = meta[WORKBOOK];
  const relsPart = meta[WORKBOOK_RELS];
  if (!workbookPart || !relsPart) throw new XlsxReadError('NOT_XLSX');
  const workbook = strFromU8(workbookPart);
  let date1904 = false;
  for (const pr of elements(workbook, 'workbookPr')) {
    const v = attribute(pr.attrs, 'date1904');
    date1904 = v === '1' || v === 'true';
  }
  const paths = sheetPaths(workbook, strFromU8(relsPart));
  const strings = meta[SHARED_STRINGS] ? parseSharedStrings(strFromU8(meta[SHARED_STRINGS])) : [];

  const wantedKeys = new Set(opts.sheets.map(opts.sheetKey));
  const chosen = new Map<string, string>();
  for (const [name, path] of paths) {
    const key = opts.sheetKey(name);
    if (!wantedKeys.has(key)) continue;
    // "Alumnos" and "ALUMNOS"/"Álumnos": which one is meant is unknown (B15-B PARSE-05).
    if ([...chosen.keys()].some((n) => opts.sheetKey(n) === key)) {
      throw new XlsxReadError('SHEET_DUPLICATE', name);
    }
    chosen.set(name, path);
  }
  const wantedPaths = new Set(chosen.values());
  const parts = unzipParts(bytes, (n) => wantedPaths.has(n));
  const sheets = new Map<string, SheetRows>();
  for (const [name, path] of chosen) {
    const part = parts[path];
    if (!part) throw new XlsxReadError('CORRUPT', name);
    const rows = parseSheetXml(strFromU8(part), strings, opts.maxColumns);
    if (rows.size > opts.maxRows + 1) throw new XlsxReadError('TOO_MANY_ROWS', name);
    sheets.set(name, rows);
  }
  return { date1904, sheets };
}
