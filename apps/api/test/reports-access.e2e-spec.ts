import { addDaysIso, limaToday, SITE_HEADER } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Enrolled, enrolledStudent } from './support/attendance.js';
import { cleanupCatalog, createGroup } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN } from './support/fixtures.js';
import { binary } from './support/insights.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

/** B12 · reports: validation, scope, roles, audit without personal data, row cap, rate limit. */
describe('Reports: access, audit and limits (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let a1: Enrolled;
  let otherGroup: string;
  let siteUserId: string;
  let systemId: string;
  let bigSite: string;
  const today = limaToday();

  const get = (path: string, who: string, site?: string) =>
    api.call(who, 'get', path, site).buffer(true).parse(binary);
  const problem = (res: request.Response) => JSON.parse((res.body as Buffer).toString('utf8'));

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2, bigSite] = [await fx.site(1), await fx.site(2), await fx.site(3)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const site2 = await fx.user('site2', 'SITE_ADMIN', { sites: [s2] });
    const general = await fx.user('general', 'GENERAL_ADMIN');
    const system = await fx.user('system', 'SYSTEM_ADMIN');
    siteUserId = site.id;
    systemId = system.id;
    for (const [who, u] of Object.entries({ site, site2, general, system })) {
      api.sessions[who] = await login(app, u.username);
    }
    api.sessions.limit = await login(
      app,
      (await fx.user('limit', 'SITE_ADMIN', { sites: [s1] })).username,
    );
    a1 = await enrolledStudent(api, fx, 'site');
    otherGroup = (await createGroup(api, 'site2', undefined)).id;
  });
  afterAll(async () => {
    await fx.db.payment.deleteMany({ where: { siteId: bigSite } });
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('validates format, ranges and dates (400)', async () => {
    const bad = [
      '/reports/overdue?format=pdf',
      `/reports/attendance?from=${addDaysIso(today, -92)}&to=${today}`,
      `/reports/attendance?from=${today}&to=${addDaysIso(today, -1)}`,
      '/reports/attendance?from=2026-02-30&to=2026-03-01',
      `/reports/payments?from=${addDaysIso(today, -366)}&to=${today}`,
      '/reports/payments?from=2026-01-01&to=2026-01-31&method=GOLD',
      '/reports/students?status=deleted',
      '/reports/students?groupId=not-a-uuid',
    ];
    for (const path of bad) {
      const res = await get(path, 'system');
      expect(res.status, path).toBe(400);
      expect(problem(res).code, path).toBe('VALIDATION_FAILED');
    }
    expect(
      (await get(`/reports/attendance?from=${addDaysIso(today, -91)}&to=${today}`, 'system'))
        .status,
    ).toBe(200);
  });

  it('a group of another site is 404; another site header is 403', async () => {
    const res = await get(`/reports/students?groupId=${otherGroup}`, 'site');
    expect(res.status).toBe(404);
    expect(problem(res).code).toBe('NOT_FOUND');
    expect(
      (await get(`/reports/attendance?from=${today}&to=${today}&groupId=${otherGroup}`, 'site'))
        .status,
    ).toBe(404);
    expect((await get('/reports/overdue', 'site', s2)).status).toBe(403);
    expect((await get(`/reports/students?groupId=${otherGroup}`, 'site2')).status).toBe(200);
  });

  it('scope: a site admin never exports another site; GENERAL_ADMIN can export (read)', async () => {
    const mine = (await get('/reports/students?format=csv', 'site2')).body as Buffer;
    expect(mine.toString('utf8')).not.toContain(a1.student.documentNumber);
    const general = await get('/reports/students?format=csv&status=all', 'general', s1);
    expect(general.status).toBe(200);
    expect((general.body as Buffer).toString('utf8')).toContain(a1.student.documentNumber);
  });

  it('families get 403 and anonymous 401', async () => {
    const g = await familyLogin(fx, app, login, 'guardian', a1.guardianId, `gr-${fx.tag}`);
    api.sessions.guardian = g.session;
    for (const path of ['/reports/students', '/reports/overdue']) {
      expect((await get(path, 'guardian')).status).toBe(403);
      expect((await get(path, 'nobody')).status).toBe(401);
    }
  });

  it('every export is audited (EXPORT report) without personal data', async () => {
    const res = await get(`/reports/students?format=csv&groupId=${a1.group.id}`, 'site');
    expect(res.status).toBe(200);
    const log = await fx.db.auditLog.findFirst({
      where: { actorId: siteUserId, action: 'EXPORT', entity: 'report' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log?.siteId).toBe(s1);
    expect(log?.after).toEqual({
      report: 'students',
      format: 'csv',
      filters: { status: 'active', groupId: a1.group.id },
      rows: 1,
    });
    const text = JSON.stringify(log);
    expect(text).not.toContain(a1.student.documentNumber);
    expect(text).not.toContain(fx.tag);
    const failed = await fx.db.auditLog.count({
      where: {
        actorId: siteUserId,
        action: 'EXPORT',
        after: { path: ['filters', 'groupId'], equals: otherGroup },
      },
    });
    expect(failed).toBe(0);
  });

  it('more than 20 000 rows -> 422 REPORT_TOO_LARGE (nothing exported, nothing audited)', async () => {
    const student = await fx.student(bigSite);
    const sys = await fx.user('big', 'SYSTEM_ADMIN');
    await fx.db.$executeRaw`
      INSERT INTO payments (id, student_id, site_id, receipt_number, amount, method, paid_at,
                            registered_by_id, updated_at)
      SELECT gen_random_uuid(), ${student}::uuid, ${bigSite}::uuid, ${`B12-${fx.tag}-`} || n, 1,
             'CASH', now() - interval '1 hour', ${sys.id}::uuid, now()
      FROM generate_series(1, 20001) AS n`;
    const mine = { action: 'EXPORT' as const, actorId: systemId };
    const before = await fx.db.auditLog.count({ where: mine });
    const res = await get(
      `/reports/payments?from=${addDaysIso(today, -1)}&to=${today}`,
      'system',
      bigSite,
    );
    expect(res.status).toBe(422);
    expect(problem(res)).toMatchObject({ code: 'REPORT_TOO_LARGE', maxRows: 20000 });
    expect(await fx.db.auditLog.count({ where: mine })).toBe(before);
  }, 30_000); // seeds 20 001 rows: slow when the whole e2e suite runs in parallel (b35-fix1)

  it('rate limit: 30 exports per 15 minutes per user (429 with Retry-After)', async () => {
    const http = request(app.getHttpServer());
    let last = 0;
    let retry: string | undefined;
    for (let i = 0; i < 31; i++) {
      const res = await http
        .get('/api/v1/reports/overdue?format=csv')
        .set('Origin', ORIGIN)
        .set('Cookie', api.sessions.limit?.cookie ?? '')
        .set(SITE_HEADER, s1);
      last = res.status;
      retry = res.headers['retry-after'];
    }
    expect(last).toBe(429);
    expect(Number(retry)).toBeGreaterThan(0);
  });
});
