import { addDaysIso, limaToday } from '@alq/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setLimaTime, uuidv7 } from './support/attendance.js';
import { type B13Context, b13Setup, b13Teardown, charge } from './support/b13.js';
import { studentPayload } from './support/people.js';

describe('B13 · payment plans (pago a cuenta) (e2e)', () => {
  let c: B13Context;
  const today = limaToday();
  const in15 = addDaysIso(today, 15);
  const halves = {
    parts: [
      { amount: '50.00', dueDate: today },
      { amount: '50.00', dueDate: in15 },
    ],
  };

  beforeAll(async () => {
    c = await b13Setup();
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => b13Teardown(c));

  const student = () => c.api.createStudent('site', studentPayload(c.fx.tag));
  const pay = (studentId: string, amount: string) =>
    c.api
      .call('site', 'post', '/payments')
      .send({ studentId, amount, method: 'CASH', clientRef: uuidv7() });
  const account = async (studentId: string) =>
    (await c.api.call('site', 'get', `/students/${studentId}/billing`)).body;
  const overdueIds = async (studentId: string) =>
    (
      await c.api.call('site', 'get', `/charges?studentId=${studentId}&status=OVERDUE`)
    ).body.items.map((i: { id: string }) => i.id);

  it('50 % today + 50 % in 15 days: the balance is not debt until the second date passes', async () => {
    const withPlan = await student();
    const plain = await student();
    const planned = await charge(c.api, 'site', { studentId: withPlan.id, installments: halves });
    expect(planned.status, JSON.stringify(planned.body)).toBe(201);
    expect(planned.body.installments).toEqual([
      { number: 1, amount: '50.00', dueDate: today, paid: '0.00', status: 'PENDING' },
      { number: 2, amount: '50.00', dueDate: in15, paid: '0.00', status: 'PENDING' },
    ]);
    const other = await charge(c.api, 'site', { studentId: plain.id });
    expect((await pay(withPlan.id, '50.00')).status).toBe(201);
    expect((await pay(plain.id, '50.00')).status).toBe(201);

    // Ten days later: the plan is up to date, the plain half-paid charge is overdue.
    setLimaTime(c.app, addDaysIso(today, 10), '10:00');
    const a = await account(withPlan.id);
    expect([a.status, a.overdueCharges, a.overdueAmount, a.pendingAmount]).toEqual([
      'UP_TO_DATE',
      0,
      '0.00',
      '50.00',
    ]);
    expect([a.nextDueDate, a.nextDueAmount]).toEqual([in15, '50.00']);
    expect(a.charges[0].installments.map((i: { status: string }) => i.status)).toEqual([
      'PAID',
      'PENDING',
    ]);
    const b = await account(plain.id);
    expect([b.status, b.overdueAmount]).toEqual(['OVERDUE', '50.00']);
    expect(await overdueIds(withPlan.id)).toEqual([]);
    expect(await overdueIds(plain.id)).toEqual([other.body.id]);

    // The day after the second date: now it is debt, only for the part not paid.
    setLimaTime(c.app, addDaysIso(in15, 1), '10:00');
    const late = await account(withPlan.id);
    expect([late.status, late.overdueCharges, late.overdueAmount]).toEqual(['OVERDUE', 1, '50.00']);
    expect(late.charges[0].installments[1].status).toBe('OVERDUE');
    expect(await overdueIds(withPlan.id)).toEqual([planned.body.id]);
  });

  it('PUT replaces the plan, DELETE removes it, a voided payment reopens the parts; audited', async () => {
    const s = await student();
    const created = await charge(c.api, 'site', { studentId: s.id, amount: '90.00' });
    const id = created.body.id as string;
    const three = {
      note: 'Acuerdo con la mamá',
      parts: [
        { amount: '30.00', dueDate: today },
        { amount: '30.00', dueDate: addDaysIso(today, 10) },
        { amount: '30.00', dueDate: addDaysIso(today, 20) },
      ],
    };
    const set = await c.api.call('site', 'put', `/charges/${id}/installments`).send(three);
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect([set.body.installments.length, set.body.installmentNote]).toEqual([
      3,
      'Acuerdo con la mamá',
    ]);
    const paid = await pay(s.id, '45.00');
    const afterPay = await c.api.call('site', 'get', `/charges/${id}`);
    expect(
      afterPay.body.installments.map((i: { paid: string; status: string }) => [i.paid, i.status]),
    ).toEqual([
      ['30.00', 'PAID'],
      ['15.00', 'PARTIAL'],
      ['0.00', 'PENDING'],
    ]);
    expect(afterPay.body.nextDueDate).toBe(addDaysIso(today, 10));
    const voided = await c.api
      .call('site', 'post', `/payments/${paid.body.payment.id}/void`)
      .send({ reason: 'Error de digitación' });
    expect(voided.status).toBe(200);
    const reopened = await c.api.call('site', 'get', `/charges/${id}`);
    expect(reopened.body.installments.map((i: { status: string }) => i.status)).toEqual([
      'PENDING',
      'PENDING',
      'PENDING',
    ]);
    const cleared = await c.api.call('site', 'delete', `/charges/${id}/installments`);
    expect([cleared.status, cleared.body.installments, cleared.body.nextDueDate]).toEqual([
      200,
      [],
      today,
    ]);
    const audits = await c.fx.db.auditLog.findMany({
      where: { entity: 'charge', entityId: id, action: 'CHARGE_PLAN_SET' },
    });
    expect(audits).toHaveLength(2);
  });

  it('rejects plans that do not add up, are out of range or on a closed charge', async () => {
    const s = await student();
    const id = (await charge(c.api, 'site', { studentId: s.id })).body.id as string;
    const put = (who: string, body: unknown) =>
      c.api.call(who, 'put', `/charges/${id}/installments`).send(body as object);
    const part = (amount: string, days: number) => ({ amount, dueDate: addDaysIso(today, days) });

    const short = await put('site', { parts: [part('50.00', 0), part('40.00', 15)] });
    expect([short.status, short.body.code]).toEqual([409, 'INSTALLMENTS_INVALID']);
    const early = await put('site', { parts: [part('50.00', -1), part('50.00', 15)] });
    expect([early.status, early.body.code]).toEqual([409, 'INSTALLMENTS_INVALID']);
    const far = await put('site', { parts: [part('50.00', 0), part('50.00', 61)] });
    expect([far.status, far.body.code]).toEqual([409, 'INSTALLMENTS_INVALID']);
    expect((await put('site', { parts: [part('50.00', 15), part('50.00', 0)] })).status).toBe(400);
    expect((await put('site', { parts: [part('100.00', 0)] })).status).toBe(400);
    const seven = Array.from({ length: 7 }, (_, i) => part(i === 0 ? '40.00' : '10.00', i));
    expect((await put('site', { parts: seven })).status).toBe(400);
    expect((await put('site', { parts: [part('50', 0), part('50.005', 15)] })).status).toBe(400);

    const ok = { parts: [part('50.00', 0), part('50.00', 15)] };
    expect((await put('other', ok)).status).toBe(404);
    const general = await put('general', ok);
    expect([general.status, general.body.code]).toEqual([403, 'READ_ONLY_ROLE']);

    expect((await pay(s.id, '100.00')).status).toBe(201);
    const closed = await put('site', ok);
    expect([closed.status, closed.body.code]).toEqual([409, 'CHARGE_NOT_OPEN']);
  });

  it('database: a plan is checked at commit (one part, or parts that do not add up, never stay)', async () => {
    const s = await student();
    const id = (await charge(c.api, 'site', { studentId: s.id })).body.id as string;
    await expect(
      c.fx.db.chargeInstallment.create({
        data: {
          chargeId: id,
          number: 1,
          amount: '100.00',
          dueDate: new Date(`${today}T00:00:00Z`),
        },
      }),
    ).rejects.toThrow();
    await expect(
      c.fx.db.chargeInstallment.createMany({
        data: [
          { chargeId: id, number: 1, amount: '60.00', dueDate: new Date(`${today}T00:00:00Z`) },
          { chargeId: id, number: 2, amount: '60.00', dueDate: new Date(`${in15}T00:00:00Z`) },
        ],
      }),
    ).rejects.toThrow();
    expect(await c.fx.db.chargeInstallment.count({ where: { chargeId: id } })).toBe(0);
  });
});
