import { UserCreateSchema, UserUpdateSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { SITE_A_ID, SITE_B_ID, user } from '@/test/fixtures';
import {
  editableStatus,
  isLocked,
  newUserFormValues,
  toUserCreatePayload,
  toUserUpdatePayload,
  type UserFormInput,
  userFormSchema,
  userFormValues,
} from './user-form';

const filled = (over: Partial<UserFormInput> = {}): UserFormInput => ({
  ...newUserFormValues(),
  email: ' Luis@ALQ.test ',
  firstName: ' Luis  Alberto ',
  lastName: 'Quispe',
  siteIds: [SITE_A_ID],
  ...over,
});

const staff = (over = {}) => {
  const u = user(over);
  if (u.role === 'GUARDIAN' || u.role === 'STUDENT') throw new Error('staff only');
  return { ...u, role: u.role };
};

describe('user form → API', () => {
  it.each([
    { role: 'SITE_ADMIN' as const, siteIds: [SITE_A_ID, SITE_B_ID], phone: '964 123 456' },
    { role: 'GENERAL_ADMIN' as const, siteIds: [SITE_A_ID], phone: '' },
    { role: 'SYSTEM_ADMIN' as const, siteIds: [], phone: '+51964123456' },
  ])('$role: the create payload passes UserCreateSchema', (over) => {
    const payload = toUserCreatePayload(userFormSchema.parse(filled(over)));
    expect(UserCreateSchema.safeParse(payload).success).toBe(true);
    expect(payload).not.toHaveProperty('status');
    expect(payload.email).toBe('luis@alq.test');
    if (over.role !== 'SITE_ADMIN') expect(payload.siteIds).toEqual([]);
  });

  it('a SITE_ADMIN without sites is rejected in Spanish, on siteIds', () => {
    const result = userFormSchema.safeParse(filled({ siteIds: [] }));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['siteIds']);
    expect(result.error?.issues[0]?.message).toMatch(/al menos un local/);
  });

  it.each([
    ['email', { email: 'x' }],
    ['firstName', { firstName: 'A' }],
    ['phone', { phone: '12' }],
  ])('rejects a bad %s', (field, over) => {
    const result = userFormSchema.safeParse(filled(over as Partial<UserFormInput>));
    expect(result.error?.issues.some((i) => i.path[0] === field)).toBe(true);
  });
});

describe('toUserUpdatePayload', () => {
  const current = staff();

  it('is empty when nothing changed', () => {
    const data = userFormSchema.parse(userFormValues(current));
    expect(toUserUpdatePayload(current, data, { self: false })).toEqual({});
  });

  it('sends changed sites of a SITE_ADMIN', () => {
    const data = userFormSchema.parse({ ...userFormValues(current), siteIds: [SITE_B_ID] });
    const patch = toUserUpdatePayload(current, data, { self: false });
    expect(patch).toEqual({ siteIds: [SITE_B_ID] });
    expect(UserUpdateSchema.safeParse(patch).success).toBe(true);
  });

  it('ignores the order of the sites', () => {
    const two = staff({
      sites: [
        { id: SITE_A_ID, code: 'LIM-01', name: 'A' },
        { id: SITE_B_ID, code: 'LIM-02', name: 'B' },
      ],
    });
    const data = userFormSchema.parse({ ...userFormValues(two), siteIds: [SITE_B_ID, SITE_A_ID] });
    expect(toUserUpdatePayload(two, data, { self: false })).toEqual({});
  });

  it('drops the sites when the role changes away from SITE_ADMIN', () => {
    const data = userFormSchema.parse({ ...userFormValues(current), role: 'GENERAL_ADMIN' });
    const patch = toUserUpdatePayload(current, data, { self: false });
    expect(patch).toEqual({ role: 'GENERAL_ADMIN' });
    expect(UserUpdateSchema.safeParse(patch).success).toBe(true);
  });

  it('sends the sites together with a change to SITE_ADMIN', () => {
    const general = staff({ role: 'GENERAL_ADMIN', sites: [] });
    const data = userFormSchema.parse({
      ...userFormValues(general),
      role: 'SITE_ADMIN',
      siteIds: [SITE_A_ID],
    });
    expect(toUserUpdatePayload(general, data, { self: false })).toEqual({
      role: 'SITE_ADMIN',
      siteIds: [SITE_A_ID],
    });
  });

  it('on the own account sends only name, email and phone', () => {
    const data = userFormSchema.parse({
      ...userFormValues(current),
      firstName: 'Lucho',
      role: 'SYSTEM_ADMIN',
      status: 'INACTIVE',
      siteIds: [SITE_B_ID],
    });
    expect(toUserUpdatePayload(current, data, { self: true })).toEqual({ firstName: 'Lucho' });
  });

  it('never sends ACTIVE for a locked user unless the admin picks a status', () => {
    const locked = staff({ status: 'LOCKED' });
    expect(editableStatus(locked)).toBe('ACTIVE');
    const data = userFormSchema.parse(userFormValues(locked));
    expect(toUserUpdatePayload(locked, data, { self: false })).toEqual({});
  });
});

describe('isLocked', () => {
  const now = new Date('2026-11-09T12:00:00Z');
  it('follows the status and an unexpired lock', () => {
    expect(isLocked(user({ status: 'LOCKED' }), now)).toBe(true);
    expect(isLocked(user({ lockedUntil: '2026-11-09T12:10:00Z' }), now)).toBe(true);
    expect(isLocked(user({ lockedUntil: '2026-11-09T11:00:00Z' }), now)).toBe(false);
    expect(isLocked(user(), now)).toBe(false);
  });
});
