import { describe, expect, it } from 'vitest';
import {
  alumno,
  apoderado,
  grupo,
  snapshot,
  type WorkbookRows,
  workbook,
} from '../../../test/support/import-fixtures.js';
import { excelDate } from '../../../test/support/import-xlsx.js';
import { buildPlan } from './import-build.js';
import { parseFile } from './import-file.js';
import type { Snapshot } from './import-snapshot.js';
import { summarize } from './import-summary.js';

const TODAY = '2026-11-17';
const planOf = (rows: WorkbookRows, snap: Snapshot = snapshot()) =>
  buildPlan(parseFile(new Uint8Array(workbook(rows))), snap, TODAY);
const codes = (p: ReturnType<typeof buildPlan>) => p.file.log.list.map((i) => `${i.row}:${i.code}`);
const docs = (p: ReturnType<typeof buildPlan>) => p.students.map((s) => s.row.doc);
const person = (id: string, deleted = false) => [{ id, documentType: 'DNI' as const, deleted }];

describe('B15 · plan rules', () => {
  it('existing people: guardian reused, student skipped as already loaded, deleted ones refused', () => {
    const p = planOf(
      { alumnos: [alumno('70000001'), alumno('70000002'), alumno('70000003')] },
      snapshot({
        guardians: new Map([['45678912', person('g-1')]]),
        students: new Map([
          ['70000001', person('s-1')],
          ['70000002', person('s-2', true)],
        ]),
      }),
    );
    expect(codes(p)).toEqual(
      expect.arrayContaining(['2:GUARDIAN_EXISTS', '2:STUDENT_EXISTS', '3:STUDENT_DELETED']),
    );
    expect(docs(p)).toEqual(['70000003']);
    expect(p.students[0]?.links[0]?.guardian.existingId).toBe('g-1');
    expect(summarize(p).students).toEqual({ rows: 3, created: 1, existing: 1, skipped: 1 });
  });

  it('family unit: a guardian with errors or missing skips the child; unused guardians are reported', () => {
    const p = planOf({
      apoderados: [
        apoderado('45678912', { consent: 'No' }),
        apoderado('11112222'),
        apoderado('11112222'),
        apoderado('33334444'),
      ],
      alumnos: [
        alumno('70000010'),
        alumno('70000011', { g1: '11112222' }),
        alumno('70000012', { g1: '99999999' }),
        alumno('70000013', { g2: '45678912', rel2: 'Padre' }),
      ],
    });
    expect(codes(p)).toEqual(
      expect.arrayContaining([
        '2:CONSENT_PENDING',
        '3:DUPLICATE_IN_FILE',
        '4:DUPLICATE_IN_FILE',
        '5:GUARDIAN_WITHOUT_CHILDREN',
        '3:GUARDIAN_INVALID',
        '4:GUARDIAN_NOT_FOUND',
        '5:SAME_GUARDIAN_TWICE',
      ]),
    );
    expect(docs(p)).toEqual(['70000010']);
    expect(summarize(p).guardians).toMatchObject({ created: 1, consentPending: 1 });
  });

  it('billing and group rules: past next payment, discount, capacity, category, inactive site', () => {
    const p = planOf({
      grupos: [grupo({ capacity: 1 })],
      alumnos: [
        alumno('70000020', { next: excelDate('2026-11-10') }),
        alumno('70000021', { discount: 20 }),
        alumno('70000022', { discount: 200, reason: 'Beca' }),
        alumno('70000023', { birth: excelDate('2012-01-01'), debt: 35.5 }),
        alumno('70000024'),
        alumno('70000025'),
        alumno('70000026', { site: 'Miraflores' }),
        alumno('70000027', { plan: 'Plan raro' }),
        alumno('70000023'),
      ],
    });
    expect(codes(p)).toEqual(
      expect.arrayContaining([
        '2:NEXT_PAYMENT_PAST',
        '3:DISCOUNT_INCOMPLETE',
        '4:DISCOUNT_TOO_HIGH',
        '5:DUPLICATE_IN_FILE',
        '7:GROUP_FULL',
        '8:SITE_NOT_ACTIVE',
        '9:PLAN_NOT_FOUND',
        '10:DUPLICATE_IN_FILE',
      ]),
    );
    // capacity 1: row 6 takes the place, row 7 does not fit (duplicates never take one).
    expect(docs(p)).toEqual(['70000024']);
    const out = planOf({
      alumnos: [alumno('70000028', { birth: excelDate('2012-01-01'), debt: 35.5 })],
    });
    expect(codes(out)).toContain('2:OUT_OF_CATEGORY');
    expect(summarize(out).debts).toEqual({ count: 1, amount: '35.50' });
  });

  it('groups: overlapping slots or a deleted homonym make the group unusable; existing ones are reused', () => {
    const overlap = planOf({
      grupos: [grupo(), grupo({ start: '17:00', end: '18:00' })],
      alumnos: [alumno('70000030')],
    });
    expect(codes(overlap)).toEqual(
      expect.arrayContaining(['3:SCHEDULE_OVERLAP', '2:GROUP_INVALID']),
    );
    const group = {
      id: 'gr-1',
      siteId: 'site-1',
      active: true,
      deleted: false,
      capacity: null,
      minBirthYear: null,
      maxBirthYear: null,
      openEnrollments: 0,
    };
    const reused = planOf(
      { alumnos: [alumno('70000031')] },
      snapshot({ groups: new Map([['site-1|sub-10 a', group]]) }),
    );
    expect(codes(reused)).toContain('2:GROUP_EXISTS');
    expect(reused.students[0]?.group.existingId).toBe('gr-1');
    expect(summarize(reused).groups).toMatchObject({ created: 0, existing: 1 });
    const deleted = planOf(
      { alumnos: [alumno('70000032')] },
      snapshot({ groups: new Map([['site-1|sub-10 a', { ...group, deleted: true }]]) }),
    );
    expect(codes(deleted)).toEqual(
      expect.arrayContaining(['2:GROUP_NAME_TAKEN', '2:GROUP_INVALID']),
    );
  });
});
