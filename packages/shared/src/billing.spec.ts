import { describe, expect, it } from 'vitest';
import {
  addMonthsClamped,
  calendarPeriod,
  chargeStatusOf,
  discountCents,
  isOverdue,
  monthlyPeriod,
  PaymentCreateSchema,
  periodOf,
} from './billing.js';
import { ClassCancellationCreateSchema } from './class-cancellations.js';
import { OfflineCommandSchema } from './offline.js';

const ID = '0195f0a0-0000-7000-8000-000000000001';
const REF = '0195f0a0-0000-7000-8000-0000000000aa';

describe('addMonthsClamped (client rule: same day every month)', () => {
  it('15/11 → 15/12 → 15/01', () => {
    expect(addMonthsClamped('2026-11-15', 1)).toBe('2026-12-15');
    expect(addMonthsClamped('2026-11-15', 2)).toBe('2027-01-15');
  });

  it('end of month: clamps but keeps the anchor day (31/01 → 28/02 → 31/03)', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-01-31', 3)).toBe('2026-04-30');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29'); // leap year
    expect(addMonthsClamped('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('month 0 is the anchor; years roll over', () => {
    expect(addMonthsClamped('2026-12-05', 0)).toBe('2026-12-05');
    expect(addMonthsClamped('2026-12-05', 13)).toBe('2028-01-05');
  });
});

describe('monthlyPeriod / calendarPeriod / periodOf', () => {
  it('ENROLLMENT_CYCLE: period k = [anchor+k, anchor+k+1) due on its first day', () => {
    expect(monthlyPeriod('2026-11-15', 0)).toEqual({
      index: 0,
      start: '2026-11-15',
      end: '2026-12-14',
      dueDate: '2026-11-15',
    });
    expect(monthlyPeriod('2026-01-31', 1)).toEqual({
      index: 1,
      start: '2026-02-28',
      end: '2026-03-30',
      dueDate: '2026-02-28',
    });
  });

  it('CALENDAR_MONTH: first period starts on the anchor; due day never before the start', () => {
    expect(calendarPeriod('2026-11-20', 0, 5)).toEqual({
      index: 0,
      start: '2026-11-20',
      end: '2026-11-30',
      dueDate: '2026-11-20',
    });
    expect(calendarPeriod('2026-11-20', 1, 5)).toEqual({
      index: 1,
      start: '2026-12-01',
      end: '2026-12-31',
      dueDate: '2026-12-05',
    });
    expect(calendarPeriod('2026-11-02', 0, 5).dueDate).toBe('2026-11-05');
  });

  it('SESSION_PACKAGE has no automatic billing', () => {
    expect(periodOf({ billingMode: 'SESSION_PACKAGE', dueDay: null }, '2026-11-01', 0)).toBeNull();
    expect(
      periodOf({ billingMode: 'ENROLLMENT_CYCLE', dueDay: null }, '2026-11-01', 1)?.start,
    ).toBe('2026-12-01');
  });
});

describe('discounts, status and overdue', () => {
  it('percent rounds half up; amounts never exceed the base', () => {
    expect(discountCents(17_000, { amountCents: 0, percent: 20 })).toBe(3_400);
    expect(discountCents(17_000, { amountCents: 0, percent: 50 })).toBe(8_500);
    expect(discountCents(9_999, { amountCents: 0, percent: 50 })).toBe(5_000); // 49.995 → 50.00
    expect(discountCents(17_000, { amountCents: 4_000, percent: 0 })).toBe(4_000);
    expect(discountCents(17_000, { amountCents: 20_000, percent: 0 })).toBe(17_000);
    expect(discountCents(17_000, { amountCents: 0, percent: 100 })).toBe(17_000);
  });

  it('status from net and paid cents', () => {
    expect(chargeStatusOf(17_000, 0)).toBe('PENDING');
    expect(chargeStatusOf(17_000, 5_000)).toBe('PARTIALLY_PAID');
    expect(chargeStatusOf(17_000, 17_000)).toBe('PAID');
  });

  it('overdue = due date + grace before today (due today is not overdue)', () => {
    expect(isOverdue('2026-12-15', '2026-12-15', 0)).toBe(false);
    expect(isOverdue('2026-12-15', '2026-12-16', 0)).toBe(true);
    expect(isOverdue('2026-12-15', '2026-12-17', 2)).toBe(false);
    expect(isOverdue('2026-12-15', '2026-12-18', 2)).toBe(true);
  });
});

describe('PaymentCreateSchema', () => {
  const base = { studentId: ID, amount: '170', method: 'YAPE', clientRef: REF };

  it('normalizes money and needs a UUID v7 clientRef', () => {
    expect(PaymentCreateSchema.parse(base).amount).toBe('170.00');
    expect(PaymentCreateSchema.safeParse({ ...base, amount: 170 }).success).toBe(false);
    expect(PaymentCreateSchema.safeParse({ ...base, amount: '0' }).success).toBe(false);
    expect(
      PaymentCreateSchema.safeParse({
        ...base,
        clientRef: '6f1d2f9e-1c2b-4d3e-8f4a-5b6c7d8e9f00',
      }).success,
    ).toBe(false);
  });

  it('advancePeriods goes with enrollmentId (1–12); charges are not repeated', () => {
    expect(PaymentCreateSchema.safeParse({ ...base, advancePeriods: 2 }).success).toBe(false);
    expect(
      PaymentCreateSchema.safeParse({ ...base, advancePeriods: 2, enrollmentId: ID }).success,
    ).toBe(true);
    expect(
      PaymentCreateSchema.safeParse({ ...base, advancePeriods: 13, enrollmentId: ID }).success,
    ).toBe(false);
    expect(PaymentCreateSchema.safeParse({ ...base, chargeIds: [ID, ID] }).success).toBe(false);
  });
});

describe('offline PAYMENT command and class cancellations', () => {
  it('PAYMENT carries a provisional receipt number', () => {
    const cmd = {
      type: 'PAYMENT',
      clientRef: REF,
      capturedAt: '2026-11-09T15:00:00-05:00',
      payload: { studentId: ID, amount: '50', method: 'CASH', provisionalNumber: 'P-7F3A-0004' },
    };
    expect(OfflineCommandSchema.safeParse(cmd).success).toBe(true);
    expect(
      OfflineCommandSchema.safeParse({
        ...cmd,
        payload: { ...cmd.payload, provisionalNumber: 'LIM-01-000001' },
      }).success,
    ).toBe(false);
    expect(
      OfflineCommandSchema.safeParse({ ...cmd, payload: { ...cmd.payload, chargeIds: [ID] } })
        .success,
    ).toBe(false);
  });

  it('a cancellation needs a reason; the slot is optional', () => {
    const ok = { groupId: ID, sessionDate: '2026-11-10', reason: 'Lluvia intensa' };
    expect(ClassCancellationCreateSchema.safeParse(ok).success).toBe(true);
    expect(ClassCancellationCreateSchema.safeParse({ ...ok, reason: 'x' }).success).toBe(false);
  });
});
