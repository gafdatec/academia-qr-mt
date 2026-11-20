import { SITE_HEADER } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classDay, enrolledStudent, qrOf, scan, setLimaTime } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

/** B11 · in-app notifications: own rows only, site narrowing, read / read-all. */
describe('Notifications: in-app API (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let siteUserId: string;
  let generalId: string;
  const day = classDay();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const multi = await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] });
    const general = await fx.user('general', 'GENERAL_ADMIN');
    siteUserId = multi.id;
    generalId = general.id;
    api.sessions.site = await login(app, site.username);
    api.sessions.multi = await login(app, multi.username);
    api.sessions.general = await login(app, general.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const note = (userId: string, siteId: string | null, title: string) =>
    fx.db.notification.create({
      data: { userId, siteId, type: 'SYSTEM', title, body: `${title} body` },
      select: { id: true },
    });

  it('a guardian sees the attendance notice, counts it, reads it; others get 404', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const g = await familyLogin(fx, app, login, 'guardian', e.guardianId, `gn-${fx.tag}`);
    api.sessions.guardian = g.session;
    setLimaTime(app, day.date, '16:05');
    const res = await scan(api, 'site', await qrOf(api, 'site', e.student.id), {});
    expect(res.body.result).toBe('RECORDED');

    const list = await api.call('guardian', 'get', '/notifications');
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 1, unread: 1, page: 1, pageSize: 20 });
    const item = list.body.items[0];
    expect(item).toMatchObject({
      type: 'ATTENDANCE_RECORDED',
      title: 'Asistencia registrada',
      siteId: s1,
      readAt: null,
      data: { studentId: e.student.id, attendanceId: res.body.attendance.id },
    });
    expect((await api.call('guardian', 'get', '/notifications/unread-count')).body).toEqual({
      unread: 1,
    });

    // Someone else's notification: 404 (no hint that it exists), still unread.
    const other = await api.call('site', 'post', `/notifications/${item.id}/read`);
    expect([other.status, other.body.code]).toEqual([404, 'NOT_FOUND']);
    const mine = await api.call('guardian', 'post', `/notifications/${item.id}/read`);
    expect(mine.status).toBe(204);
    const again = await api.call('guardian', 'post', `/notifications/${item.id}/read`);
    expect(again.status).toBe(204);
    const unread = await api.call('guardian', 'get', '/notifications?unread=true');
    expect(unread.body).toMatchObject({ total: 0, unread: 0, items: [] });

    // Families never pick a site.
    const forged = await api.call('guardian', 'get', '/notifications', s1);
    expect([forged.status, forged.body.code]).toEqual([403, 'SITE_FORBIDDEN']);
  });

  it('staff: x-site-id narrows to that site plus notices without a site; read-all is scoped', async () => {
    const a = await note(siteUserId, s1, 'Uno');
    const b = await note(siteUserId, s2, 'Dos');
    const c = await note(siteUserId, null, 'Global');
    const all = await api.call('multi', 'get', '/notifications?pageSize=50');
    const ids = (r: request.Response) => r.body.items.map((i: { id: string }) => i.id).sort();
    expect(ids(all)).toEqual([a.id, b.id, c.id].sort());
    const one = await api.call('multi', 'get', '/notifications?pageSize=50', s1);
    expect(ids(one)).toEqual([a.id, c.id].sort());
    expect(one.body.unread).toBe(2);

    const readAll = await api.call('multi', 'post', '/notifications/read-all', s1);
    expect(readAll.status).toBe(204);
    const left = await fx.db.notification.findMany({
      where: { userId: siteUserId, readAt: null },
      select: { id: true },
    });
    expect(left.map((n) => n.id)).toEqual([b.id]);
  });

  it('GENERAL_ADMIN (read-only role) may still mark its own notices', async () => {
    const n = await note(generalId, null, 'Para general');
    expect((await api.call('general', 'post', `/notifications/${n.id}/read`)).status).toBe(204);
    await note(generalId, s1, 'Otra');
    expect((await api.call('general', 'post', '/notifications/read-all')).status).toBe(204);
    expect(await fx.db.notification.count({ where: { userId: generalId, readAt: null } })).toBe(0);
  });

  it('validation and authentication', async () => {
    const big = await api.call('site', 'get', '/notifications?pageSize=51');
    expect([big.status, big.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const badId = await api.call('site', 'post', '/notifications/not-a-uuid/read');
    expect(badId.status).toBe(400);
    const anon = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Origin', ORIGIN);
    expect(anon.status).toBe(401);
    const anonRead = await request(app.getHttpServer())
      .post('/api/v1/notifications/read-all')
      .set('Origin', ORIGIN)
      .set(SITE_HEADER, s1);
    expect(anonRead.status).toBe(401);
  });

  it('support view of the outbox: SYSTEM_ADMIN only', async () => {
    for (const who of ['site', 'general', 'guardian']) {
      const res = await api.call(who, 'get', '/email-outbox');
      expect([who, res.status]).toEqual([who, 403]);
    }
  });
});
