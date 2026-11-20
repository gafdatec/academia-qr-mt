/**
 * Tabular export model (B12 reports), rendered by `csv.ts` and `xlsx.ts`. Values are already
 * final: business code never builds CSV/XML by hand.
 *
 * Cell values by column type:
 * - `text`: string (never interpreted: CSV neutralizes formulas, XLSX stores inline strings)
 * - `int`: integer · `money`: decimal string in soles ("120.50") · `percent`: fraction (0.85)
 * - `date`: `YYYY-MM-DD` · `datetime`: Lima wall clock `YYYY-MM-DDTHH:MM`
 * `null` is an empty cell.
 */
export type CellType = 'text' | 'int' | 'money' | 'percent' | 'date' | 'datetime';
export type Cell = string | number | null;

export interface Column {
  header: string;
  type: CellType;
  /** Approximate width in characters (XLSX). */
  width?: number;
}

export interface Sheet {
  /** ≤ 31 characters, without `[]:*?/\`. */
  name: string;
  columns: Column[];
  rows: Cell[][];
}

export interface Workbook {
  /** The first sheet is the one exported as CSV. */
  sheets: Sheet[];
}

/** `YYYY-MM-DD` → `dd/mm/aaaa` (Peru). */
export function peruDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Lima wall clock `YYYY-MM-DDTHH:MM` of an instant (Lima is UTC−5 all year). */
export function limaDateTime(instant: Date): string {
  return new Date(instant.getTime() - 5 * 3_600_000).toISOString().slice(0, 16);
}
