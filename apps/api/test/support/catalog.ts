import type { GroupCreateInput } from '@alq/shared';
import { expect } from 'vitest';
import type { Fixtures } from './fixtures.js';
import type { Api } from './people.js';

export interface GroupBody {
  id: string;
  site: { id: string };
  name: string;
  status: string;
  capacity: number | null;
  openEnrollments: number;
  schedules: { id: string; weekday: string; startTime: string; endTime: string }[];
  deletedAt: string | null;
}

export interface EnrollmentBody {
  id: string;
  status: string;
  startDate: string;
  endDate: string | null;
  discountAmount: string;
  discountReason: string | null;
  outOfCategory: boolean;
  feePlan: { id: string; amount: string } | null;
  group: { id: string };
  student: { id: string };
}

let counter = 0;

/** Group payload with a unique name (names are unique per site, deleted ones included). */
export function groupPayload(overrides: Partial<GroupCreateInput> = {}): GroupCreateInput {
  counter += 1;
  return {
    name: `Grupo ${counter} ${Math.random().toString(36).slice(2, 7)}`,
    category: 'Sub-10',
    minBirthYear: 2014,
    maxBirthYear: 2017,
    coachName: 'Prof. E2E',
    capacity: 20,
    schedules: [{ weekday: 'MONDAY', startTime: '16:00', endTime: '17:30', location: 'Cancha 1' }],
    ...overrides,
  };
}

export async function createGroup(
  api: Api,
  who: string,
  site: string | undefined,
  overrides: Partial<GroupCreateInput> = {},
): Promise<GroupBody> {
  const res = await api.call(who, 'post', '/groups', site).send(groupPayload(overrides));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as GroupBody;
}

export async function createPlan(
  api: Api,
  who: string,
  site: string | undefined,
  body: Record<string, unknown> = {},
): Promise<{ id: string; amount: string }> {
  const res = await api
    .call(who, 'post', '/fee-plans', site)
    .send({ name: `Plan ${Math.random().toString(36).slice(2, 9)}`, amount: '120.00', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; amount: string };
}

export async function enroll(
  api: Api,
  who: string,
  site: string | undefined,
  body: Record<string, unknown>,
): Promise<EnrollmentBody> {
  const res = await api.call(who, 'post', '/enrollments', site).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as EnrollmentBody;
}

/** Ends the open enrollments and soft-deletes the groups of this file's sites. */
export async function cleanupCatalog(fx: Fixtures): Promise<void> {
  const groups = await fx.db.group.findMany({
    where: { site: { name: { contains: fx.tag } } },
    select: { id: true },
  });
  const ids = groups.map((g) => g.id);
  await fx.db.$executeRaw`
    UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, CURRENT_DATE)
    WHERE group_id = ANY(${ids}::uuid[]) AND status IN ('ACTIVE', 'PAUSED')`;
  await fx.db.group.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: new Date(), status: 'INACTIVE' },
  });
}
