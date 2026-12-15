import { addDaysIso, limaInstant, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { academyKey } from '../src/infra/redis/academy-key.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { months12 } from '../src/modules/dashboard/dashboard-period.js';
import { enrolledStudent } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { addAttendance, addPayment, lastMonday } from './support/insights.js';
import { Api, cleanupPeople } from './support/people.js';

/** B35 · GET /dashboard?period: KPIs with previous period, series, lists, scope, cache. */
describe('Dashboard insights (B35, e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let groupA: { id: string; name: string };
  let groupB: { id: string; name: string };
  let a1: string;
  let a2: string;
  let b1: string;
  const day = lastMonday();
  const d = (n: number) => addDaysIso(day, n);

  const dash = (who: string, query: string, site?: string) =>
    api.call(who, 'get', `/dashboard?${query}`, site);
  const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

  /** Sums cents per `YYYY-MM` of the given (date, amount) pairs. */
  const byMonth = (rows: [string, number][]) => {
    const m = new Map<string, number>();
    for (const [date, cents] of rows)
      m.set(date.slice(0, 7), (m.get(date.slice(0, 7)) ?? 0) + cents);
    return (month: string) => ((m.get(month) ?? 0) / 100).toFixed(2);
  };
  const count = (dates: string[]) => {
    const m = new Map<string, number>();
    for (const date of dates) m.set(date.slice(0, 7), (m.get(date.slice(0, 7)) ?? 0) + 1);
    return (month: string) => m.get(month) ?? 0;
  };

  const charge = (
    studentId: string,
    siteId: string,
    description: string,
    amount: string,
    dueDate: string,
    extra: Record<string, unknown> = {},
  ) =>
    fx.db.charge.create({
      data: {
        studentId,
        siteId,
        concept: 'OTHER',
        description,
        amount,
        dueDate: asDate(dueDate),
        ...extra,
      },
    });

  // Payments of s1 (Lima date, cents): in range, previous range, and outside both.
  const payments: [string, number][] = [
    [day, 5000],
    [d(-7), 3000],
    [d(-20), 1500],
  ];
  // Charges of s1 that count as billed (due date, cents); the CANCELLED one does not.
  const billed: [string, number][] = [
    [d(-10), 10000],
    [d(3), 3050],
    [d(5), 4000],
    [day, 2500],
    [d(20), 7000],
  ];
  const enrolledOn: Record<string, string> = {};

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(7), await fx.site(8)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const general = await fx.user('general', 'GENERAL_ADMIN');
    api.sessions.site = await login(app, site.username);
    api.sessions.general = await login(app, general.username);

    const st1 = await enrolledStudent(api, fx, 'site');
    const st2 = await enrolledStudent(api, fx, 'site', undefined, st1.group);
    const st3 = await enrolledStudent(api, fx, 'site', undefined, st1.group);
    const st4 = await enrolledStudent(api, fx, 'site', { startTime: '18:00', endTime: '19:00' });
    // group B has no capacity (null)
    await fx.db.group.update({ where: { id: st4.group.id }, data: { capacity: null } });
    groupA = st1.group;
    groupB = st4.group;
    [a1, a2, b1] = [st1.student.id, st2.student.id, st4.student.id];
    const a3 = st3.student.id;

    // Enrollment dates: a1 and a3 inside the 7d range, a2 inside the previous one.
    const dates: [string, string][] = [
      [a1, d(-2)],
      [a2, d(-8)],
      [a3, d(-1)],
      [b1, d(-60)],
    ];
    for (const [id, date] of dates) {
      enrolledOn[id] = date;
      await fx.db.student.update({ where: { id }, data: { enrollmentDate: asDate(date) } });
    }
    // A student that left 3 days before `day` (left_at is explicit: the trigger keeps it).
    const gone = await fx.db.student.create({
      data: {
        siteId: s1,
        firstName: 'Baja',
        lastName: `E2E ${fx.tag}`,
        documentNumber: String(Date.now()).slice(-8),
        birthDate: asDate('2015-01-01'),
        enrollmentDate: asDate(d(-60)),
      },
      select: { id: true },
    });
    await fx.db.student.update({
      where: { id: gone.id },
      data: { status: 'WITHDRAWN', leftAt: limaInstant(d(-3), '10:00') },
    });
    enrolledOn[gone.id] = d(-60);

    const at = (studentId: string, groupId: string, date: string, status: string, t?: string) =>
      addAttendance(fx, { studentId, siteId: s1, groupId, date, status }, t);
    await at(a1, groupA.id, day, 'PRESENT', '16:05');
    await at(a2, groupA.id, day, 'LATE', '17:10');
    await at(a3, groupA.id, day, 'ABSENT');
    await at(a1, groupA.id, d(-7), 'PRESENT', '16:30');
    await at(a2, groupA.id, d(-7), 'ABSENT');
    await at(b1, groupB.id, d(-28), 'PRESENT', '16:45');
    await at(a1, groupA.id, d(-35), 'PRESENT', '16:00'); // outside the 30-day heatmap window

    await charge(a1, s1, 'Vencida e2e', '100.00', d(-10));
    await charge(a2, s1, 'Proxima e2e', '30.50', d(3));
    await charge(a1, s1, 'Proxima a1 e2e', '40.00', d(5));
    await charge(b1, s1, 'Parcial e2e', '25.00', day, {
      amountPaid: '5.00',
      status: 'PARTIALLY_PAID',
    });
    await charge(a3, s1, 'Lejana e2e', '70.00', d(20));
    await charge(a3, s1, 'Cancelada e2e', '999.00', day, { status: 'CANCELLED' });

    const pay = { siteId: s1, registeredById: site.id, studentId: a1 };
    await addPayment(fx, { ...pay, amount: '50.00', paidAt: limaInstant(day, '12:00') });
    await addPayment(fx, {
      ...pay,
      amount: '20.00',
      paidAt: limaInstant(day, '13:00'),
      voided: true,
    });
    await addPayment(fx, { ...pay, amount: '30.00', paidAt: limaInstant(d(-7), '12:00') });
    await addPayment(fx, { ...pay, amount: '15.00', paidAt: limaInstant(d(-20), '12:00') });

    // Another site: must never show up for the SITE_ADMIN of s1.
    const other = await fx.student(s2);
    await addPayment(fx, {
      siteId: s2,
      registeredById: site.id,
      studentId: other,
      amount: '77.00',
      paidAt: limaInstant(day, '09:00'),
    });
    await charge(other, s2, 'Otro local e2e', '60.00', d(2));
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('period 7d: range, KPIs with previous period, and the existing fields intact', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const b = res.body;
    expect(b.period).toEqual({
      key: '7d',
      from: d(-6),
      to: day,
      previousFrom: d(-13),
      previousTo: d(-7),
    });
    // expected on `day`: a1..a3 + b1 = 4, attended = present a1 + late a2 = 2; previous: 1 of 4
    expect(b.kpis.attendanceRate).toEqual({ value: 50, previous: 25 });
    expect(b.kpis.income).toEqual({ value: '50.00', previous: '30.00' });
    expect(b.kpis.newStudents).toEqual({ value: 2, previous: 1 });
    // alive at the end of `day`: a1..a3, b1 (gone left); at d-7: a2, b1, gone
    expect(b.kpis.students).toEqual({ value: 4, previous: 3 });
    expect(b.kpis.overdue).toEqual({ value: '100.00', students: 1, previous: null });
    // legacy fields keep their meaning
    expect(b.attendanceToday).toEqual({ present: 1, late: 1, expected: 4 });
    expect(b.overdue).toEqual({ students: 1, amount: '100.00' });
    expect(b.activeStudents).toBe(4);
    expect(b.week).toHaveLength(7);
  });

  it('defaults to 30d; invalid period is a 400', async () => {
    const res = await dash('site', `date=${day}`);
    expect(res.status).toBe(200);
    expect(res.body.period.key).toBe('30d');
    expect(res.body.period.from).toBe(d(-29));
    expect(res.body.period.previousFrom).toBe(d(-59));
    const bad = await dash('site', `date=${day}&period=1y`);
    expect(bad.status).toBe(400);
    expect(bad.body.code ?? bad.body.error?.code ?? JSON.stringify(bad.body)).toContain(
      'VALIDATION_FAILED',
    );
  });

  it('12m and today ranges', async () => {
    const y = await dash('site', `date=${day}&period=12m`);
    expect(y.status).toBe(200);
    expect(y.body.period.from).toBe(`${months12(day)[0]}-01`);
    expect(y.body.period.to).toBe(day);
    const t = await dash('site', `date=${day}&period=today`);
    expect(t.body.period).toMatchObject({ from: day, previousFrom: d(-1), previousTo: d(-1) });
    expect(t.body.kpis.income).toEqual({ value: '50.00', previous: '0.00' });
    expect(t.body.kpis.attendanceRate).toEqual({ value: 50, previous: null });
  });

  it('incomeByMonth: 12 months, billed (not cancelled) vs collected (valid), zeros as 0.00', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    const months = months12(day);
    const billedOf = byMonth(billed);
    const collectedOf = byMonth(payments);
    expect(res.body.incomeByMonth).toEqual(
      months.map((month) => ({
        month,
        billed: billedOf(month),
        collected: collectedOf(month),
      })),
    );
    expect(res.body.incomeByMonth).toHaveLength(12);
    expect(res.body.incomeByMonth[0].billed).toBe('0.00');
  });

  it('paymentStatus: overdue / due within 7 days / up to date', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    // a1 overdue; a2 and b1 due soon; a3 (due in 20 days) up to date; gone is not ACTIVE
    expect(res.body.paymentStatus).toEqual({ upToDate: 1, dueSoon: 2, overdue: 1 });
  });

  it('dueSoon: nearest first, balance after payments, overdue charges left out', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    const { total, items } = res.body.dueSoon;
    expect(total).toBe(3);
    expect(
      items.map((i: { description: string; dueDate: string; balance: string }) => [
        i.description,
        i.dueDate,
        i.balance,
      ]),
    ).toEqual([
      ['Parcial e2e', day, '20.00'],
      ['Proxima e2e', d(3), '30.50'],
      ['Proxima a1 e2e', d(5), '40.00'],
    ]);
    expect(items[0]).toMatchObject({ studentId: b1, siteName: `E2E ${fx.tag} 7` });
    expect(items[0].fullName).toContain(' ');
    expect(items[0].chargeId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('attendanceDaily: 30 days ending on the date with expected, attended and rate', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    const series = res.body.attendanceDaily as {
      date: string;
      expected: number;
      attended: number;
      rate: number | null;
    }[];
    expect(series).toHaveLength(30);
    expect(series[0]?.date).toBe(d(-29));
    expect(series[29]).toEqual({ date: day, expected: 4, attended: 2, rate: 50 });
    expect(series.find((x) => x.date === d(-7))).toEqual({
      date: d(-7),
      expected: 4,
      attended: 1,
      rate: 25,
    });
    expect(series.find((x) => x.date === d(-1))).toEqual({
      date: d(-1),
      expected: 0,
      attended: 0,
      rate: null,
    });
  });

  it('heatmap: only non-zero cells (ISO weekday, Lima hour), present and late only', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    // Mondays: 16h = a1 (day), a1 (d-7), b1 (d-28); 17h = a2 late. Absent and d-35 are out.
    expect(res.body.heatmap).toEqual([
      { weekday: 1, hour: 16, count: 3 },
      { weekday: 1, hour: 17, count: 1 },
    ]);
  });

  it('occupancy: with and without capacity, fullest first', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    expect(res.body.occupancy).toEqual([
      {
        groupId: groupA.id,
        name: groupA.name,
        siteName: `E2E ${fx.tag} 7`,
        capacity: 20,
        enrolled: 3,
        rate: 15,
      },
      {
        groupId: groupB.id,
        name: groupB.name,
        siteName: `E2E ${fx.tag} 7`,
        capacity: null,
        enrolled: 1,
        rate: null,
      },
    ]);
  });

  it('movements: students joined (enrollment date) and left (left_at) per month', async () => {
    const res = await dash('site', `date=${day}&period=7d`);
    const months = months12(day);
    const joined = count(Object.values(enrolledOn));
    const left = count([d(-3)]);
    expect(res.body.movements).toEqual(
      months.map((month) => ({ month, joined: joined(month), left: left(month) })),
    );
    const sum = (k: 'joined' | 'left') =>
      res.body.movements.reduce((n: number, m: Record<string, number>) => n + (m[k] ?? 0), 0);
    expect(sum('joined')).toBe(5);
    expect(sum('left')).toBe(1);
  });

  it('scope: SITE_ADMIN never sees another site; GENERAL_ADMIN picks one', async () => {
    const mine = await dash('site', `date=${day}&period=7d`);
    expect(mine.body.kpis.income.value).toBe('50.00');
    expect(JSON.stringify(mine.body)).not.toContain('Otro local e2e');
    expect((await dash('site', `date=${day}&period=7d`, s2)).status).toBe(403);
    const other = await dash('general', `date=${day}&period=7d`, s2);
    expect(other.status).toBe(200);
    expect(other.body.kpis.income).toEqual({ value: '77.00', previous: '0.00' });
    expect(other.body.dueSoon.total).toBe(1);
    expect(other.body.occupancy).toEqual([]);
  });

  it('cache: one key per scope, date and period (dash:v2:...)', async () => {
    const redis = app.get(RedisService).client;
    const key = (p: string) => academyKey(`dash:v2:${s1}:${day}:${p}`);
    await redis.del(key('today'), key('7d'));
    expect(await redis.ttl(key('today'))).toBe(-2);
    await dash('site', `date=${day}&period=7d`);
    expect(await redis.ttl(key('7d'))).toBeGreaterThan(0);
    expect(await redis.ttl(key('7d'))).toBeLessThanOrEqual(120);
    expect(await redis.ttl(key('today'))).toBe(-2);
    const t = await dash('site', `date=${day}&period=today`);
    expect(await redis.ttl(key('today'))).toBeGreaterThan(0);
    expect(t.body.period.key).toBe('today');
    expect(limaToday() >= day).toBe(true);
  });
});
