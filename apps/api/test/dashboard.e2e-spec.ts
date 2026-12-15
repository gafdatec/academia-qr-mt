import { addDaysIso, limaInstant, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { academyKey } from '../src/infra/redis/academy-key.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { enrolledStudent } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { addAttendance, addCharge, addPayment, lastMonday } from './support/insights.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

/** B12 · GET /dashboard: fixed numbers for one past Monday, scope, date range, cache, roles. */
describe('Dashboard (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let adminId: string;
  let guardianId: string;
  let debtor: string;
  const day = lastMonday();

  const dash = (who: string, date?: string, site?: string) =>
    api.call(who, 'get', `/dashboard${date ? `?date=${date}` : ''}`, site);

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const general = await fx.user('general', 'GENERAL_ADMIN');
    adminId = site.id;
    api.sessions.site = await login(app, site.username);
    api.sessions.general = await login(app, general.username);

    // Group A (Monday): 3 enrolled. Group B (Monday) is cancelled that day. One paused enrollment.
    const a1 = await enrolledStudent(api, fx, 'site');
    const a2 = await enrolledStudent(api, fx, 'site', undefined, a1.group);
    const a3 = await enrolledStudent(api, fx, 'site', undefined, a1.group);
    const b1 = await enrolledStudent(api, fx, 'site', { startTime: '18:00', endTime: '19:00' });
    const p1 = await enrolledStudent(api, fx, 'site', { startTime: '19:00', endTime: '20:00' });
    guardianId = a1.guardianId;
    debtor = a1.student.id;
    await fx.db.classCancellation.create({
      data: {
        siteId: s1,
        groupId: b1.group.id,
        sessionDate: new Date(`${day}T00:00:00Z`),
        reason: 'Lluvia e2e',
      },
    });
    await fx.db.enrollment.update({ where: { id: p1.enrollmentId }, data: { status: 'PAUSED' } });
    await fx.db.student.update({ where: { id: p1.student.id }, data: { status: 'SUSPENDED' } });

    const g = a1.group.id;
    await addAttendance(fx, {
      studentId: a1.student.id,
      siteId: s1,
      groupId: g,
      date: day,
      status: 'PRESENT',
    });
    await addAttendance(fx, {
      studentId: a2.student.id,
      siteId: s1,
      groupId: g,
      date: day,
      status: 'LATE',
    });
    await addAttendance(fx, {
      studentId: a3.student.id,
      siteId: s1,
      groupId: g,
      date: day,
      status: 'ABSENT',
    });
    await addAttendance(fx, {
      studentId: a1.student.id,
      siteId: s1,
      groupId: g,
      date: addDaysIso(day, -7),
      status: 'PRESENT',
    });
    await addCharge(fx, {
      studentId: a1.student.id,
      siteId: s1,
      amount: '100.00',
      dueDate: addDaysIso(day, -10),
    });
    await addCharge(fx, {
      studentId: a2.student.id,
      siteId: s1,
      amount: '30.50',
      dueDate: addDaysIso(day, -3),
    });
    await addCharge(fx, { studentId: a3.student.id, siteId: s1, amount: '70.00', dueDate: day });
    const pay = { siteId: s1, registeredById: adminId, studentId: a1.student.id };
    await addPayment(fx, { ...pay, amount: '50.00', paidAt: limaInstant(day, '12:00') });
    await addPayment(fx, {
      ...pay,
      amount: '20.00',
      paidAt: limaInstant(day, '13:00'),
      voided: true,
    });
    await addPayment(fx, {
      ...pay,
      amount: '99.00',
      paidAt: limaInstant(addDaysIso(day, 1), '00:30'),
    });
    void b1;
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('counts the day of the site: attendance, expected, active, overdue, income, week, top', async () => {
    const res = await dash('site', day);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const b = res.body;
    expect(b.date).toBe(day);
    // a1 present, a2 late; expected = a1..a3 (b1 cancelled, p1 paused)
    expect(b.attendanceToday).toEqual({ present: 1, late: 1, expected: 3 });
    expect(b.activeStudents).toBe(4);
    // overdue as of `day`: a1 (100.00) and a2 (30.50); a3 is due that same day
    expect(b.overdue).toEqual({ students: 2, amount: '130.50' });
    expect(b.monthIncome.payments).toBeGreaterThanOrEqual(1);
    expect(b.week).toHaveLength(7);
    expect(b.week[6]).toEqual({ date: day, count: 2 });
    expect(b.week[0]).toEqual({ date: addDaysIso(day, -6), count: 0 });
    expect(b.overdueTop[0]).toMatchObject({ studentId: debtor, charges: 1, amount: '100.00' });
    expect(b.overdueTop[0].siteName).toBe(`E2E ${fx.tag} 1`);
    expect(b.overdueTop).toHaveLength(2);
  });

  it('month income: VALID payments from the 1st through the date (voided and later ones out)', async () => {
    const res = await dash('site', day);
    const sameMonthLater = addDaysIso(day, 1).slice(0, 7) === day.slice(0, 7);
    expect(res.body.monthIncome).toEqual({ amount: '50.00', payments: 1 });
    if (sameMonthLater && addDaysIso(day, 1) <= limaToday()) {
      // the next day (still today or before) adds the 99.00 payment
      const next = await dash('general', addDaysIso(day, 1), s1);
      expect(next.body.monthIncome).toEqual({ amount: '149.00', payments: 2 });
    }
  });

  it('caches the answer for 2 minutes per scope and date (Redis dash:v2:{scope}:{date}:{period})', async () => {
    const redis = app.get(RedisService).client;
    const key = academyKey(`dash:v2:${s1}:${day}:30d`);
    expect(await redis.ttl(key)).toBeGreaterThan(0);
    expect(await redis.ttl(key)).toBeLessThanOrEqual(120);
    await fx.db.student.create({
      data: {
        siteId: s1,
        firstName: 'Nuevo',
        lastName: `Cache ${fx.tag}`,
        documentNumber: String(Date.now()).slice(-8),
        birthDate: new Date('2015-01-01'),
        enrollmentDate: new Date('2026-01-05'),
      },
    });
    expect((await dash('site', day)).body.activeStudents).toBe(4);
    await redis.del(key);
    expect((await dash('site', day)).body.activeStudents).toBe(5);
  });

  it('other sites, all-sites view and empty sites', async () => {
    const empty = await dash('general', day, s2);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({
      attendanceToday: { present: 0, late: 0, expected: 0 },
      activeStudents: 0,
      overdue: { students: 0, amount: '0.00' },
      monthIncome: { amount: '0.00', payments: 0 },
      overdueTop: [],
    });
    const all = await dash('general', day);
    expect(all.status).toBe(200);
    expect(all.body.activeStudents).toBeGreaterThanOrEqual(5);
    expect((await dash('site', day, s2)).status).toBe(403);
  });

  it('date: today by default, never in the future, at most 366 days back', async () => {
    const today = await dash('site');
    expect(today.status).toBe(200);
    expect(today.body.date).toBe(limaToday());
    expect((await dash('site', addDaysIso(limaToday(), 1))).status).toBe(400);
    expect((await dash('site', addDaysIso(limaToday(), -367))).status).toBe(400);
    expect((await dash('site', addDaysIso(limaToday(), -366))).status).toBe(200);
    expect((await dash('site', '2026-02-30')).status).toBe(400);
  });

  it('families get 403', async () => {
    const g = await familyLogin(fx, app, login, 'guardian', guardianId, `gd-${fx.tag}`);
    api.sessions.guardian = g.session;
    expect((await dash('guardian')).status).toBe(403);
  });
});
