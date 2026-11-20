import { addDaysIso, addMonthsClamped, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { uuidv7 } from './support/attendance.js';
import { cleanupCatalog, createGroup, createPlan, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, studentPayload } from './support/people.js';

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

describe('Billing: monthly fees, payments, credit, waivers (e2e)', () => {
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

  it('enrolling issues the first monthly fee: due on the start day, 20 % discount', async () => {
    const { student, enrollment } = await newStudent({
      discountPercent: 20,
      discountReason: 'Hermanos',
    });
    expect(enrollment).toMatchObject({
      discountPercent: 20,
      discountAmount: '0.00',
      billingAnchorDate: today,
      nextPeriodStart: addMonthsClamped(today, 1),
    });
    const [c, ...rest] = await charges(student.id);
    expect(rest).toEqual([]);
    expect(c).toMatchObject({
      concept: 'MONTHLY_FEE',
      status: 'PENDING',
      amount: '170.00',
      discount: '34.00',
      netAmount: '136.00',
      balance: '136.00',
      dueDate: today,
      periodStart: today,
      periodEnd: addDaysIso(addMonthsClamped(today, 1), -1),
      overdue: false,
    });
    const account = await api.call('site', 'get', `/students/${student.id}/billing`);
    expect(account.body).toMatchObject({
      status: 'DUE_SOON',
      pendingAmount: '136.00',
      overdueAmount: '0.00',
      nextDueDate: today,
      nextDueAmount: '136.00',
      creditBalance: '0.00',
    });
  });

  it('a payment gets a correlative receipt, pays the charge, is idempotent and audited', async () => {
    const { student } = await newStudent();
    const clientRef = uuidv7();
    const res = await pay(student.id, '170', { clientRef, operationNumber: 'OP-123' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.replayed).toBe(false);
    expect(res.body.payment).toMatchObject({
      amount: '170.00',
      unallocated: '0.00',
      method: 'YAPE',
      status: 'VALID',
      operationNumber: 'OP-123',
    });
    expect(res.body.payment.receiptNumber).toMatch(new RegExp(`^${siteCode}-\\d{6}$`));
    const [c] = await charges(student.id);
    expect(c).toMatchObject({ status: 'PAID', amountPaid: '170.00', balance: '0.00' });

    const again = await pay(student.id, '170', { clientRef });
    expect([again.status, again.body.replayed]).toEqual([200, true]);
    expect(again.body.payment.id).toBe(res.body.payment.id);
    expect(await fx.db.payment.count({ where: { studentId: student.id } })).toBe(1);

    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'payment', entityId: res.body.payment.id, action: 'CREATE' },
    });
    expect(audit?.after).toMatchObject({ amount: '170.00', method: 'YAPE' });
    const outbox = await fx.db.emailOutbox.findMany({
      where: { relatedId: res.body.payment.id },
      select: { template: true },
    });
    // B11: email receipts are off by default (EMAIL_ENABLED_TEMPLATES); notifications-email e2e
    // covers them switched on.
    expect(outbox.map((o) => o.template)).toEqual([]);
  });

  it('pago adelantado: advancePeriods issues and pays the next months', async () => {
    const { student, enrollment } = await newStudent();
    const res = await pay(student.id, '510', { enrollmentId: enrollment.id, advancePeriods: 2 });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.issuedChargeIds).toHaveLength(2);
    const list = await charges(student.id);
    expect(list.map((c) => [c.dueDate, c.status])).toEqual([
      [today, 'PAID'],
      [addMonthsClamped(today, 1), 'PAID'],
      [addMonthsClamped(today, 2), 'PAID'],
    ]);
    const e = await api.call('site', 'get', `/enrollments/${enrollment.id}`);
    expect(e.body.nextPeriodStart).toBe(addMonthsClamped(today, 3));
    const noPlan = await enroll(api, 'site', undefined, {
      studentId: student.id,
      groupId: (await createGroup(api, 'site', undefined)).id,
      startDate: today,
    });
    const bad = await pay(student.id, '10', { enrollmentId: noPlan.id, advancePeriods: 1 });
    expect([bad.status, bad.body.code]).toEqual([409, 'ENROLLMENT_NOT_BILLABLE']);
  });

  it('extra money stays as credit and pays the next charge; voiding reopens it', async () => {
    const { student } = await newStudent();
    const first = await pay(student.id, '200');
    expect(first.body.payment.unallocated).toBe('30.00');
    let account = await api.call('site', 'get', `/students/${student.id}/billing`);
    expect(account.body).toMatchObject({ creditBalance: '30.00', status: 'UP_TO_DATE' });

    const uniform = await api.call('site', 'post', '/charges').send({
      studentId: student.id,
      concept: 'UNIFORM',
      description: 'Uniforme oficial',
      amount: '80',
    });
    expect(uniform.status, JSON.stringify(uniform.body)).toBe(201);
    expect(uniform.body).toMatchObject({
      status: 'PARTIALLY_PAID',
      amountPaid: '30.00',
      balance: '50.00',
    });

    const second = await pay(student.id, '50', { chargeIds: [uniform.body.id] });
    expect(second.body.payment.allocations).toEqual([
      expect.objectContaining({ chargeId: uniform.body.id, amount: '50.00' }),
    ]);
    const voided = await api
      .call('site', 'post', `/payments/${second.body.payment.id}/void`)
      .send({ reason: 'Error de digitación' });
    expect(voided.status, JSON.stringify(voided.body)).toBe(200);
    expect(voided.body.payment).toMatchObject({ status: 'VOIDED', unallocated: '0.00' });
    const reopened = await api.call('site', 'get', `/charges/${uniform.body.id}`);
    expect(reopened.body).toMatchObject({ status: 'PARTIALLY_PAID', amountPaid: '30.00' });
    const twice = await api
      .call('site', 'post', `/payments/${second.body.payment.id}/void`)
      .send({ reason: 'Otra vez' });
    expect([twice.status, twice.body.code]).toEqual([409, 'PAYMENT_ALREADY_VOIDED']);
    expect(
      await fx.db.auditLog.count({
        where: { entityId: second.body.payment.id, action: 'PAYMENT_VOIDED' },
      }),
    ).toBe(1);

    const waived = await api
      .call('site', 'post', `/charges/${uniform.body.id}/waive`)
      .send({ reason: 'Donación del club' });
    expect(waived.body).toMatchObject({ status: 'WAIVED', balance: '0.00' });
    const again = await api
      .call('site', 'post', `/charges/${uniform.body.id}/waive`)
      .send({ reason: 'Donación del club' });
    expect([again.status, again.body.code]).toEqual([409, 'CHARGE_NOT_OPEN']);
    account = await api.call('site', 'get', `/students/${student.id}/billing`);
    expect(account.body.pendingAmount).toBe('0.00');
  });

  it('chosen charges must be open charges of the same student', async () => {
    const a = await newStudent();
    const b = await newStudent();
    const [cb] = await charges(b.student.id);
    const res = await pay(a.student.id, '10', { chargeIds: [cb?.id] });
    expect([res.status, res.body.code]).toEqual([409, 'CHARGE_NOT_OPEN']);
  });

  it('concurrent payments: gap-free receipts and never more than the charge', async () => {
    const { student } = await newStudent();
    const results = await Promise.all([
      pay(student.id, '100'),
      pay(student.id, '100'),
      pay(student.id, '100'),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    const numbers = results.map((r) => Number(r.body.payment.receiptNumber.slice(-6))).sort();
    expect(numbers[1]).toBe((numbers[0] ?? 0) + 1);
    expect(numbers[2]).toBe((numbers[0] ?? 0) + 2);
    const [c] = await charges(student.id);
    expect(c).toMatchObject({ status: 'PAID', amountPaid: '170.00' });
    const account = await api.call('site', 'get', `/students/${student.id}/billing`);
    expect(account.body.creditBalance).toBe('130.00');
  });

  it('migrated student: billing starts on the given anchor (no charge before it)', async () => {
    const anchor = addDaysIso(today, 20);
    const { student, enrollment } = await newStudent({ billingAnchorDate: anchor });
    expect(enrollment.nextPeriodStart).toBe(anchor);
    expect(await charges(student.id)).toEqual([]);
    const other = await api.createStudent('site', studentPayload(fx.tag));
    const bad = await api.call('site', 'post', '/enrollments').send({
      studentId: other.id,
      groupId,
      feePlanId: planId,
      startDate: today,
      billingAnchorDate: addDaysIso(today, -1),
    });
    expect([bad.status, bad.body.errors?.[0]?.path]).toEqual([400, 'billingAnchorDate']);
  });

  it('resuming after skipped periods restarts the cycle on the resume day', async () => {
    const { student, enrollment } = await newStudent();
    const paused = await api
      .call('site', 'patch', `/enrollments/${enrollment.id}`)
      .send({ status: 'PAUSED' });
    expect(paused.status).toBe(200);
    // Simulate two months of pause: the next unissued period started in the past.
    await fx.db.enrollment.update({
      where: { id: enrollment.id },
      data: {
        startDate: new Date(`${addDaysIso(today, -70)}T00:00:00Z`),
        billingAnchorDate: new Date(`${addDaysIso(today, -70)}T00:00:00Z`),
        billingPeriodsIssued: 1,
      },
    });
    const resumed = await api
      .call('site', 'patch', `/enrollments/${enrollment.id}`)
      .send({ status: 'ACTIVE' });
    expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    expect(resumed.body).toMatchObject({
      billingAnchorDate: today,
      nextPeriodStart: addMonthsClamped(today, 1),
    });
    const list = await charges(student.id);
    expect(list.filter((c) => c.periodStart === today)).toHaveLength(1);
  });
});
