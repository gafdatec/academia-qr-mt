import { addDaysIso } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classDay,
  type Enrolled,
  enrolledStudent,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog, createGroup } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople } from './support/people.js';

describe('Attendance: manual records and corrections (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let e: Enrolled;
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
    e = await enrolledStudent(api, fx, 'site');
  });
  beforeEach(() => setLimaTime(app, day.date, '18:00'));
  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const manual = (who: string, body: Record<string, unknown>) =>
    api.call(who, 'post', '/attendance').send({
      studentId: e.student.id,
      groupId: e.group.id,
      status: 'PRESENT',
      notes: 'Olvidó el celular',
      clientRef: uuidv7(),
      ...body,
    });

  it('EXCUSED for a past day: 201 MANUAL, noon of that day, audited, no email', async () => {
    const date = addDaysIso(day.date, -2); // Saturday: no slot that day
    const res = await manual('site', {
      sessionDate: date,
      status: 'EXCUSED',
      notes: 'Cita médica',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({
      method: 'MANUAL',
      status: 'EXCUSED',
      sessionDate: date,
      schedule: null,
      notes: 'Cita médica',
      checkedInAt: `${date}T17:00:00.000Z`,
    });
    expect(res.body.recordedBy).not.toBeNull();
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'attendance', entityId: res.body.id, action: 'CREATE' },
      select: { after: true },
    });
    expect(audit?.after).toMatchObject({ status: 'EXCUSED', method: 'MANUAL', sessionDate: date });
    expect(JSON.stringify(audit?.after)).not.toContain('Alumno');
    expect(await fx.db.emailOutbox.count({ where: { relatedId: res.body.id } })).toBe(0);
  });

  it('PRESENT today: slot linked, guardians notified; duplicate 409; same clientRef replays', async () => {
    const clientRef = uuidv7();
    const res = await manual('site', { clientRef });
    expect(res.status).toBe(201);
    expect(res.body.schedule).toMatchObject({ startTime: '16:00' });
    expect(await fx.db.emailOutbox.count({ where: { relatedId: res.body.id } })).toBe(1);
    const dup = await manual('site', {});
    expect([dup.status, dup.body.code, dup.body.attendanceId]).toEqual([
      409,
      'ATTENDANCE_ALREADY_RECORDED',
      res.body.id,
    ]);
    const replay = await manual('site', { clientRef });
    expect([replay.status, replay.body.id]).toEqual([201, res.body.id]);
    const clash = await manual('site', { clientRef, sessionDate: addDaysIso(day.date, -7) });
    expect([clash.status, clash.body.code]).toEqual([409, 'CLIENT_REF_CONFLICT']);
  });

  it('dates: never ahead, at most 60 days back, not before the enrollment', async () => {
    const ahead = await manual('site', { sessionDate: addDaysIso(day.date, 1) });
    expect([ahead.status, ahead.body.errors?.[0]?.path]).toEqual([400, 'sessionDate']);
    const old = await manual('site', { sessionDate: addDaysIso(day.date, -61) });
    expect([old.status, old.body.errors?.[0]?.path]).toEqual([400, 'sessionDate']);
    const before = await manual('site', { sessionDate: addDaysIso(day.date, -45) });
    expect([before.status, before.body.code]).toEqual([409, 'NOT_ENROLLED']);
  });

  it('not enrolled / paused / other site’s group or student are refused', async () => {
    const other = await createGroup(api, 'site', undefined);
    const r1 = await manual('site', { groupId: other.id });
    expect([r1.status, r1.body.code]).toEqual([409, 'NOT_ENROLLED']);
    const foreignGroup = await createGroup(api, 'other', undefined);
    expect((await manual('site', { groupId: foreignGroup.id })).status).toBe(404);
    expect((await manual('other', {})).status).toBe(404);
    const ro = await manual('general', {});
    expect([ro.status, ro.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    expect((await manual('site', { notes: '' })).status).toBe(400);

    const p = await enrolledStudent(api, fx, 'site');
    await api.call('site', 'patch', `/enrollments/${p.enrollmentId}`).send({ status: 'PAUSED' });
    const r2 = await api.call('site', 'post', '/attendance').send({
      studentId: p.student.id,
      groupId: p.group.id,
      status: 'PRESENT',
      notes: 'Prueba',
      clientRef: uuidv7(),
    });
    expect([r2.status, r2.body.code]).toEqual([409, 'NOT_ENROLLED']);
  });

  it('PATCH corrects status/notes with a reason, audited as ATTENDANCE_OVERRIDE', async () => {
    const created = await manual('site', {
      sessionDate: addDaysIso(day.date, -7),
      status: 'LATE',
      notes: 'Llegó 16:40',
    });
    expect(created.status).toBe(201);
    const path = `/attendance/${created.body.id}`;
    expect((await api.call('site', 'patch', path).send({ status: 'PRESENT' })).status).toBe(400);
    expect((await api.call('other', 'patch', path).send({ notes: 'Intento' })).status).toBe(404);
    const ro = await api.call('general', 'patch', path).send({ notes: 'Intento' });
    expect(ro.status).toBe(403);
    expect(
      (await api.call('site', 'patch', path).send({ notes: 'ok', sessionDate: day.date })).status,
    ).toBe(400);
    const res = await api
      .call('site', 'patch', path)
      .send({ status: 'PRESENT', notes: 'El profesor confirmó la hora' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'PRESENT', notes: 'El profesor confirmó la hora' });
    const audit = await fx.db.auditLog.findFirst({
      where: { entityId: created.body.id, action: 'ATTENDANCE_OVERRIDE' },
      select: { before: true, after: true },
    });
    expect(audit).toMatchObject({
      before: { status: 'LATE', notes: 'Llegó 16:40' },
      after: { status: 'PRESENT', notes: 'El profesor confirmó la hora' },
    });
  });
});
