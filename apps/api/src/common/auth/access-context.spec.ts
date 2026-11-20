import { describe, expect, it } from 'vitest';
import { AppException } from '../errors/app.exception.js';
import {
  type AccessContext,
  assertSiteAccess,
  canAccessSite,
  requireActiveSite,
  scopeWhere,
} from './access-context.js';

const S1 = '0190f1d2-8a6b-7c3d-9e4f-000000000001';
const S2 = '0190f1d2-8a6b-7c3d-9e4f-000000000002';

const ctx = (patch: Partial<AccessContext>): AccessContext => ({
  userId: 'u',
  role: 'SITE_ADMIN',
  sessionId: 's',
  allSites: false,
  siteIds: [S1],
  activeSiteId: null,
  guardianId: null,
  studentId: null,
  mustChangePassword: false,
  ...patch,
});

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof AppException ? error.code : 'other';
  }
  return undefined;
};

describe('scopeWhere', () => {
  it('SITE_ADMIN without a selection sees only assigned sites', () => {
    expect(scopeWhere(ctx({}))).toEqual({ siteId: { in: [S1] } });
  });
  it('the active site always wins', () => {
    expect(scopeWhere(ctx({ activeSiteId: S1 }))).toEqual({ siteId: S1 });
    expect(scopeWhere(ctx({ role: 'GENERAL_ADMIN', allSites: true, activeSiteId: S2 }))).toEqual({
      siteId: S2,
    });
  });
  it('all-sites roles without a selection get no site filter', () => {
    expect(scopeWhere(ctx({ role: 'SYSTEM_ADMIN', allSites: true, siteIds: [] }))).toEqual({});
  });
  it('a SITE_ADMIN with no sites matches nothing', () => {
    expect(scopeWhere(ctx({ siteIds: [] }))).toEqual({ siteId: { in: [] } });
  });
  it('guardians/students must use ownership filters', () => {
    expect(codeOf(() => scopeWhere(ctx({ role: 'GUARDIAN', siteIds: [] })))).toBe('FORBIDDEN');
    expect(codeOf(() => scopeWhere(ctx({ role: 'STUDENT', siteIds: [] })))).toBe('FORBIDDEN');
  });
});

describe('site access helpers', () => {
  it('checks body site ids against the scope', () => {
    expect(canAccessSite(ctx({}), S1)).toBe(true);
    expect(canAccessSite(ctx({}), S2)).toBe(false);
    expect(canAccessSite(ctx({ role: 'GUARDIAN', siteIds: [S1] }), S1)).toBe(false);
    expect(codeOf(() => assertSiteAccess(ctx({}), S2))).toBe('SITE_FORBIDDEN');
  });
  it('requireActiveSite → SITE_REQUIRED', () => {
    expect(codeOf(() => requireActiveSite(ctx({})))).toBe('SITE_REQUIRED');
    expect(requireActiveSite(ctx({ activeSiteId: S1 }))).toBe(S1);
  });
});
