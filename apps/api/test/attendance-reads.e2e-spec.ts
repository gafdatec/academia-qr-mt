import { addDaysIso } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  classDay,
  type Enrolled,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

describe('Attendance: listings, roll call, family history (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let came: Enrolled; // scanned on the class day
  let excused: Enrolled; // manual EXCUSED, same group
  let pending: Enrolled; // enrolled, not arrived
  let scanId: string;
  const day = classDay();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    const [s1, s2] = [await fx.site(1), await fx.site(2)];
    const users = {
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
    came = await enrolledStudent(api, fx, 'site');
    excused = await enrolledStudent(api, fx, 'site', undefined, came.group);
    pending = await enrolledStudent(api, fx, 'site', undefined, came.group);
    setLimaTime(app, day.date, '16:20');
    const r = await scan(api, 'site', await qrOf(api, 'site', came.student.id));
    scanId = r.body.attendance.id;
    const m = await api.call('site', 'post', '/attendance').send({
      studentId: excused.student.id,
      groupId: came.group.id,
      status: 'EXCUSED',
      notes: 'Viaje familiar',
      clientRef: uuidv7(),
    });
    expect(m.status).toBe(201);
    api.sessions.guardian = (
      await familyLogin(fx, app, login, 'guardian', came.guardianId, 'guardian')
    ).session;
    api.sessions.student = (
      await familyLogin(fx, app, login, 'student', came.student.id, 'student')
    ).session;
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('GET /attendance: today by default, filters, scope; families 403; bad ranges 400', async () => {
    const all = await api.call('site', 'get', `/attendance?groupId=${came.group.id}`);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    const late = await api.call('site', 'get', `/attendance?groupId=${came.group.id}&status=LATE`);
    expect(late.body.items.map((a: { id: string }) => a.id)).toEqual([scanId]);
    const qr = await api.call(
      'site',
      'get',
      `/attendance?date=${day.date}&method=MANUAL&groupId=${came.group.id}`,
    );
    expect(qr.body.items[0]?.student.id).toBe(excused.student.id);
    expect(
      (await api.call('general', 'get', `/attendance?groupId=${came.group.id}`)).body.total,
    ).toBe(2);
    expect(
      (await api.call('other', 'get', `/attendance?groupId=${came.group.id}`)).body.total,
    ).toBe(0);
    const prev = addDaysIso(day.date, -1);
    expect(
      (await api.call('site', 'get', `/attendance?date=${prev}&groupId=${came.group.id}`)).body
        .total,
    ).toBe(0);
    expect((await api.call('guardian', 'get', '/attendance')).status).toBe(403);
    const wide = await api.call(
      'site',
      'get',
      `/attendance?from=${addDaysIso(day.date, -100)}&to=${day.date}`,
    );
    expect(wide.status).toBe(400);
  });

  it('GET /attendance/:id: staff in scope only', async () => {
    const res = await api.call('site', 'get', `/attendance/${scanId}`);
    expect([res.status, res.body.status, res.body.method]).toEqual([200, 'LATE', 'QR']);
    expect((await api.call('other', 'get', `/attendance/${scanId}`)).status).toBe(404);
    expect((await api.call('guardian', 'get', `/attendance/${scanId}`)).status).toBe(403);
  });

  it('GET /attendance/session: roll call with pending students and summary', async () => {
    const res = await api.call('site', 'get', `/attendance/session?groupId=${came.group.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: day.date, weekday: 'MONDAY' });
    expect(res.body.schedules).toHaveLength(1);
    expect(res.body.summary).toEqual({ PRESENT: 0, LATE: 1, EXCUSED: 1, ABSENT: 0, PENDING: 1 });
    const byId = new Map(
      res.body.students.map((s: { student: { id: string } }) => [s.student.id, s]),
    );
    expect(byId.get(pending.student.id)).toMatchObject({
      enrollmentStatus: 'ACTIVE',
      attendance: null,
    });
    expect(byId.get(came.student.id)).toMatchObject({ attendance: { id: scanId, status: 'LATE' } });
    const other = await api.call('other', 'get', `/attendance/session?groupId=${came.group.id}`);
    expect(other.status).toBe(404);
    const tuesday = addDaysIso(day.date, 1);
    // Clock still on the class day: a future date is just an empty roll call with no slots.
    const t = await api.call(
      'site',
      'get',
      `/attendance/session?groupId=${came.group.id}&date=${tuesday}`,
    );
    expect([t.body.weekday, t.body.schedules, t.body.summary.PENDING]).toEqual(['TUESDAY', [], 3]);
  });

  it('GET /students/:id/attendance: guardian and student see it without notes or recorder', async () => {
    for (const who of ['guardian', 'student']) {
      const res = await api.call(who, 'get', `/students/${came.student.id}/attendance`);
      expect(res.status, who).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0]).toMatchObject({ id: scanId, notes: null, recordedBy: null });
      const foreign = await api.call(who, 'get', `/students/${excused.student.id}/attendance`);
      expect(foreign.status, who).toBe(404);
    }
    const staff = await api.call('site', 'get', `/students/${excused.student.id}/attendance`);
    expect(staff.body.items[0]).toMatchObject({ notes: 'Viaje familiar', status: 'EXCUSED' });
    expect(staff.body.items[0].recordedBy).not.toBeNull();
    expect((await api.call('other', 'get', `/students/${came.student.id}/attendance`)).status).toBe(
      404,
    );
    const old = await api.call(
      'guardian',
      'get',
      `/students/${came.student.id}/attendance?from=${addDaysIso(day.date, -30)}&to=${addDaysIso(day.date, -1)}`,
    );
    expect(old.body.total).toBe(0);
  });
});
