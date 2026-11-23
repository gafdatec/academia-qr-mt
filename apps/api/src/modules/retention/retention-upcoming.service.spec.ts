import { describe, expect, it, vi } from 'vitest';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { Clock } from '../../infra/clock/clock.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RetentionUpcomingService } from './retention-upcoming.service.js';

const NOW = new Date('2026-11-23T17:00:00.000Z'); // 12:00 in Lima
const SITE = '0196f0c2-0000-7000-8000-00000000a001';

const ctx = (activeSiteId: string | null): AccessContext => ({
  userId: 'u',
  role: 'SYSTEM_ADMIN',
  sessionId: 's',
  allSites: true,
  siteIds: [],
  activeSiteId,
  guardianId: null,
  studentId: null,
  mustChangePassword: false,
});

const row = (id: string, leftAt: string, noticedAt: string | null, deleted = false) => ({
  id,
  first_name: 'Mateo',
  last_name: 'Quispe',
  document_number: '12345678',
  deleted,
  left_at: new Date(leftAt),
  purge_notice_at: noticedAt ? new Date(noticedAt) : null,
  site_id: SITE,
  site_code: 'L1',
  site_name: 'Local 1',
});

function setup(rows: unknown[], guardians: unknown[] = []) {
  const queryRaw = vi
    .fn()
    .mockResolvedValueOnce([{ n: rows.length }])
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(guardians);
  const prisma = { client: { $queryRaw: queryRaw } } as unknown as PrismaService;
  const service = new RetentionUpcomingService(prisma, { now: () => NOW } as Clock);
  return { service, queryRaw };
}

/** Every bound value of a `$queryRaw` call, nested `Prisma.sql` fragments included. */
function boundValues(call: unknown[]): unknown[] {
  return call
    .slice(1)
    .flatMap((v) =>
      v && typeof v === 'object' && 'values' in v ? (v as { values: unknown[] }).values : [v],
    );
}

describe('F24 · RetentionUpcomingService', () => {
  it('maps the rows: Lima dates, masked document, day of the anonymization, guardians', async () => {
    const { service } = setup(
      [
        // Left 22-dec-2024 (Lima), announced 22-nov-2026 → 2 years first: 22-dec-2026.
        row('a', '2024-12-22T15:00:00.000Z', '2026-11-22T09:10:00.000Z'),
        // Left long ago, not announced yet → 30 days after today.
        row('b', '2023-01-10T15:00:00.000Z', null, true),
      ],
      [
        { student_id: 'a', id: 'g1', first_name: 'Rosa', last_name: 'Huamán', goes_too: true },
        { student_id: 'a', id: 'g2', first_name: 'Juan', last_name: 'Quispe', goes_too: false },
      ],
    );
    const out = await service.list(ctx(null), { page: 1, pageSize: 25 });
    expect(out).toMatchObject({ today: '2026-11-23', total: 2, page: 1, pageSize: 25 });
    expect(out.items[0]).toEqual({
      id: 'a',
      firstName: 'Mateo',
      lastName: 'Quispe',
      documentMasked: '*****678',
      site: { id: SITE, code: 'L1', name: 'Local 1' },
      state: 'WITHDRAWN',
      leftOn: '2024-12-22',
      noticedOn: '2026-11-22',
      anonymizeOn: '2026-12-22',
      guardians: [
        { id: 'g1', firstName: 'Rosa', lastName: 'Huamán', goesToo: true },
        { id: 'g2', firstName: 'Juan', lastName: 'Quispe', goesToo: false },
      ],
    });
    expect(out.items[1]).toMatchObject({
      state: 'DELETED',
      noticedOn: null,
      anonymizeOn: '2026-12-23',
      guardians: [],
    });
    expect(JSON.stringify(out)).not.toContain('12345678');
  });

  it('narrows to the site of the selector and pages', async () => {
    const { service, queryRaw } = setup([]);
    const out = await service.list(ctx(SITE), { page: 3, pageSize: 10 });
    expect(out.items).toEqual([]);
    // count + page; no guardians query for an empty page
    expect(queryRaw).toHaveBeenCalledTimes(2);
    for (const call of queryRaw.mock.calls) {
      expect(boundValues(call)).toContainEqual([SITE]);
    }
    expect(boundValues(queryRaw.mock.calls[1] ?? [])).toEqual(expect.arrayContaining([10, 20]));
  });

  it('every site without a selection (all-sites roles only)', async () => {
    const { service, queryRaw } = setup([]);
    await service.list(ctx(null), { page: 1, pageSize: 25 });
    expect(boundValues(queryRaw.mock.calls[0] ?? [])).not.toContainEqual([SITE]);
  });
});
