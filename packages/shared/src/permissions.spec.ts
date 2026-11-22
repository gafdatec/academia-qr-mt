import { describe, expect, it } from 'vitest';
import { USER_ROLES } from './auth.js';
import { can, PERMISSIONS, READ_ONLY_ROLES, RESOURCES } from './permissions.js';

describe('permission matrix', () => {
  it('covers every resource', () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual([...RESOURCES].sort());
  });

  it('only SYSTEM_ADMIN manages users and sites', () => {
    for (const role of USER_ROLES) {
      expect(can(role, 'users', 'write')).toBe(role === 'SYSTEM_ADMIN');
      expect(can(role, 'sites', 'write')).toBe(role === 'SYSTEM_ADMIN');
    }
  });

  it('read-only roles never get write or revoke', () => {
    for (const role of READ_ONLY_ROLES) {
      for (const resource of RESOURCES) {
        expect(can(role, resource, 'write')).toBe(false);
        expect(can(role, resource, 'revoke')).toBe(false);
        expect(can(role, resource, 'manage')).toBe(false);
      }
    }
  });

  it('GENERAL_ADMIN reads every staff resource except users, bulk loads and legal copies', () => {
    for (const resource of RESOURCES) {
      if (resource === 'users' || resource === 'imports' || resource === 'legal') continue;
      expect(can('GENERAL_ADMIN', resource, 'read')).toBe(true);
    }
    expect(can('GENERAL_ADMIN', 'users', 'read')).toBe(false);
  });

  it('B15 bulk load from Excel: SYSTEM_ADMIN only (decision 28)', () => {
    for (const role of ['GENERAL_ADMIN', 'SITE_ADMIN', 'GUARDIAN', 'STUDENT'] as const) {
      expect([can(role, 'imports', 'read'), can(role, 'imports', 'write')]).toEqual([false, false]);
    }
    expect([
      can('SYSTEM_ADMIN', 'imports', 'read'),
      can('SYSTEM_ADMIN', 'imports', 'write'),
    ]).toEqual([true, true]);
  });

  it('B17: plan status for all staff; license, profile and legal copies only SYSTEM_ADMIN writes', () => {
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(can(role, 'subscription', 'read')).toBe(true);
    }
    for (const role of ['GUARDIAN', 'STUDENT'] as const) {
      for (const r of ['subscription', 'academy', 'legal'] as const) {
        expect([can(role, r, 'read'), can(role, r, 'write')]).toEqual([false, false]);
      }
    }
    for (const r of ['subscription', 'academy', 'legal'] as const) {
      expect(can('SYSTEM_ADMIN', r, 'write')).toBe(true);
      expect(can('SITE_ADMIN', r, 'write')).toBe(false);
    }
    expect([can('GENERAL_ADMIN', 'academy', 'read'), can('SITE_ADMIN', 'academy', 'read')]).toEqual(
      [true, false],
    );
    expect(can('GENERAL_ADMIN', 'legal', 'read')).toBe(false);
  });

  it('guardians and students never reach staff-only resources', () => {
    for (const role of ['GUARDIAN', 'STUDENT'] as const) {
      for (const resource of ['users', 'search', 'devices', 'reports', 'audit', 'sites'] as const) {
        expect(can(role, resource, 'read')).toBe(false);
      }
    }
    expect(can('STUDENT', 'billing', 'read')).toBe(false);
    expect(can('GUARDIAN', 'billing', 'read')).toBe(true);
  });

  it('device revocation is SYSTEM_ADMIN only; SITE_ADMIN registers devices', () => {
    expect(can('SYSTEM_ADMIN', 'devices', 'revoke')).toBe(true);
    expect(can('SITE_ADMIN', 'devices', 'revoke')).toBe(false);
    expect(can('SITE_ADMIN', 'devices', 'write')).toBe(true);
  });

  it('B5 matrix: sites read = staff, sites write and users = SYSTEM_ADMIN only', () => {
    const expected: Record<string, [boolean, boolean, boolean, boolean]> = {
      // [sites.read, sites.write, users.read, users.write]
      SYSTEM_ADMIN: [true, true, true, true],
      GENERAL_ADMIN: [true, false, false, false],
      SITE_ADMIN: [true, false, false, false],
      GUARDIAN: [false, false, false, false],
      STUDENT: [false, false, false, false],
    };
    for (const role of USER_ROLES) {
      expect([
        can(role, 'sites', 'read'),
        can(role, 'sites', 'write'),
        can(role, 'users', 'read'),
        can(role, 'users', 'write'),
      ]).toEqual(expected[role]);
    }
  });

  it('B7: guardians.manage is staff managers only (families keep read/write for /me)', () => {
    for (const role of USER_ROLES) {
      expect(can(role, 'guardians', 'manage')).toBe(
        role === 'SYSTEM_ADMIN' || role === 'SITE_ADMIN',
      );
    }
    expect(can('GUARDIAN', 'guardians', 'write')).toBe(true);
  });
});
