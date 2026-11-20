import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupCatalog, createGroup, createPlan, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin, studentPayload } from './support/people.js';

describe('Enrollments: concurrency, scope and student schedule (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string; // "site" manages s1; "multi" manages s1 + s2
  let s2: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
      multi: await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const newStudent = (birthDate = '2015-06-15', site?: string) =>
    api.createStudent(site ? 'multi' : 'site', studentPayload(fx.tag, { birthDate }), site);

  it('T01: enrolling and deleting the same student concurrently stay consistent', async () => {
    for (let i = 0; i < 3; i++) {
      const g = await createGroup(api, 'site', undefined);
      const st = await newStudent();
      const [en, del] = await Promise.all([
        api.call('site', 'post', '/enrollments').send({ studentId: st.id, groupId: g.id }),
        api.call('site', 'delete', `/students/${st.id}`),
      ]);
      const row = await fx.db.student.findUniqueOrThrow({
        where: { id: st.id },
        select: { deletedAt: true },
      });
      const open = await fx.db.enrollment.count({
        where: { studentId: st.id, status: { in: ['ACTIVE', 'PAUSED'] } },
      });
      if (en.status === 201) {
        expect([del.status, del.body.code]).toEqual([409, 'STUDENT_HAS_ACTIVE_ENROLLMENTS']);
        expect([row.deletedAt, open]).toEqual([null, 1]);
      } else {
        expect([en.status, del.status]).toEqual([404, 204]);
        expect(open).toBe(0);
      }
    }
  });

  it('scope: enrollments of other sites are 404 for a SITE_ADMIN', async () => {
    const g = await createGroup(api, 'other', undefined);
    const st = await api.createStudent('other', studentPayload(fx.tag));
    const e = await enroll(api, 'other', undefined, { studentId: st.id, groupId: g.id });
    expect((await api.call('site', 'get', `/enrollments/${e.id}`)).status).toBe(404);
    expect(
      (await api.call('site', 'patch', `/enrollments/${e.id}`).send({ status: 'PAUSED' })).status,
    ).toBe(404);
    expect((await api.call('site', 'post', `/enrollments/${e.id}/end`).send({})).status).toBe(404);
    const list = await api.call('site', 'get', `/enrollments?studentId=${st.id}`);
    expect(list.body.total).toBe(0);
  });

  it('GET /students/:id/schedule: staff, own guardian (with fees), the student (no fees)', async () => {
    const g = await createGroup(api, 'site', undefined, {
      schedules: [
        { weekday: 'TUESDAY', startTime: '17:00', endTime: '18:30' },
        { weekday: 'SATURDAY', startTime: '09:00', endTime: '10:30' },
      ],
    });
    const plan = await createPlan(api, 'site', undefined, { amount: '90.00' });
    const st = await newStudent();
    await enroll(api, 'site', undefined, { studentId: st.id, groupId: g.id, feePlanId: plan.id });
    const staff = await api.call('site', 'get', `/students/${st.id}/schedule`);
    expect(staff.status).toBe(200);
    expect(staff.body.items[0].schedules.map((s: { weekday: string }) => s.weekday)).toEqual([
      'TUESDAY',
      'SATURDAY',
    ]);
    const guardianId = st.guardians[0]?.guardianId ?? '';
    api.sessions.parent = (
      await familyLogin(fx, app, login, 'guardian', guardianId, 'g-sched')
    ).session;
    api.sessions.kid = (await familyLogin(fx, app, login, 'student', st.id, 's-sched')).session;
    const parent = await api.call('parent', 'get', `/students/${st.id}/schedule`);
    expect([parent.status, parent.body.items[0].feePlan.amount]).toEqual([200, '90.00']);
    const kid = await api.call('kid', 'get', `/students/${st.id}/schedule`);
    expect([kid.status, kid.body.items[0].feePlan, kid.body.items[0].discountAmount]).toEqual([
      200,
      null,
      null,
    ]);
    expect(kid.body.items[0].group.name).toBe(g.name);
    const stranger = await newStudent();
    expect((await api.call('parent', 'get', `/students/${stranger.id}/schedule`)).status).toBe(404);
    expect((await api.call('kid', 'get', `/students/${stranger.id}/schedule`)).status).toBe(404);
    expect((await api.call('other', 'get', `/students/${st.id}/schedule`)).status).toBe(404);
    // families never reach the staff endpoints
    expect((await api.call('parent', 'get', '/enrollments')).status).toBe(403);
    expect((await api.call('parent', 'get', '/fee-plans')).status).toBe(403);
  });
});
