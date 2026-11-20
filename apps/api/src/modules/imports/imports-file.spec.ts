import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  alumno,
  apoderado,
  grupo,
  plan,
  snapshot,
  workbook,
} from '../../../test/support/import-fixtures.js';
import { buildXlsx, HEADERS } from '../../../test/support/import-xlsx.js';
import { AppException } from '../../common/errors/app.exception.js';
import { buildPlan } from './import-build.js';
import { parseFile } from './import-file.js';
import { summarize } from './import-summary.js';

const TODAY = '2026-11-17';
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url)));

function failure(bytes: Uint8Array) {
  try {
    parseFile(bytes);
  } catch (e) {
    return e instanceof AppException ? [e.code, e.errors?.map((x) => x.message)] : e;
  }
  return 'parsed';
}

describe('B15 · xlsx reader and template', () => {
  it('refuses what is not an xlsx, the empty template and a file without the required parts', () => {
    const csv = new Uint8Array(Buffer.from('nombre;dni\nAna;123'));
    expect(failure(csv)).toEqual(['IMPORT_FILE_INVALID', ['NOT_XLSX']]);
    expect(failure(fixture('plantilla-vacia.xlsx'))).toEqual(['IMPORT_FILE_INVALID', ['NO_ROWS']]);
    const partial = buildXlsx({ Alumnos: [[...HEADERS.Alumnos].slice(0, 5)] });
    expect(failure(new Uint8Array(partial))).toEqual([
      'IMPORT_FILE_INVALID',
      expect.arrayContaining(['SHEET_MISSING', 'COLUMN_MISSING']),
    ]);
  });

  it('reads the real template (shared strings, dates, times) and validates each cell', () => {
    const f = parseFile(fixture('plantilla-con-datos.xlsx'));
    expect([f.guardians.length, f.students.length, f.groups.length, f.plans.length]).toEqual([
      3, 4, 1, 1,
    ]);
    expect(f.groups[0]?.slots).toEqual([
      { weekday: 'MONDAY', startTime: '16:00', endTime: '17:00', location: null },
    ]);
    expect(f.students[0]).toMatchObject({
      doc: '78912345',
      birthDate: '2015-01-01',
      enrollmentDate: '2025-03-03',
      nextPayment: '2026-12-03',
      uniform: true,
      guardians: [{ doc: '45678912', relationship: 'MOTHER', column: 'guardian1' }],
    });
    const p = buildPlan(f, snapshot(), TODAY);
    const codes = p.file.log.list.map((i) => `${i.sheet}:${i.row}:${i.code}`);
    expect(codes).toEqual(
      expect.arrayContaining([
        'Apoderados:4:INVALID_DOCUMENT',
        'Apoderados:4:INVALID_TEXT',
        'Apoderados:4:INVALID_EMAIL',
        'Apoderados:5:CONSENT_PENDING',
      ]),
    );
    expect(p.students.map((s) => s.row.doc)).toEqual(['78912345']);
    expect(summarize(p)).toMatchObject({
      groups: { created: 1, schedules: 1 },
      feePlans: { created: 1 },
      guardians: { created: 1, consentPending: 0 },
      students: { rows: 4, created: 1, skipped: 3 },
      uniformDeliveries: 1,
    });
    // The issues never carry cell values.
    expect(JSON.stringify(p.file.log.list)).not.toMatch(/Perez|45678912|ana@/);
  });

  it('cells: DNI typed as a number keeps its zero, money with comma, text dates, day lists', () => {
    const f = parseFile(
      new Uint8Array(
        workbook({
          grupos: [
            grupo({ site: 'san borja', day: 'Lunes, Miércoles', start: '16:00', end: '17:30' }),
          ],
          planes: [plan({ amount: 'S/ 120,5' })],
          apoderados: [
            apoderado('x', {
              doc: 4567891,
              phone: '+51 987 654 321',
              email: 'Ana@Correo.PE',
              image: 'Sí',
            }),
          ],
          alumnos: [
            alumno('78912345', {
              birth: '14/05/2015',
              enrolled: '3/3/2025',
              next: null,
              debt: '50',
              g1: '04567891',
            }),
          ],
        }),
      ),
    );
    expect(f.guardians[0]).toMatchObject({
      doc: '04567891',
      phone: '987654321',
      email: 'ana@correo.pe',
      imageConsent: true,
    });
    expect(f.plans[0]?.amount).toBe('120.50');
    expect(f.groups[0]?.slots.map((s) => s.weekday)).toEqual(['MONDAY', 'WEDNESDAY']);
    expect(f.students[0]).toMatchObject({
      birthDate: '2015-05-14',
      enrollmentDate: '2025-03-03',
      debt: '50.00',
    });
    const p = buildPlan(f, snapshot(), TODAY);
    // No next payment: the next monthly date of the enrollment day (the 3rd) from today.
    expect(p.students[0]?.anchor).toBe('2026-12-03');
    expect(p.file.log.list.map((i) => `${i.row}:${i.code}`)).toContain('2:NEXT_PAYMENT_ASSUMED');
  });

  it('wrong cells are reported by column, never stored', () => {
    const f = parseFile(
      new Uint8Array(
        workbook({
          grupos: [grupo({ day: 'Feriado', start: '25:00' })],
          planes: [plan({ amount: 12.345, mode: 'Mes calendario' })],
          alumnos: [alumno('1234', { birth: 'ayer', rel1: 'Tío', uniform: 'Talvez' })],
        }),
      ),
    );
    expect(f.log.list.map((i) => `${i.sheet}:${i.column}:${i.code}`)).toEqual(
      expect.arrayContaining([
        'Grupos:Día:INVALID_OPTION',
        'Grupos:Hora inicio:INVALID_TIME',
        'Planes:Monto S/:INVALID_MONEY',
        'Planes:Día de vencimiento solo mes calendario:PLAN_DUE_DAY',
        'Alumnos:N° de documento:INVALID_DOCUMENT',
        'Alumnos:Fecha de nacimiento:INVALID_DATE',
        'Alumnos:Parentesco apoderado principal:INVALID_OPTION',
        'Alumnos:Uniforme entregado:INVALID_OPTION',
      ]),
    );
    expect([f.groups[0]?.ok, f.plans[0]?.ok, f.students[0]?.ok]).toEqual([false, false, false]);
  });
});
