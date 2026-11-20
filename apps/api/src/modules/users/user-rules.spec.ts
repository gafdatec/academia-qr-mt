import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import {
  assertEditableKeys,
  assertKeepsASystemAdmin,
  assertNotSelf,
  assertStaff,
  removesActiveSystemAdmin,
  resolveSiteIds,
  sameIds,
} from './user-rules.js';

const ME = 'me';
const S1 = 'site-1';
const S2 = 'site-2';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return error instanceof AppException ? error.code : 'NOT_AN_APP_EXCEPTION';
  }
  return undefined;
}

describe('assertEditableKeys', () => {
  it('guardian/student accounts: only status', () => {
    for (const role of ['GUARDIAN', 'STUDENT'] as const) {
      const target = { id: 'u', role };
      expect(codeOf(() => assertEditableKeys(target, ME, ['status']))).toBeUndefined();
      expect(codeOf(() => assertEditableKeys(target, ME, ['firstName']))).toBe(
        'USER_ROLE_NOT_MANAGED',
      );
    }
  });

  it('self: profile fields only, never role/status/sites', () => {
    const self = { id: ME, role: 'SYSTEM_ADMIN' as const };
    expect(codeOf(() => assertEditableKeys(self, ME, ['firstName', 'email']))).toBeUndefined();
    for (const key of ['role', 'status', 'siteIds']) {
      expect(codeOf(() => assertEditableKeys(self, ME, [key]))).toBe('CANNOT_MODIFY_SELF');
    }
  });

  it('other staff: everything', () => {
    const target = { id: 'u', role: 'SITE_ADMIN' as const };
    expect(codeOf(() => assertEditableKeys(target, ME, ['role', 'status', 'siteIds']))).toBe(
      undefined,
    );
  });
});

describe('assertNotSelf / assertStaff', () => {
  it('blocks self and non-staff targets', () => {
    expect(codeOf(() => assertNotSelf(ME, ME))).toBe('CANNOT_MODIFY_SELF');
    expect(codeOf(() => assertNotSelf('u', ME))).toBeUndefined();
    expect(codeOf(() => assertStaff('GUARDIAN'))).toBe('USER_ROLE_NOT_MANAGED');
    expect(codeOf(() => assertStaff('GENERAL_ADMIN'))).toBeUndefined();
  });
});

describe('resolveSiteIds', () => {
  it('SITE_ADMIN keeps current sites or takes the requested set (sorted)', () => {
    expect(resolveSiteIds('SITE_ADMIN', [S1], undefined)).toEqual([S1]);
    expect(resolveSiteIds('SITE_ADMIN', [S1], [S2, S1])).toEqual([S1, S2]);
  });

  it('SITE_ADMIN without sites is invalid (also when promoted without siteIds)', () => {
    expect(codeOf(() => resolveSiteIds('SITE_ADMIN', [S1], []))).toBe('INVALID_SITE_ASSIGNMENT');
    expect(codeOf(() => resolveSiteIds('SITE_ADMIN', [], undefined))).toBe(
      'INVALID_SITE_ASSIGNMENT',
    );
  });

  it('other staff roles end with no sites and cannot receive any', () => {
    expect(resolveSiteIds('GENERAL_ADMIN', [S1], undefined)).toEqual([]);
    expect(resolveSiteIds('SYSTEM_ADMIN', [S1], [])).toEqual([]);
    expect(codeOf(() => resolveSiteIds('GENERAL_ADMIN', [], [S1]))).toBe('INVALID_SITE_ASSIGNMENT');
  });

  it('sameIds ignores order', () => {
    expect(sameIds([S1, S2], [S2, S1])).toBe(true);
    expect(sameIds([S1], [S1, S2])).toBe(false);
  });
});

describe('last SYSTEM_ADMIN protection', () => {
  const admin = { role: 'SYSTEM_ADMIN' as const, status: 'ACTIVE', deletedAt: null };

  it('detects demotion, deactivation and deletion of an active SYSTEM_ADMIN', () => {
    expect(
      removesActiveSystemAdmin(admin, { ...admin, role: 'GENERAL_ADMIN', deleted: false }),
    ).toBe(true);
    expect(removesActiveSystemAdmin(admin, { ...admin, status: 'INACTIVE', deleted: false })).toBe(
      true,
    );
    expect(removesActiveSystemAdmin(admin, { ...admin, deleted: true })).toBe(true);
    expect(removesActiveSystemAdmin(admin, { ...admin, deleted: false })).toBe(false);
  });

  it('ignores admins that were already inactive and other roles', () => {
    const inactive = { ...admin, status: 'INACTIVE' };
    expect(removesActiveSystemAdmin(inactive, { ...inactive, deleted: true })).toBe(false);
    const general = { ...admin, role: 'GENERAL_ADMIN' as const };
    expect(removesActiveSystemAdmin(general, { ...general, deleted: true })).toBe(false);
  });

  it('refuses when the count (taken under the advisory lock) is 1 or less', () => {
    expect(codeOf(() => assertKeepsASystemAdmin(1))).toBe('LAST_SYSTEM_ADMIN');
    expect(codeOf(() => assertKeepsASystemAdmin(0))).toBe('LAST_SYSTEM_ADMIN');
    expect(codeOf(() => assertKeepsASystemAdmin(2))).toBeUndefined();
  });
});
