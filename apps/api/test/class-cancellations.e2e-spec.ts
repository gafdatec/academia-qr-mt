import { addDaysIso } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classDay,
  type Enrolled,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog, createGroup, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { device, lima, manualCmd, sync } from './support/offline.js';
import { Api, cleanupPeople, familyLogin, studentPayload } from './support/people.js';

describe('Class cancellations and makeup credits (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let a: Enrolled;
  let pausedId: string;
  let other: { id: string };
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
    a = await enrolledStudent(api, fx, 'site');
    await enrolledStudent(api, fx, 'site', undefined, a.group);
    const paused = await api.createStudent('site', studentPayload(fx.tag));
    const e = await enroll(api, 'site', undefined, {
      studentId: paused.id,
      groupId: a.group.id,
      startDate: addDaysIso(day.date, -30),
    });
    await api.call('site', 'patch', `/enrollments/${e.id}`).send({ status: 'PAUSED' });
    pausedId = paused.id;
    // Another Monday group of the same site at 18:00 (the makeup class).
    other = await createGroup(api, 'site', undefined, {
      schedules: [{ weekday: 'MONDAY', startTime: '18:00', endTime: '19:00', location: 'C2' }],
    });
  });
  beforeEach(() => setLimaTime(app, day.date, '09:00'));
  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const cancel = (who: string, body: Record<string, unknown>) =>
    api
      .call(who, 'post', '/class-cancellations')
      .send({ groupId: a.group.id, sessionDate: day.date, reason: 'Lluvia intensa', ...body });

  let cancellationId = '';

  it('cancels a session: one credit per ACTIVE enrollment, audited, families notified', async () => {
    const res = await cancel('site', {});
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    cancellationId = res.body.id;
    expect(res.body).toMatchObject({
      sessionDate: day.date,
      slot: null,
      creditsGranted: 2,
      creditsUsed: 0,
      revokedAt: null,
    });
    expect(await fx.db.makeupCredit.count({ where: { studentId: pausedId } })).toBe(0);
    const audit = await fx.db.auditLog.findFirst({
      where: { entityId: cancellationId, action: 'CLASS_CANCELLED' },
    });
    expect(audit?.after).toMatchObject({ credits: 2, sessionDate: day.date });
    const emails = await fx.db.emailOutbox.count({
      where: { relatedId: cancellationId, template: 'CLASS_CANCELLED' },
    });
    expect(emails).toBe(0); // B11: cancellation emails are off by default (in-app only)
    const credits = await api.call('site', 'get', `/students/${a.student.id}/makeup-credits`);
    expect(credits.body).toEqual([
      expect.objectContaining({ state: 'AVAILABLE', expiresOn: addDaysIso(day.date, 30) }),
    ]);
  });

  it('refuses duplicates, days without class and other sites', async () => {
    const dup = await cancel('site', {});
    expect([dup.status, dup.body.code]).toEqual([409, 'CLASS_ALREADY_CANCELLED']);
    const slot = await cancel('site', { groupScheduleId: a.group.schedules[0]?.id });
    expect(slot.body.code).toBe('CLASS_ALREADY_CANCELLED');
    const tuesday = await cancel('site', { sessionDate: addDaysIso(day.date, 1) });
    expect([tuesday.status, tuesday.body.code]).toEqual([409, 'NO_CLASS_ON_DATE']);
    expect((await cancel('other', {})).status).toBe(404);
    expect((await cancel('general', {})).body.code).toBe('READ_ONLY_ROLE');
    const far = await cancel('site', { sessionDate: addDaysIso(day.date, 70) });
    expect([far.status, far.body.errors?.[0]?.path]).toEqual([400, 'sessionDate']);
  });

  it('the scanner reports the credits; a manual makeup record consumes one', async () => {
    setLimaTime(app, day.date, '18:05');
    const qr = await qrOf(api, 'site', a.student.id);
    const res = await scan(api, 'site', qr);
    expect([res.status, res.body.code, res.body.makeupCredits]).toEqual([409, 'NO_CLASS_NOW', 1]);

    const [credit] = (await api.call('site', 'get', `/students/${a.student.id}/makeup-credits`))
      .body;
    const body = {
      studentId: a.student.id,
      groupId: other.id,
      status: 'PRESENT',
      notes: 'Recuperación por lluvia',
      makeupCreditId: credit.id,
    };
    const excused = await api
      .call('site', 'post', '/attendance')
      .send({ ...body, status: 'EXCUSED', clientRef: uuidv7() });
    expect([excused.status, excused.body.errors?.[0]?.path]).toEqual([400, 'status']);
    const made = await api
      .call('site', 'post', '/attendance')
      .send({ ...body, clientRef: uuidv7() });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body).toMatchObject({ method: 'MANUAL', group: { id: other.id } });
    const after = await api.call('site', 'get', `/students/${a.student.id}/makeup-credits`);
    expect(after.body[0]).toMatchObject({ state: 'USED', usedAttendanceId: made.body.id });
    const reuse = await api
      .call('site', 'post', '/attendance')
      .send({ ...body, groupId: a.group.id, clientRef: uuidv7() });
    expect([reuse.status, reuse.body.code]).toEqual([409, 'MAKEUP_CREDIT_UNAVAILABLE']);
    // Without a credit the other group still requires an enrollment.
    const plain = await api
      .call('site', 'post', '/attendance')
      .send({ ...body, makeupCreditId: undefined, clientRef: uuidv7() });
    expect(plain.body.code).toBe('NOT_ENROLLED');
  });

  it('revoking keeps used credits and revokes the others; families can read credits', async () => {
    const second = (await api.call('site', 'get', `/class-cancellations?groupId=${a.group.id}`))
      .body;
    expect(second.items[0]).toMatchObject({ id: cancellationId, creditsUsed: 1 });
    const res = await api
      .call('site', 'post', `/class-cancellations/${cancellationId}/revoke`)
      .send({ reason: 'Se pudo jugar' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.revokedAt).not.toBeNull();
    const states = await fx.db.makeupCredit.findMany({
      where: { cancellationId },
      select: { usedAt: true, revokedAt: true },
    });
    expect(states.filter((c) => c.usedAt && !c.revokedAt)).toHaveLength(1);
    expect(states.filter((c) => !c.usedAt && c.revokedAt)).toHaveLength(1);
    const twice = await api
      .call('site', 'post', `/class-cancellations/${cancellationId}/revoke`)
      .send({ reason: 'Otra vez' });
    expect([twice.status, twice.body.code]).toEqual([409, 'CANCELLATION_REVOKED']);
    const hidden = await api.call('site', 'get', `/class-cancellations?groupId=${a.group.id}`);
    expect(hidden.body.total).toBe(0);

    const g = await familyLogin(fx, app, login, 'guardian', a.guardianId, `g-${fx.tag}`);
    api.sessions.guardian = g.session;
    const mine = await api.call('guardian', 'get', `/students/${a.student.id}/makeup-credits`);
    expect([mine.status, mine.body[0]?.state]).toEqual([200, 'USED']);
    expect((await api.call('guardian', 'get', '/class-cancellations')).status).toBe(403);
    expect(
      (await api.call('other', 'get', `/students/${a.student.id}/makeup-credits`)).status,
    ).toBe(404);
  });

  it('offline: a makeup record whose credit was used meanwhile is a conflict', async () => {
    const res = await cancel('site', { groupScheduleId: a.group.schedules[0]?.id });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const credits = (await api.call('site', 'get', `/students/${a.student.id}/makeup-credits`))
      .body;
    const credit = credits.find((c: { state: string }) => c.state === 'AVAILABLE');
    const third = await createGroup(api, 'site', undefined);
    const dev = await device(api, 'site');
    setLimaTime(app, day.date, '19:30');
    const cmd = (groupId: string, time: string) => {
      const c = manualCmd({ studentId: a.student.id, groupId }, lima(day.date, time));
      return { ...c, payload: { ...c.payload, makeupCreditId: credit.id } };
    };
    const out = await sync(api, 'site', dev, lima(day.date, '19:30'), [
      cmd(a.group.id, '18:10'),
      cmd(third.id, '18:20'),
    ]);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.results.map((r: { outcome: string }) => r.outcome)).toEqual([
      'applied',
      'conflict',
    ]);
    expect(out.body.results[1].code).toBe('MAKEUP_CREDIT_UNAVAILABLE');
  });
});
