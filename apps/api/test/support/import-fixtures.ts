import type { Snapshot } from '../../src/modules/imports/import-snapshot.js';
import { buildXlsx, excelDate, HEADERS, type TestCell } from './import-xlsx.js';

/**
 * Rows of the B15 template built from named values (columns in the template's order), so the
 * tests read like the sheet: `alumno({ doc: '70000001', g1: '45678912' })`.
 */
const KEYS = {
  Grupos: [
    'n',
    'site',
    'name',
    'category',
    'from',
    'to',
    'coach',
    'capacity',
    'day',
    'start',
    'end',
    'place',
  ],
  Planes: ['n', 'site', 'name', 'amount', 'mode', 'dueDay', 'description'],
  Apoderados: [
    'n',
    'docType',
    'doc',
    'last',
    'first',
    'phone',
    'email',
    'address',
    'notify',
    'consent',
    'image',
  ],
  Alumnos: [
    'n',
    'site',
    'last',
    'first',
    'docType',
    'doc',
    'birth',
    'enrolled',
    'group',
    'plan',
    'discount',
    'reason',
    'next',
    'debt',
    'uniform',
    'g1',
    'rel1',
    'g2',
    'rel2',
    'notes',
  ],
} as const;
type Keys<S extends keyof typeof KEYS> = (typeof KEYS)[S][number];
export type Row<S extends keyof typeof KEYS> = Partial<Record<Keys<S>, TestCell>>;

function row<S extends keyof typeof KEYS>(sheet: S, base: Row<S>, over: Row<S>): TestCell[] {
  const v = { ...base, ...over } as Record<string, TestCell>;
  return KEYS[sheet].map((k) => v[k] ?? null);
}

export const grupo = (over: Row<'Grupos'> = {}) =>
  row(
    'Grupos',
    { n: 1, site: 'San Borja', name: 'Sub-10 A', category: 'Sub-10', from: 2015, to: 2016 },
    { coach: 'Luis', capacity: 2, day: 'Lunes', start: 16 / 24, end: 17.5 / 24, ...over },
  );

export const plan = (over: Row<'Planes'> = {}) =>
  row(
    'Planes',
    { n: 1, site: 'San Borja', name: 'Mensualidad', amount: 120 },
    { mode: 'Cada 30 días desde la inscripción', ...over },
  );

export const apoderado = (doc: string, over: Row<'Apoderados'> = {}) =>
  row(
    'Apoderados',
    { n: 1, docType: 'DNI', doc, last: 'Huamán Torres', first: 'María', phone: '987654321' },
    { email: `m${doc}@correo.pe`, notify: 'Sí', consent: 'Sí', image: 'No', ...over },
  );

export const alumno = (doc: string, over: Row<'Alumnos'> = {}) =>
  row(
    'Alumnos',
    {
      n: 1,
      site: 'San Borja',
      last: 'Huamán Huamán',
      first: 'Diego',
      docType: 'DNI',
      doc,
      birth: excelDate('2015-05-14'),
      enrolled: excelDate('2025-03-03'),
    },
    {
      group: 'Sub-10 A',
      plan: 'Mensualidad',
      next: excelDate('2026-12-03'),
      uniform: 'No',
      g1: '45678912',
      rel1: 'Madre',
      ...over,
    },
  );

export interface WorkbookRows {
  locales?: TestCell[][];
  grupos?: TestCell[][];
  planes?: TestCell[][];
  apoderados?: TestCell[][];
  alumnos: TestCell[][];
}

/** A workbook like the template (defaults: one group, one plan, one guardian). */
export function workbook(rows: WorkbookRows): Buffer {
  return buildXlsx({
    ...(rows.locales ? { Locales: [[...HEADERS.Locales], ...rows.locales] } : {}),
    Grupos: [[...HEADERS.Grupos], ...(rows.grupos ?? [grupo()])],
    Planes: [[...HEADERS.Planes], ...(rows.planes ?? [plan()])],
    Apoderados: [[...HEADERS.Apoderados], ...(rows.apoderados ?? [apoderado('45678912')])],
    Alumnos: [[...HEADERS.Alumnos], ...rows.alumnos],
  });
}

/** What the database holds in the unit tests: "San Borja" (active) and "Miraflores" (inactive). */
export function snapshot(extra: Partial<Snapshot> = {}): Snapshot {
  return {
    sites: new Map([
      ['san borja', { id: 'site-1', name: 'San Borja', active: true, dueSoonReminderDays: 3 }],
      ['miraflores', { id: 'site-2', name: 'Miraflores', active: false, dueSoonReminderDays: 3 }],
    ]),
    groups: new Map(),
    plans: new Map(),
    guardians: new Map(),
    students: new Map(),
    ...extra,
  };
}
