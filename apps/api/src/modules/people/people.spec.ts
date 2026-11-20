import { describe, expect, it } from 'vitest';
import type { AccessContext } from '../../common/auth/access-context.js';
import { targetSiteOf } from '../students/students.rules.js';
import { auditDiff, fromDbDate, toDbDate } from './people.mapper.js';
import {
  childVisibleWhere,
  guardianVisibleWhere,
  ownGuardianId,
  studentVisibleWhere,
  withDeleted,
} from './people-scope.js';

const S1 = '0193a6f2-0000-7000-8000-000000000001';
const S2 = '0193a6f2-0000-7000-8000-000000000002';
const ctx = (over: Partial<AccessContext>): AccessContext => ({
  userId: 'u',
  role: 'SITE_ADMIN',
  sessionId: 's',
  allSites: false,
  siteIds: [S1, S2],
  activeSiteId: null,
  guardianId: null,
  studentId: null,
  mustChangePassword: false,
  ...over,
});
const NONE = { id: { in: [] } };

describe('people scope', () => {
  it('students: staff by site, guardian by children, student by itself, nobody otherwise', () => {
    expect(studentVisibleWhere(ctx({}))).toEqual({ siteId: { in: [S1, S2] } });
    expect(studentVisibleWhere(ctx({ activeSiteId: S2 }))).toEqual({ siteId: S2 });
    expect(studentVisibleWhere(ctx({ role: 'GUARDIAN', siteIds: [], guardianId: 'g' }))).toEqual({
      guardians: { some: { guardianId: 'g' } },
    });
    expect(studentVisibleWhere(ctx({ role: 'STUDENT', siteIds: [], studentId: 'x' }))).toEqual({
      id: 'x',
    });
    expect(studentVisibleWhere(ctx({ role: 'GUARDIAN', siteIds: [] }))).toEqual(NONE);
    expect(studentVisibleWhere(ctx({ role: 'STUDENT', siteIds: [] }))).toEqual(NONE);
  });

  it('guardians: through live children in scope; all-sites without a site see everything', () => {
    expect(guardianVisibleWhere(ctx({}))).toEqual({
      students: { some: { student: { deletedAt: null, siteId: { in: [S1, S2] } } } },
    });
    expect(
      guardianVisibleWhere(ctx({ role: 'GENERAL_ADMIN', allSites: true, siteIds: [] })),
    ).toEqual({});
    expect(
      guardianVisibleWhere(
        ctx({ role: 'SYSTEM_ADMIN', allSites: true, siteIds: [], activeSiteId: S1 }),
      ),
    ).toEqual({ students: { some: { student: { deletedAt: null, siteId: S1 } } } });
    expect(guardianVisibleWhere(ctx({ role: 'GUARDIAN', siteIds: [], guardianId: 'g' }))).toEqual({
      id: 'g',
    });
    expect(() => guardianVisibleWhere(ctx({ role: 'STUDENT', siteIds: [] }))).toThrow();
  });

  it('children listed: staff only in scope, families all live ones', () => {
    expect(childVisibleWhere(ctx({ activeSiteId: S1 }))).toEqual({ deletedAt: null, siteId: S1 });
    expect(childVisibleWhere(ctx({ role: 'GUARDIAN', siteIds: [], guardianId: 'g' }))).toEqual({
      deletedAt: null,
    });
  });

  it('includeDeleted only for SYSTEM_ADMIN; /me only for guardians', () => {
    expect(withDeleted(ctx({ role: 'SYSTEM_ADMIN', allSites: true }), true)).toBe(true);
    expect(withDeleted(ctx({}), true)).toBe(false);
    expect(ownGuardianId(ctx({ role: 'GUARDIAN', guardianId: 'g' }))).toBe('g');
    expect(() => ownGuardianId(ctx({}))).toThrow();
    expect(() => ownGuardianId(ctx({ role: 'GUARDIAN' }))).toThrow();
  });

  it('target site: body or active site, they must agree, one is required', () => {
    expect(targetSiteOf(ctx({ activeSiteId: S1 }), undefined)).toBe(S1);
    expect(targetSiteOf(ctx({}), S2)).toBe(S2);
    expect(() => targetSiteOf(ctx({ activeSiteId: S1 }), S2)).toThrow();
    expect(() => targetSiteOf(ctx({}), undefined)).toThrow();
  });
});

describe('people mapper', () => {
  it('audit diff keeps changed keys only and masks documents', () => {
    const diff = auditDiff(
      { documentNumber: '12345678', firstName: 'Ana', status: 'ACTIVE' },
      { documentNumber: '87654321', firstName: 'Ana', status: 'SUSPENDED' },
    );
    expect(diff).toEqual({
      before: { documentNumber: '*****678', status: 'ACTIVE' },
      after: { documentNumber: '*****321', status: 'SUSPENDED' },
    });
  });

  it('business dates round-trip as UTC midnight', () => {
    expect(toDbDate('2015-06-15').toISOString()).toBe('2015-06-15T00:00:00.000Z');
    expect(fromDbDate(toDbDate('2015-06-15'))).toBe('2015-06-15');
  });
});
