import type { UserRole } from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import { OnboardingService, tourState } from './onboarding.service.js';
import { OnboardingChecklist, siteFilter } from './onboarding-checklist.js';

const ctx = (role: UserRole, siteIds: string[] = []): AccessContext => ({
  userId: 'u1',
  role,
  sessionId: 's',
  allSites: role === 'SYSTEM_ADMIN' || role === 'GENERAL_ADMIN',
  siteIds,
  activeSiteId: null,
  guardianId: role === 'GUARDIAN' ? 'g1' : null,
  studentId: role === 'STUDENT' ? 'st1' : null,
  mustChangePassword: false,
});

const hit = { id: 'x' };

function setup(rows: unknown[] = [], found: Partial<Record<string, boolean>> = {}) {
  const model = (name: string) => ({
    findFirst: vi.fn().mockResolvedValue(found[name] ? hit : null),
  });
  const userOnboarding = {
    findMany: vi.fn().mockResolvedValue(rows),
    upsert: vi.fn().mockImplementation(({ create }) =>
      Promise.resolve({
        tourKey: create.tourKey,
        version: create.version,
        status: create.status,
        step: create.step,
      }),
    ),
    updateMany: vi.fn().mockResolvedValue({ count: rows.length }),
  };
  const client = {
    userOnboarding,
    site: model('sites'),
    user: model('users'),
    feePlan: model('fee-plans'),
    group: model('groups'),
    student: model('students'),
    attendance: model('attendance'),
    payment: model('payments'),
    $transaction: vi.fn().mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const prisma = { client } as unknown as PrismaService;
  const service = new OnboardingService(prisma, new OnboardingChecklist(prisma));
  return { service, client };
}

describe('B23 · OnboardingService', () => {
  it('a new user: welcome and every guide PENDING, checklist in the order of use', async () => {
    const { service } = setup();
    const state = await service.state(ctx('SYSTEM_ADMIN'));
    expect(state.welcome).toBe('PENDING');
    expect(state.checklist.dismissed).toBe(false);
    expect(state.tours.every((t) => t.status === 'PENDING' && t.step === 0)).toBe(true);
    expect(state.tours.map((t) => t.key)).toContain('admin.users');
    expect(state.checklist.items.map((i) => i.id)).toEqual([
      'overview',
      'sites',
      'users',
      'fee-plans',
      'groups',
      'students',
      'attendance',
      'payments',
    ]);
    expect(state.checklist.items.every((i) => !i.done)).toBe(true);
  });

  it('data items come from the records in scope; tour items from completed guides', async () => {
    const { service } = setup(
      [{ tourKey: 'admin.overview', version: 1, status: 'COMPLETED', step: 5 }],
      { sites: true, students: true },
    );
    const state = await service.state(ctx('SYSTEM_ADMIN'));
    const done = Object.fromEntries(state.checklist.items.map((i) => [i.id, i.done]));
    expect(done).toMatchObject({ overview: true, sites: true, students: true, groups: false });
  });

  it('SITE_ADMIN: only his sites (never the site selector); no sites → nothing done', async () => {
    const { service, client } = setup([], { students: true });
    await service.state(ctx('SITE_ADMIN', ['s1', 's2']));
    expect(client.student.findFirst).toHaveBeenCalledWith({
      where: { siteId: { in: ['s1', 's2'] }, deletedAt: null },
      select: { id: true },
    });
    expect(client.user.findFirst).not.toHaveBeenCalled(); // not in his list
    expect(siteFilter(ctx('SITE_ADMIN'))).toEqual({ siteId: { in: [] } });
  });

  it('families: guides of the portal, no data queries at all', async () => {
    const { service, client } = setup();
    const state = await service.state(ctx('STUDENT'));
    expect(state.tours.map((t) => t.key)).toEqual(['portal.home', 'portal.qr']);
    expect(state.checklist.items.map((i) => i.id)).toEqual(['portal-home', 'portal-qr']);
    for (const model of [client.site, client.student, client.payment]) {
      expect(model.findFirst).not.toHaveBeenCalled();
    }
  });

  it('a row of an older catalog version counts as PENDING again', () => {
    expect(
      tourState('admin.students', {
        tourKey: 'admin.students',
        version: 0,
        status: 'COMPLETED',
        step: 4,
      }),
    ).toEqual({
      key: 'admin.students',
      version: 1,
      status: 'PENDING',
      step: 0,
    });
  });

  it('save: only the caller, the current version, and guides of his role', async () => {
    const { service, client } = setup();
    const saved = await service.save(ctx('GUARDIAN'), 'portal.qr', {
      status: 'COMPLETED',
      step: 2,
    });
    expect(saved).toEqual({ key: 'portal.qr', version: 1, status: 'COMPLETED', step: 2 });
    expect(client.userOnboarding.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_tourKey: { userId: 'u1', tourKey: 'portal.qr' } },
      }),
    );
    await expect(
      service.save(ctx('STUDENT'), 'portal.profile', { status: 'COMPLETED', step: 0 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      service.save(ctx('GUARDIAN'), 'admin.students', { status: 'DISMISSED', step: 0 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('reset sets every row of the caller back to PENDING (nothing is deleted)', async () => {
    const { service, client } = setup();
    await service.reset(ctx('SITE_ADMIN', ['s1']));
    expect(client.userOnboarding.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { status: 'PENDING', step: 0 },
    });
  });

  it('dismissAll keeps completed guides and dismisses the rest of the role', async () => {
    const { service, client } = setup([
      { tourKey: 'portal.home', version: 1, status: 'COMPLETED', step: 3 },
    ]);
    await service.dismissAll(ctx('GUARDIAN'));
    const keys = client.userOnboarding.upsert.mock.calls.map(
      (call: unknown[]) => (call[0] as { create: { tourKey: string } }).create.tourKey,
    );
    expect(keys.sort()).toEqual(['checklist', 'portal.profile', 'portal.qr', 'welcome']);
  });
});
