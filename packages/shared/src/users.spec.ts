import { describe, expect, it } from 'vitest';
import { UserCreateSchema, UserListQuerySchema, UserUpdateSchema } from './users.js';

const SITE = '0190f1d2-8a6b-7c3d-9e4f-0123456789ab';
const base = { email: 'ana.lopez@example.com', firstName: 'Ana', lastName: 'López' };
const create = (extra: Record<string, unknown>) =>
  UserCreateSchema.safeParse({ ...base, ...extra });

describe('UserCreateSchema', () => {
  it('SITE_ADMIN needs at least one site', () => {
    expect(create({ role: 'SITE_ADMIN', siteIds: [] }).success).toBe(false);
    expect(create({ role: 'SITE_ADMIN' }).success).toBe(false);
    expect(create({ role: 'SITE_ADMIN', siteIds: [SITE] }).success).toBe(true);
  });

  it('SYSTEM_ADMIN / GENERAL_ADMIN take no sites', () => {
    expect(create({ role: 'GENERAL_ADMIN' }).data?.siteIds).toEqual([]);
    expect(create({ role: 'GENERAL_ADMIN', siteIds: [SITE] }).success).toBe(false);
    expect(create({ role: 'SYSTEM_ADMIN', siteIds: [SITE] }).success).toBe(false);
  });

  it('only staff roles can be created here', () => {
    expect(create({ role: 'GUARDIAN' }).success).toBe(false);
    expect(create({ role: 'STUDENT' }).success).toBe(false);
  });

  it('trims and lowercases the email', () => {
    expect(create({ role: 'GENERAL_ADMIN', email: '  Ana.Lopez@Example.COM ' }).data?.email).toBe(
      'ana.lopez@example.com',
    );
  });

  it('rejects repeated sites, unknown keys and invalid phones', () => {
    expect(create({ role: 'SITE_ADMIN', siteIds: [SITE, SITE] }).success).toBe(false);
    expect(create({ role: 'GENERAL_ADMIN', passwordHash: 'x' }).success).toBe(false);
    expect(create({ role: 'GENERAL_ADMIN', status: 'ACTIVE' }).success).toBe(false);
    expect(create({ role: 'GENERAL_ADMIN', phone: '12-34' }).success).toBe(false);
    expect(create({ role: 'GENERAL_ADMIN', phone: '+51987654321' }).success).toBe(true);
  });
});

describe('UserUpdateSchema', () => {
  it('accepts partial patches and rejects empty ones', () => {
    expect(UserUpdateSchema.safeParse({ firstName: 'Ana María' }).success).toBe(true);
    expect(UserUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('admins may set ACTIVE/INACTIVE, never LOCKED; roles stay staff-only', () => {
    expect(UserUpdateSchema.safeParse({ status: 'INACTIVE' }).success).toBe(true);
    expect(UserUpdateSchema.safeParse({ status: 'LOCKED' }).success).toBe(false);
    expect(UserUpdateSchema.safeParse({ role: 'GUARDIAN' }).success).toBe(false);
  });

  it('rejects secrets and identity fields', () => {
    expect(UserUpdateSchema.safeParse({ passwordHash: 'x' }).success).toBe(false);
    expect(UserUpdateSchema.safeParse({ username: 'x@y.pe' }).success).toBe(false);
    expect(UserUpdateSchema.safeParse({ mustChangePassword: false }).success).toBe(false);
  });
});

describe('UserListQuerySchema', () => {
  it('parses the boolean flag strictly', () => {
    expect(UserListQuerySchema.parse({ includeDeleted: 'true' }).includeDeleted).toBe(true);
    expect(UserListQuerySchema.parse({ includeDeleted: 'false' }).includeDeleted).toBe(false);
    expect(UserListQuerySchema.parse({}).includeDeleted).toBe(false);
    expect(UserListQuerySchema.safeParse({ includeDeleted: 'yes' }).success).toBe(false);
    expect(UserListQuerySchema.safeParse({ includeDeleted: ['true'] }).success).toBe(false);
  });

  it('filters by any role and validates siteId', () => {
    expect(UserListQuerySchema.safeParse({ role: 'GUARDIAN' }).success).toBe(true);
    expect(UserListQuerySchema.safeParse({ siteId: 'nope' }).success).toBe(false);
  });
});
