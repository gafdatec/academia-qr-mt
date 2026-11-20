import { IMPORT_SHEETS, type ImportSheet, importKey } from '@alq/shared';
import type { CellValue, SheetRows } from '../../infra/import/xlsx-xml.js';

/**
 * Columns of each sheet of the template sent to the client (tareas/B15-F17-plantilla-importacion).
 * Headers are matched with `importKey` (no accents, case, `*` or parentheses), so "Nº", extra
 * spaces or a missing asterisk still match. `need`: the column must exist in the sheet.
 */
interface ColumnDef {
  header: string;
  aliases?: string[];
  need?: boolean;
}

export const COLUMNS = {
  Locales: {
    name: { header: 'Nombre del local', need: true },
  },
  Grupos: {
    site: { header: 'Local', need: true },
    name: { header: 'Nombre del grupo', need: true },
    category: { header: 'Categoría' },
    minYear: { header: 'Año de nacimiento desde' },
    maxYear: { header: 'Año de nacimiento hasta' },
    coach: { header: 'Profesor' },
    capacity: { header: 'Cupo máximo', aliases: ['Cupo'] },
    weekday: { header: 'Día', aliases: ['Días'], need: true },
    start: { header: 'Hora inicio', need: true },
    end: { header: 'Hora fin', need: true },
    location: { header: 'Cancha / lugar', aliases: ['Cancha', 'Lugar'] },
  },
  Planes: {
    site: { header: 'Local', need: true },
    name: { header: 'Nombre del plan', need: true },
    amount: { header: 'Monto S/', aliases: ['Monto'], need: true },
    mode: { header: 'Forma de cobro', need: true },
    dueDay: { header: 'Día de vencimiento solo mes calendario', aliases: ['Día de vencimiento'] },
    description: { header: 'Descripción' },
  },
  Apoderados: {
    docType: { header: 'Tipo de documento', need: true },
    doc: { header: 'N° de documento', aliases: ['Nº de documento', 'DNI'], need: true },
    lastName: { header: 'Apellidos', need: true },
    firstName: { header: 'Nombres', need: true },
    phone: { header: 'Celular', need: true },
    email: { header: 'Correo electrónico', aliases: ['Correo', 'Email'], need: true },
    address: { header: 'Dirección' },
    notify: { header: 'Recibir comunicados por correo' },
    dataConsent: {
      header: 'Autoriza tratamiento de datos Ley 29733',
      aliases: ['Autoriza tratamiento de datos', 'Autoriza datos'],
      need: true,
    },
    imageConsent: { header: 'Autoriza uso de imagen del menor', aliases: ['Autoriza imagen'] },
  },
  Alumnos: {
    site: { header: 'Local', need: true },
    lastName: { header: 'Apellidos', need: true },
    firstName: { header: 'Nombres', need: true },
    docType: { header: 'Tipo de documento', need: true },
    doc: { header: 'N° de documento', aliases: ['Nº de documento', 'DNI'], need: true },
    birthDate: { header: 'Fecha de nacimiento', need: true },
    enrollmentDate: { header: 'Fecha de inscripción', need: true },
    group: { header: 'Grupo', need: true },
    plan: { header: 'Plan de cuota', aliases: ['Plan'] },
    discount: { header: 'Descuento S/', aliases: ['Descuento'] },
    discountReason: { header: 'Motivo del descuento' },
    nextPayment: { header: 'Fecha del próximo pago', aliases: ['Próximo pago'] },
    debt: { header: 'Deuda pendiente hoy S/', aliases: ['Deuda pendiente hoy', 'Deuda'] },
    uniform: { header: 'Uniforme entregado' },
    guardian1: { header: 'DNI apoderado principal', need: true },
    relationship1: { header: 'Parentesco apoderado principal', need: true },
    guardian2: { header: 'DNI segundo apoderado' },
    relationship2: { header: 'Parentesco segundo apoderado' },
    notes: { header: 'Observaciones' },
  },
} as const satisfies Record<ImportSheet, Record<string, ColumnDef>>;

export type ColumnKey<S extends ImportSheet> = keyof (typeof COLUMNS)[S] & string;

/** A data row of a sheet: its Excel row number and the value of each known column. */
export interface SheetRecord<S extends ImportSheet> {
  row: number;
  cells: Partial<Record<ColumnKey<S>, CellValue>>;
}

export interface MappedSheet<S extends ImportSheet> {
  records: SheetRecord<S>[];
  /** Columns the template requires that are not in the sheet (header text). */
  missing: string[];
}

const EXAMPLE = 'ejemplo';
const NUMBER_COLUMN = new Set(['n°', 'nº', 'n', 'no', 'nro']);

const isBlank = (v: CellValue | undefined) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Header row (row 1) → known columns; data rows from row 2. The example row (first cell
 * "EJEMPLO"), the automatic ESTADO column and rows with only the prefilled N° are ignored.
 */
export function mapSheet<S extends ImportSheet>(sheet: S, rows: SheetRows): MappedSheet<S> {
  const defs = COLUMNS[sheet] as Record<string, ColumnDef>;
  const header = rows.get(1) ?? [];
  const byKey = new Map<string, number>();
  header.forEach((cell, index) => {
    if (typeof cell === 'string') byKey.set(importKey(cell), index);
  });
  const position = new Map<string, number>();
  const missing: string[] = [];
  for (const [key, def] of Object.entries(defs)) {
    const names = [def.header, ...(def.aliases ?? [])].map(importKey);
    const index = names.map((n) => byKey.get(n)).find((i) => i !== undefined);
    if (index !== undefined) position.set(key, index);
    else if (def.need) missing.push(def.header);
  }
  const numberIndex = [...byKey.entries()].find(([k]) => NUMBER_COLUMN.has(k))?.[1];
  const records: SheetRecord<S>[] = [];
  for (const [row, cells] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    if (row === 1) continue;
    const first = numberIndex === undefined ? undefined : cells[numberIndex];
    if (typeof first === 'string' && importKey(first) === EXAMPLE) continue;
    const values: Record<string, CellValue> = {};
    let any = false;
    for (const [key, index] of position) {
      const v = cells[index] ?? null;
      values[key] = v;
      if (!isBlank(v)) any = true;
    }
    if (any) records.push({ row, cells: values as SheetRecord<S>['cells'] });
  }
  return { records, missing };
}

/** Header text of a column, for issues. */
export function headerOf<S extends ImportSheet>(sheet: S, key: ColumnKey<S>): string {
  return (COLUMNS[sheet] as Record<string, ColumnDef>)[key]?.header ?? key;
}

export const SHEET_NAMES: readonly ImportSheet[] = IMPORT_SHEETS;
