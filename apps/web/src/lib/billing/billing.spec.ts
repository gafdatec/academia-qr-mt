import {
  ChargeListQuerySchema,
  ClassCancellationCreateSchema,
  ClassCancellationListQuerySchema,
  ManualChargeCreateSchema,
  PaymentCreateSchema,
  PaymentListQuerySchema,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { account, CHARGE_2_ID, CHARGE_ID, charge } from '@/test/billing-fixtures';
import { ENROLLMENT_ID, SLOT_MON, SLOT_WED, slot } from '@/test/catalog-fixtures';
import { STUDENT_ID } from '@/test/fixtures';
import { chargesListPath, paymentsListPath } from './billing-api';
import {
  cancellationFormSchema,
  chargeFormSchema,
  reasonFormSchema,
  slotsOn,
  toCancellationPayload,
  toChargePayload,
} from './billing-forms';
import { cancellationsListPath } from './cancellations-api';
import { chargeBadge, chargeTitle, receiptHref } from './labels';
import {
  advanceableEnrollments,
  earliestPaidOn,
  newPaymentFormValues,
  openCharges,
  paymentFormSchema,
  suggestedAmount,
  toPaymentPayload,
} from './payment-form';

const TODAY = '2026-11-09';
const queryOf = (path: string) => Object.fromEntries(new URL(path, 'http://x').searchParams);

describe('list paths match the B10 query schemas', () => {
  it('charges, payments and cancellations', () => {
    const c = chargesListPath({ status: 'OVERDUE', concept: 'UNIFORM', page: 2 });
    expect(c).toBe('/charges?page=2&pageSize=25&status=OVERDUE&concept=UNIFORM');
    expect(ChargeListQuerySchema.safeParse(queryOf(c)).success).toBe(true);
    expect(chargesListPath({ status: 'ALL', concept: 'ALL', page: 1 })).toBe(
      '/charges?page=1&pageSize=25&status=ALL',
    );
    const p = paymentsListPath({
      status: 'VALID',
      method: 'YAPE',
      from: '2026-11-01',
      to: TODAY,
      page: 1,
    });
    expect(PaymentListQuerySchema.safeParse(queryOf(p)).success).toBe(true);
    expect(paymentsListPath({ status: 'ALL', method: 'ALL', from: '', to: '', page: 1 })).toBe(
      '/payments?page=1&pageSize=25',
    );
    const k = cancellationsListPath({ groupId: STUDENT_ID, includeRevoked: true, page: 1 });
    expect(ClassCancellationListQuerySchema.safeParse(queryOf(k)).success).toBe(true);
    expect(receiptHref('a b')).toBe('/admin/pagos/recibo?id=a%20b');
  });
});

describe('labels', () => {
  it('marks open charges past due as Vencida and titles periods', () => {
    expect(chargeBadge(charge())).toEqual({ label: 'Vencida', tone: 'danger' });
    expect(chargeBadge(charge({ status: 'PARTIALLY_PAID' })).label).toBe('Vencida · pago parcial');
    expect(chargeBadge(charge({ overdue: false })).label).toBe('Por pagar');
    expect(chargeBadge(charge({ status: 'PAID', overdue: false })).tone).toBe('success');
    expect(chargeTitle(charge())).toBe('Mensualidad · 15/10/2026 al 14/11/2026');
    expect(
      chargeTitle(charge({ periodStart: null, periodEnd: null, description: 'Uniforme' })),
    ).toBe('Uniforme');
  });
});

describe('payment form', () => {
  const schema = paymentFormSchema(TODAY);
  const base = { ...newPaymentFormValues(TODAY), amount: '150,5', method: 'YAPE' as const };

  it('AUTO today: amount as a string, no paidAt, valid for the API', () => {
    const data = schema.parse({ ...base, operationNumber: ' 0098 ' });
    const body = toPaymentPayload(STUDENT_ID, data, uuidv7(), TODAY);
    expect(body).toMatchObject({
      studentId: STUDENT_ID,
      amount: '150.5',
      method: 'YAPE',
      operationNumber: '0098',
    });
    expect(body).not.toHaveProperty('paidAt');
    expect(body).not.toHaveProperty('chargeIds');
    expect(PaymentCreateSchema.safeParse(body).success).toBe(true);
  });

  it('CHARGES and a past date (noon Lima); needs at least one charge', () => {
    expect(schema.safeParse({ ...base, allocation: 'CHARGES' }).success).toBe(false);
    const data = schema.parse({
      ...base,
      allocation: 'CHARGES',
      chargeIds: [CHARGE_ID],
      paidOn: '2026-11-02',
    });
    const body = toPaymentPayload(STUDENT_ID, data, uuidv7(), TODAY);
    expect(body.chargeIds).toEqual([CHARGE_ID]);
    expect(body.paidAt).toBe('2026-11-02T17:00:00.000Z');
    expect(PaymentCreateSchema.safeParse(body).success).toBe(true);
  });

  it('ADVANCE sends enrollmentId + advancePeriods together (1–12)', () => {
    expect(schema.safeParse({ ...base, allocation: 'ADVANCE', advancePeriods: '3' }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({
        ...base,
        allocation: 'ADVANCE',
        enrollmentId: ENROLLMENT_ID,
        advancePeriods: '13',
      }).success,
    ).toBe(false);
    const data = schema.parse({
      ...base,
      allocation: 'ADVANCE',
      enrollmentId: ENROLLMENT_ID,
      advancePeriods: '3',
    });
    const body = toPaymentPayload(STUDENT_ID, data, uuidv7(), TODAY);
    expect(body).toMatchObject({ enrollmentId: ENROLLMENT_ID, advancePeriods: 3 });
    expect(PaymentCreateSchema.safeParse(body).success).toBe(true);
  });

  it('refuses future dates, dates out of the 60-day window and bad amounts', () => {
    expect(schema.safeParse({ ...base, paidOn: '2026-11-10' }).success).toBe(false);
    expect(earliestPaidOn(TODAY)).toBe('2026-09-11');
    expect(schema.safeParse({ ...base, paidOn: '2026-09-10' }).success).toBe(false);
    expect(schema.safeParse({ ...base, paidOn: '2026-09-11' }).success).toBe(true);
    expect(schema.safeParse({ ...base, amount: '0' }).success).toBe(false);
    expect(schema.safeParse({ ...base, amount: '12.345' }).success).toBe(false);
  });

  it('suggests what is owed for each allocation (integer cents)', () => {
    const a = account();
    expect(openCharges(a).map((c) => c.id)).toEqual([CHARGE_ID, CHARGE_2_ID]);
    expect(suggestedAmount(a, 'AUTO', [], '', '1')).toBe('300.00');
    expect(suggestedAmount(a, 'CHARGES', [CHARGE_2_ID], '', '1')).toBe('150.00');
    expect(suggestedAmount(a, 'ADVANCE', [], ENROLLMENT_ID, '3')).toBe('450.00');
    expect(suggestedAmount({ ...a, creditBalance: '300.00' }, 'AUTO', [], '', '1')).toBeNull();
    expect(advanceableEnrollments(a)).toHaveLength(1);
    const [first] = a.enrollments;
    if (!first) throw new Error('fixture');
    expect(advanceableEnrollments({ enrollments: [{ ...first, status: 'PAUSED' }] })).toHaveLength(
      0,
    );
  });
});

describe('charge, reason and cancellation forms', () => {
  it('manual charge payload is valid for the API; due at most 366 days ahead', () => {
    const schema = chargeFormSchema(TODAY);
    const data = schema.parse({
      concept: 'UNIFORM',
      description: ' Uniforme  talla 10 ',
      amount: '85',
      dueDate: TODAY,
    });
    const body = toChargePayload(STUDENT_ID, data);
    expect(body.description).toBe('Uniforme talla 10');
    expect(ManualChargeCreateSchema.safeParse(body).success).toBe(true);
    expect(schema.safeParse({ ...data, amount: '85', dueDate: '2027-11-11' }).success).toBe(false);
  });

  it('reason: 3 to 300 characters', () => {
    expect(reasonFormSchema.safeParse({ reason: 'ok' }).success).toBe(false);
    expect(reasonFormSchema.parse({ reason: '  Yape  rechazado ' }).reason).toBe('Yape rechazado');
  });

  it('cancellation: −30…+60 days, whole day → null slot, valid for the API', () => {
    const schema = cancellationFormSchema(TODAY);
    const ok = {
      groupId: STUDENT_ID,
      sessionDate: TODAY,
      groupScheduleId: '',
      reason: 'Lluvia intensa',
    };
    const body = toCancellationPayload(schema.parse(ok));
    expect(body.groupScheduleId).toBeNull();
    expect(ClassCancellationCreateSchema.safeParse(body).success).toBe(true);
    expect(
      toCancellationPayload(schema.parse({ ...ok, groupScheduleId: SLOT_MON })).groupScheduleId,
    ).toBe(SLOT_MON);
    expect(schema.safeParse({ ...ok, sessionDate: '2026-10-09' }).success).toBe(false);
    expect(schema.safeParse({ ...ok, sessionDate: '2027-01-09' }).success).toBe(false);
  });

  it('slotsOn keeps the slots of that weekday, in order', () => {
    const schedules = [slot(), slot({ id: SLOT_WED, weekday: 'WEDNESDAY' })];
    expect(slotsOn(schedules, '2026-11-09').map((s) => s.id)).toEqual([SLOT_MON]);
    expect(slotsOn(schedules, '2026-11-10')).toEqual([]);
    expect(slotsOn(schedules, '2026-11')).toEqual([]);
  });
});
