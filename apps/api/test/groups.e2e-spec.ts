import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanupCatalog,
  createGroup,
  enroll,
  type GroupBody,
  groupPayload,
} from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin, studentPayload } from './support/people.js';

describe('Groups and schedules (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string; // "site" manages s1
  let s2: string; // only all-sites roles
  let inactive: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2, inactive] = [await fx.site(1), await fx.site(2), await fx.site(3)];
    await fx.db.site.update({ where: { id: inactive }, data: { status: 'INACTIVE' } });
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const audits = (entity: string, entityId: string) =>
    fx.db.auditLog.findMany({ where: { entity, entityId }, orderBy: { createdAt: 'asc' } });

  it('SITE_ADMIN creates a group with schedules in their site; times round-trip as HH:MM', async () => {
    const g = await createGroup(api, 'site', undefined, {
      schedules: [
        { weekday: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' },
        { weekday: 'MONDAY', startTime: '16:00', endTime: '17:30', location: 'Cancha 1' },
      ],
    });
    expect(g.site.id).toBe(s1);
    expect(g.status).toBe('ACTIVE');
    expect(g.openEnrollments).toBe(0);
    expect(g.schedules.map((s) => [s.weekday, s.startTime, s.endTime])).toEqual([
      ['MONDAY', '16:00', '17:30'],
      ['WEDNESDAY', '17:00', '18:30'],
    ]);
    const [audit] = await audits('group', g.id);
    expect(audit?.action).toBe('CREATE');
    expect(audit?.siteId).toBe(s1);
  });

  it('scope: other sites are 403 on create and 404 on read; families and GENERAL writes are refused', async () => {
    const out = await api.call('site', 'post', '/groups', s2).send(groupPayload());
    expect(out.status).toBe(403);
    const body = await api.call('site', 'post', '/groups').send({ ...groupPayload(), siteId: s2 });
    // single-site admin: the active site is implicit, a different body siteId is rejected
    expect([body.status, body.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const other = await createGroup(api, 'system', s2);
    expect((await api.call('site', 'get', `/groups/${other.id}`)).status).toBe(404);
    expect(
      (await api.call('site', 'patch', `/groups/${other.id}`).send({ capacity: 5 })).status,
    ).toBe(404);
    const list = await api.call('site', 'get', '/groups?pageSize=100');
    expect(list.body.items.every((g: GroupBody) => g.site.id === s1)).toBe(true);
    // GENERAL_ADMIN reads everything, never writes
    expect((await api.call('general', 'get', `/groups/${other.id}`)).status).toBe(200);
    const w = await api.call('general', 'post', '/groups', s2).send(groupPayload());
    expect([w.status, w.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    // families get 403 (their view is /students/:id/schedule)
    const st = await api.createStudent('site', studentPayload(fx.tag));
    const acc = await familyLogin(fx, app, login, 'student', st.id, 'student-groups');
    api.sessions.kid = acc.session;
    expect((await api.call('kid', 'get', '/groups')).status).toBe(403);
    expect((await api.call('kid', 'get', `/groups/${other.id}`)).status).toBe(403);
  });

  it('needs an ACTIVE site and a unique name (case-insensitive, per site)', async () => {
    const res = await api.call('system', 'post', '/groups', inactive).send(groupPayload());
    expect([res.status, res.body.code]).toEqual([409, 'SITE_NOT_ACTIVE']);
    const g = await createGroup(api, 'site', undefined);
    const dup = await api
      .call('site', 'post', '/groups')
      .send(groupPayload({ name: g.name.toUpperCase() }));
    expect([dup.status, dup.body.code]).toEqual([409, 'GROUP_NAME_TAKEN']);
    await createGroup(api, 'system', s2, { name: g.name }); // another site is fine
    const other = await createGroup(api, 'site', undefined);
    const rename = await api.call('site', 'patch', `/groups/${other.id}`).send({ name: g.name });
    expect(rename.body.code).toBe('GROUP_NAME_TAKEN');
  });

  it('validates the payload (overlaps, inverted years, unknown keys, siteId change)', async () => {
    const overlap = await api.call('site', 'post', '/groups').send(
      groupPayload({
        schedules: [
          { weekday: 'MONDAY', startTime: '16:00', endTime: '17:30' },
          { weekday: 'MONDAY', startTime: '17:00', endTime: '18:00' },
        ],
      }),
    );
    expect([overlap.status, overlap.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const g = await createGroup(api, 'site', undefined, { minBirthYear: 2014, maxBirthYear: 2016 });
    const years = await api.call('site', 'patch', `/groups/${g.id}`).send({ minBirthYear: 2017 });
    expect([years.status, years.body.errors?.[0]?.path]).toEqual([400, 'minBirthYear']);
    const move = await api.call('site', 'patch', `/groups/${g.id}`).send({ siteId: s2 });
    expect(move.status).toBe(400);
  });

  it('schedules: add, overlap 409, update re-checks, delete; audited', async () => {
    const g = await createGroup(api, 'site', undefined);
    const add = await api
      .call('site', 'post', `/groups/${g.id}/schedules`)
      .send({ weekday: 'FRIDAY', startTime: '16:00', endTime: '17:00' });
    expect(add.status).toBe(201);
    expect(add.body.schedules).toHaveLength(2);
    const clash = await api
      .call('site', 'post', `/groups/${g.id}/schedules`)
      .send({ weekday: 'MONDAY', startTime: '17:00', endTime: '18:00' });
    expect([clash.status, clash.body.code]).toEqual([409, 'SCHEDULE_OVERLAP']);
    expect(clash.body.conflictingScheduleId).toBe(g.schedules[0]?.id);
    const touching = await api
      .call('site', 'post', `/groups/${g.id}/schedules`)
      .send({ weekday: 'MONDAY', startTime: '17:30', endTime: '18:30' });
    expect(touching.status).toBe(201);
    const friday = add.body.schedules.find((s: { weekday: string }) => s.weekday === 'FRIDAY');
    const moveToMonday = await api
      .call('site', 'patch', `/groups/${g.id}/schedules/${friday.id}`)
      .send({ weekday: 'MONDAY' });
    expect(moveToMonday.body.code).toBe('SCHEDULE_OVERLAP');
    const tooShort = await api
      .call('site', 'patch', `/groups/${g.id}/schedules/${friday.id}`)
      .send({ endTime: '16:05' });
    expect([tooShort.status, tooShort.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const ok = await api
      .call('site', 'patch', `/groups/${g.id}/schedules/${friday.id}`)
      .send({ startTime: '18:00', endTime: '19:30', location: null });
    expect(ok.status).toBe(200);
    const del = await api.call('site', 'delete', `/groups/${g.id}/schedules/${friday.id}`);
    expect(del.status).toBe(204);
    const again = await api.call('site', 'delete', `/groups/${g.id}/schedules/${friday.id}`);
    expect(again.status).toBe(404);
    const actions = (await audits('group_schedule', friday.id)).map((a) => a.action);
    expect(actions).toEqual(['CREATE', 'UPDATE', 'DELETE']);
  });

  it('schedules of another site group are 404; at most 14 slots', async () => {
    const other = await createGroup(api, 'system', s2);
    const res = await api
      .call('site', 'post', `/groups/${other.id}/schedules`)
      .send({ weekday: 'FRIDAY', startTime: '16:00', endTime: '17:00' });
    expect(res.status).toBe(404);
    const g = await createGroup(api, 'site', undefined, { schedules: [] });
    for (let i = 0; i < 14; i++) {
      const day = (['MONDAY', 'TUESDAY'] as const)[i % 2];
      const start = 8 + Math.floor(i / 2);
      const r = await api.call('site', 'post', `/groups/${g.id}/schedules`).send({
        weekday: day,
        startTime: `${String(start).padStart(2, '0')}:00`,
        endTime: `${String(start).padStart(2, '0')}:45`,
      });
      expect(r.status).toBe(201);
    }
    const full = await api
      .call('site', 'post', `/groups/${g.id}/schedules`)
      .send({ weekday: 'SUNDAY', startTime: '08:00', endTime: '09:00' });
    expect([full.status, full.body.code]).toEqual([409, 'SCHEDULE_LIMIT_REACHED']);
  });

  it('open enrollments block delete and capacity below them; delete/restore lifecycle', async () => {
    const g = await createGroup(api, 'site', undefined, { capacity: 5 });
    const st = await api.createStudent('site', studentPayload(fx.tag, { birthDate: '2015-06-15' }));
    const e = await enroll(api, 'site', undefined, { studentId: st.id, groupId: g.id });
    const cap = await api.call('site', 'patch', `/groups/${g.id}`).send({ capacity: 0 });
    expect(cap.status).toBe(400);
    const del = await api.call('site', 'delete', `/groups/${g.id}`);
    expect([del.status, del.body.code]).toEqual([409, 'GROUP_HAS_ACTIVE_ENROLLMENTS']);
    // Pausing keeps the place: still blocked.
    await api.call('site', 'patch', `/enrollments/${e.id}`).send({ status: 'PAUSED' }).expect(200);
    expect((await api.call('site', 'delete', `/groups/${g.id}`)).status).toBe(409);
    await api.call('site', 'post', `/enrollments/${e.id}/end`).send({}).expect(200);
    expect((await api.call('site', 'delete', `/groups/${g.id}`)).status).toBe(204);
    expect((await api.call('site', 'get', `/groups/${g.id}`)).status).toBe(404);
    const restoreBySite = await api.call('site', 'post', `/groups/${g.id}/restore`);
    expect(restoreBySite.status).toBe(403); // restore is SYSTEM_ADMIN only
    const restored = await api.call('system', 'post', `/groups/${g.id}/restore`, s1);
    expect(restored.status).toBe(200);
    expect([restored.body.status, restored.body.deletedAt]).toEqual(['INACTIVE', null]);
    const actions = (await audits('group', g.id)).map((a) => a.action);
    expect(actions).toEqual(['CREATE', 'DELETE', 'RESTORE']);
  });

  it('capacity cannot drop below the open enrollments (409 GROUP_FULL)', async () => {
    const g = await createGroup(api, 'site', undefined, { capacity: 5 });
    for (let i = 0; i < 2; i++) {
      const st = await api.createStudent('site', studentPayload(fx.tag));
      await enroll(api, 'site', undefined, { studentId: st.id, groupId: g.id });
    }
    const res = await api.call('site', 'patch', `/groups/${g.id}`).send({ capacity: 1 });
    expect([res.status, res.body.code, res.body.openEnrollments]).toEqual([409, 'GROUP_FULL', 2]);
    const ok = await api.call('site', 'patch', `/groups/${g.id}`).send({ capacity: 2 });
    expect([ok.status, ok.body.openEnrollments]).toEqual([200, 2]);
  });

  it('lists with filters (weekday, status, q) and hides deleted groups', async () => {
    const tag = Math.random().toString(36).slice(2, 8);
    const sat = await createGroup(api, 'site', undefined, {
      name: `Sabado ${tag}`,
      schedules: [{ weekday: 'SATURDAY', startTime: '09:00', endTime: '10:30' }],
    });
    const inactiveGroup = await createGroup(api, 'site', undefined, { name: `Inactivo ${tag}` });
    await api
      .call('site', 'patch', `/groups/${inactiveGroup.id}`)
      .send({ status: 'INACTIVE' })
      .expect(200);
    const bySat = await api.call('site', 'get', `/groups?weekday=SATURDAY&q=${tag}`);
    expect(bySat.body.items.map((g: GroupBody) => g.id)).toEqual([sat.id]);
    const byStatus = await api.call('site', 'get', `/groups?status=INACTIVE&q=${tag}`);
    expect(byStatus.body.items.map((g: GroupBody) => g.id)).toEqual([inactiveGroup.id]);
    await api.call('site', 'delete', `/groups/${sat.id}`).expect(204);
    const after = await api.call('site', 'get', `/groups?q=${tag}`);
    expect(after.body.total).toBe(1);
    const deleted = await api.call('system', 'get', `/groups?q=${tag}&includeDeleted=true`, s1);
    expect(deleted.body.total).toBe(2);
  });
});
