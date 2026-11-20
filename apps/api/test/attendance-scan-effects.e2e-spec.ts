import { addDaysIso } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { toDbDate } from '../src/modules/people/people.mapper.js';
import {
  classDay,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog, createGroup, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

describe('Attendance: scan side effects — debt, notices, devices, races (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let siteUserId: string;
  const day = classDay();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const quiet = await fx.user('quiet', 'SITE_ADMIN', { sites: [s2] });
    siteUserId = site.id;
    api.sessions.site = await login(app, site.username);
    api.sessions.quiet = await login(app, quiet.username);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const charge = (studentId: string, siteId: string, dueDate: string, amount: string) =>
    fx.db.charge.create({
      data: {
        studentId,
        siteId,
        description: 'Mensualidad e2e',
        amount,
        dueDate: toDbDate(dueDate),
        concept: 'MONTHLY_FEE',
      },
    });

  it('overdue debt is an alert: recorded anyway, snapshot + banner + guardian notices', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const { userId } = await familyLogin(fx, app, login, 'guardian', e.guardianId, 'g-debt');
    await charge(e.student.id, s1, addDaysIso(day.date, -5), '100.00');
    await charge(e.student.id, s1, addDaysIso(day.date, -40), '80.50');
    await charge(e.student.id, s1, day.date, '120.00'); // due today: not overdue yet
    setLimaTime(app, day.date, '16:05');
    const res = await scan(api, 'site', await qrOf(api, 'site', e.student.id));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.result).toBe('RECORDED');
    expect(res.body.debt).toEqual({ hasOverdue: true, overdueCharges: 2, overdueAmount: '180.50' });
    expect(res.body.attendance.hadOverdueDebt).toBe(true);
    const note = await fx.db.notification.findFirst({
      where: { userId, type: 'ATTENDANCE_RECORDED' },
      select: { title: true, body: true, siteId: true },
    });
    expect(note).toMatchObject({ title: 'Asistencia registrada', siteId: s1 });
    expect(note?.body).toContain('16:05');
    expect(note?.body).toContain('2 cuota(s) vencida(s) por S/ 180.50');
    const mail = await fx.db.emailOutbox.findFirst({
      where: { relatedId: res.body.attendance.id },
      select: { payload: true },
    });
    expect(mail?.payload).toMatchObject({ debt: { hasOverdue: true, overdueAmount: '180.50' } });
  });

  it('site with sendAttendanceEmails=false: in-app only; muted links get nothing', async () => {
    await fx.db.site.update({ where: { id: s2 }, data: { sendAttendanceEmails: false } });
    const e = await enrolledStudent(api, fx, 'quiet');
    await familyLogin(fx, app, login, 'guardian', e.guardianId, 'g-quiet');
    setLimaTime(app, day.date, '16:00');
    const res = await scan(api, 'quiet', await qrOf(api, 'quiet', e.student.id));
    expect(res.body.result).toBe('RECORDED');
    const id = res.body.attendance.id as string;
    expect(await fx.db.emailOutbox.count({ where: { relatedId: id } })).toBe(0);
    expect(
      await fx.db.notification.count({ where: { data: { path: ['attendanceId'], equals: id } } }),
    ).toBe(1);

    const muted = await enrolledStudent(api, fx, 'site');
    await fx.db.studentGuardian.updateMany({
      where: { studentId: muted.student.id },
      data: { receivesNotifications: false },
    });
    const r2 = await scan(api, 'site', await qrOf(api, 'site', muted.student.id));
    expect(r2.body.result).toBe('RECORDED');
    expect(await fx.db.emailOutbox.count({ where: { relatedId: r2.body.attendance.id } })).toBe(0);
  });

  it('deviceId: own live device accepted, revoked → 403, someone else’s → 400', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    setLimaTime(app, day.date, '16:05');
    const mine = await fx.db.device.create({
      data: { id: uuidv7(), userId: siteUserId, siteId: s1, label: 'Celular e2e' },
    });
    const revoked = await fx.db.device.create({
      data: { id: uuidv7(), userId: siteUserId, label: 'Perdido', revokedAt: new Date() },
    });
    const foreignUser = await fx.user('foreign', 'SITE_ADMIN', { sites: [s1] });
    const foreign = await fx.db.device.create({
      data: { id: uuidv7(), userId: foreignUser.id, label: 'Ajeno' },
    });
    const r1 = await scan(api, 'site', qr, { deviceId: revoked.id });
    expect([r1.status, r1.body.code]).toEqual([403, 'DEVICE_REVOKED']);
    const r2 = await scan(api, 'site', qr, { deviceId: foreign.id });
    expect([r2.status, r2.body.errors?.[0]?.path]).toEqual([400, 'deviceId']);
    const ok = await scan(api, 'site', qr, { deviceId: mine.id });
    expect(ok.body.result).toBe('RECORDED');
    const row = await fx.db.attendance.findUniqueOrThrow({
      where: { id: ok.body.attendance.id },
      select: { deviceId: true, recordedById: true, clientRef: true },
    });
    expect(row).toMatchObject({ deviceId: mine.id, recordedById: siteUserId });
  });

  it('two phones scan the same QR at once → exactly one record', async () => {
    for (let i = 0; i < 3; i++) {
      const e = await enrolledStudent(api, fx, 'site');
      const qr = await qrOf(api, 'site', e.student.id);
      setLimaTime(app, day.date, '16:10');
      const results = await Promise.all([scan(api, 'site', qr), scan(api, 'site', qr)]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect(results.map((r) => r.body.result).sort()).toEqual(['ALREADY_RECORDED', 'RECORDED']);
      expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(1);
      expect(
        await fx.db.emailOutbox.count({ where: { relatedId: results[0]?.body.attendance.id } }),
      ).toBe(1);
    }
  });

  it('back-to-back groups: one scan per group, earliest class first', async () => {
    const a = await enrolledStudent(api, fx, 'site', { startTime: '16:00', endTime: '17:00' });
    const b = await createGroup(api, 'site', undefined, {
      schedules: [{ weekday: 'MONDAY', startTime: '17:00', endTime: '18:00' }],
    });
    await enroll(api, 'site', undefined, { studentId: a.student.id, groupId: b.id });
    const qr = await qrOf(api, 'site', a.student.id);
    setLimaTime(app, day.date, '16:45');
    const first = await scan(api, 'site', qr);
    expect([first.body.result, first.body.attendance.group.id]).toEqual(['RECORDED', a.group.id]);
    const second = await scan(api, 'site', qr);
    expect([second.body.result, second.body.attendance.group.id]).toEqual(['RECORDED', b.id]);
    const third = await scan(api, 'site', qr);
    expect(third.body.result).toBe('ALREADY_RECORDED');
  });
});
