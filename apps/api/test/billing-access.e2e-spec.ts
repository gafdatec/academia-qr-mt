import { addDaysIso, addMonthsClamped, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setLimaTime, uuidv7 } from './support/attendance.js';
import { cleanupCatalog, createGroup, createPlan, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { device, sync } from './support/offline.js';
import { Api, cleanupPeople, familyLogin, studentPayload } from './support/people.js';

interface ChargeBody {
  id: string;
  concept: string;
  status: string;
  amount: string;
  discount: string;
  netAmount: string;
  amountPaid: string;
  balance: string;
  dueDate: string;
  periodStart: string | null;
  periodEnd: string | null;
  overdue: boolean;
}

describe('Billing: cron, scope, dates and offline payments (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let siteCode: string;
  let planId: string;
  let groupId: string;
  const today = limaToday();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    siteCode = (await fx.db.site.findUniqueOrThrow({ where: { id: s1 } })).code;
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
    planId = (await createPlan(api, 'site', undefined, { amount: '170.00' })).id;
    groupId = (await createGroup(api, 'site', undefined, { capacity: 50 })).id;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  async function newStudent(body: Record<string, unknown> = {}) {
    const student = await api.createStudent('site', studentPayload(fx.tag));
    const e = await enroll(api, 'site', undefined, {
      studentId: student.id,
      groupId,
      feePlanId: planId,
      startDate: today,
      ...body,
    });
    return { student, enrollment: e as typeof e & Record<string, unknown> };
  }

  const charges = async (studentId: string): Promise<ChargeBody[]> => {
    const res = await api.call('site', 'get', `/charges?studentId=${studentId}&pageSize=100`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.items as ChargeBody[]).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  };

  const pay = (studentId: string, amount: string, extra: Record<string, unknown> = {}) =>
    api
      .call('site', 'post', '/payments')
      .send({ studentId, amount, method: 'YAPE', clientRef: uuidv7(), ...extra });

  it('cron: 503 without secret, 401 with a wrong one, idempotent when authorized', async () => {
    const res = await api.call('site', 'post', '/cron/billing');
    expect([res.status, res.body.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
    const secret = 'cron-secret-e2e-0123456789abcdefghijklmnop';
    const cronApp = await createTestApp({ CRON_SECRET: secret });
    try {
      const cronApi = new Api(cronApp);
      const wrong = await cronApi
        .call('none', 'post', '/cron/billing')
        .set('Authorization', 'Bearer nope');
      expect([wrong.status, wrong.body.code]).toEqual([401, 'UNAUTHORIZED']);
      const { student, enrollment } = await newStudent();
      // 25 days after the start: the second month (start + 1 month) is within 7 days.
      const runDay = addDaysIso(addMonthsClamped(today, 1), -5);
      setLimaTime(cronApp, runDay, '00:05');
      const run = await cronApi
        .call('none', 'post', '/cron/billing')
        .set('Authorization', `Bearer ${secret}`);
      expect(run.status, JSON.stringify(run.body)).toBe(200);
      expect(run.body).toMatchObject({ today: runDay, failures: 0 });
      expect(run.body.chargesIssued).toBeGreaterThanOrEqual(1);
      const rerun = await cronApi
        .call('none', 'post', '/cron/billing')
        .set('Authorization', `Bearer ${secret}`);
      expect(rerun.status).toBe(200);
      const list = await charges(student.id);
      expect(list.map((c) => c.dueDate)).toEqual([today, addMonthsClamped(today, 1)]);
      const e = await api.call('site', 'get', `/enrollments/${enrollment.id}`);
      expect(e.body.nextPeriodStart).toBe(addMonthsClamped(today, 2));
    } finally {
      await cronApp.close();
    }
  });

  it('scope: other sites 404, GENERAL reads only, guardians read their child, no internals', async () => {
    const { student } = await newStudent();
    const payment = await pay(student.id, '170', { notes: 'Nota interna' });
    const [charge] = await charges(student.id);
    expect((await api.call('other', 'get', `/charges/${charge?.id}`)).status).toBe(404);
    expect((await api.call('other', 'get', `/payments/${payment.body.payment.id}`)).status).toBe(
      404,
    );
    const otherPay = await api
      .call('other', 'post', '/payments')
      .send({ studentId: student.id, amount: '1', method: 'CASH', clientRef: uuidv7() });
    expect(otherPay.status).toBe(404);
    expect((await api.call('other', 'get', `/students/${student.id}/billing`)).status).toBe(404);

    const general = await api
      .call('general', 'post', '/payments')
      .send({ studentId: student.id, amount: '1', method: 'CASH', clientRef: uuidv7() });
    expect([general.status, general.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    expect((await api.call('general', 'get', `/payments?studentId=${student.id}`)).status).toBe(
      200,
    );

    const guardianId = student.guardians[0]?.guardianId ?? '';
    const g = await familyLogin(fx, app, login, 'guardian', guardianId, `g-${fx.tag}`);
    api.sessions.guardian = g.session;
    const own = await api.call('guardian', 'get', `/students/${student.id}/billing`);
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body.payments[0]).toMatchObject({ notes: null, registeredBy: null });
    expect((await api.call('guardian', 'get', '/charges')).status).toBe(403);
    expect(
      (
        await api
          .call('guardian', 'post', '/payments')
          .send({ studentId: student.id, amount: '1', method: 'CASH', clientRef: uuidv7() })
      ).status,
    ).toBe(403);
    const stranger = await newStudent();
    expect(
      (await api.call('guardian', 'get', `/students/${stranger.student.id}/billing`)).status,
    ).toBe(404);
    const s = await familyLogin(fx, app, login, 'student', student.id, `s-${fx.tag}`);
    api.sessions.student = s.session;
    expect((await api.call('student', 'get', `/students/${student.id}/billing`)).status).toBe(403);
  });

  it('payments: date window and overdue listing with the site grace days', async () => {
    const { student } = await newStudent();
    const future = await pay(student.id, '10', {
      paidAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect([future.status, future.body.errors?.[0]?.path]).toEqual([400, 'paidAt']);
    const old = await pay(student.id, '10', { paidAt: '2020-01-01T10:00:00-05:00' });
    expect([old.status, old.body.errors?.[0]?.path]).toEqual([400, 'paidAt']);

    // Due today is not overdue; tomorrow it is (grace 0).
    setLimaTime(app, addDaysIso(today, 1), '09:00');
    const overdue = await api.call(
      'site',
      'get',
      `/charges?studentId=${student.id}&status=OVERDUE`,
    );
    expect(overdue.body.items).toHaveLength(1);
    expect(overdue.body.items[0].overdue).toBe(true);
    await fx.db.site.update({ where: { id: s1 }, data: { paymentGraceDays: 3 } });
    try {
      const graced = await api.call(
        'site',
        'get',
        `/charges?studentId=${student.id}&status=OVERDUE`,
      );
      expect(graced.body.items).toHaveLength(0);
    } finally {
      await fx.db.site.update({ where: { id: s1 }, data: { paymentGraceDays: 0 } });
    }
  });

  it('offline PAYMENT: provisional number kept, definitive receipt, resend = duplicate', async () => {
    const { student } = await newStudent();
    const dev = await device(api, 'site');
    const now = new Date();
    const capturedAt = new Date(now.getTime() - 3_600_000).toISOString();
    const cmd = {
      clientRef: uuidv7(),
      type: 'PAYMENT',
      capturedAt,
      payload: {
        studentId: student.id,
        amount: '170',
        method: 'CASH',
        provisionalNumber: 'P-AB12-0001',
      },
    };
    const res = await sync(api, 'site', dev, now.toISOString(), [cmd]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.results[0]).toMatchObject({
      type: 'PAYMENT',
      outcome: 'applied',
      attendance: null,
      student: { id: student.id },
      payment: {
        provisionalNumber: 'P-AB12-0001',
        capturedOffline: true,
        amount: '170.00',
        unallocated: '0.00',
      },
    });
    expect(res.body.results[0].payment.receiptNumber).toMatch(new RegExp(`^${siteCode}-`));
    expect(Date.parse(res.body.results[0].payment.paidAt)).toBeCloseTo(Date.parse(capturedAt), -4);
    const again = await sync(api, 'site', dev, new Date().toISOString(), [cmd]);
    expect(again.body.results[0]).toMatchObject({ outcome: 'duplicate', code: 'ALREADY_RECORDED' });
    expect(await fx.db.payment.count({ where: { studentId: student.id } })).toBe(1);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'device', entityId: dev, action: 'OFFLINE_SYNC' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit?.after).toMatchObject({
      applied: 1,
      appliedPaymentIds: [res.body.results[0].payment.id],
    });
    const foreign = await sync(api, 'site', dev, new Date().toISOString(), [
      { ...cmd, clientRef: uuidv7(), payload: { ...cmd.payload, studentId: uuidv7() } },
    ]);
    expect(foreign.body.results[0]).toMatchObject({ outcome: 'rejected', code: 'NOT_FOUND' });
  });
});
