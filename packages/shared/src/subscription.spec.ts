import { describe, expect, it } from 'vitest';
import {
  computeSubscriptionState,
  daysBetween,
  isAtLimit,
  isNearLimit,
  PLAN_CATALOG,
  planEntry,
  salesContact,
  studentLimitOf,
  TRIAL_PLAN,
  TRIAL_STUDENT_LIMIT,
  UNPAID_TRIAL_DELETE_DAYS,
  unpaidTrialDeletionDate,
  unpaidTrialPowerOffDate,
} from './subscription.js';

const base = { trialStartedOn: '2026-11-01', license: null, legalDeadline: null };
const lic = { paidUntil: '2026-12-15', graceDays: 7 };

describe('subscription state (business dates, America/Lima)', () => {
  it('trial: 7 days inclusive, then suspended (TRIAL_ENDED)', () => {
    expect(computeSubscriptionState({ ...base, today: '2026-11-01' }).state).toBe('TRIAL');
    expect(computeSubscriptionState({ ...base, today: '2026-11-08' })).toEqual({
      state: 'TRIAL',
      reason: null,
      accessUntil: '2026-11-08',
    });
    expect(computeSubscriptionState({ ...base, today: '2026-11-09' })).toEqual({
      state: 'SUSPENDED',
      reason: 'TRIAL_ENDED',
      accessUntil: '2026-11-08',
    });
  });

  it('license: ACTIVE until paidUntil, GRACE for graceDays, then SUSPENDED (PAYMENT)', () => {
    const at = (today: string) => computeSubscriptionState({ ...base, license: lic, today });
    expect(at('2026-12-15').state).toBe('ACTIVE');
    expect(at('2026-12-16').state).toBe('GRACE');
    expect(at('2026-12-22')).toEqual({ state: 'GRACE', reason: null, accessUntil: '2026-12-22' });
    expect(at('2026-12-23')).toEqual({
      state: 'SUSPENDED',
      reason: 'PAYMENT',
      accessUntil: '2026-12-22',
    });
    // a license ends the trial even long after it expired
    expect(at('2026-11-30').state).toBe('ACTIVE');
  });

  it('grace 0 suspends the day after paidUntil', () => {
    const s = computeSubscriptionState({
      ...base,
      license: { paidUntil: '2026-12-15', graceDays: 0 },
      today: '2026-12-16',
    });
    expect(s.state).toBe('SUSPENDED');
  });

  it('pending legal documents suspend after their deadline (also in GRACE)', () => {
    const s = (today: string) =>
      computeSubscriptionState({ ...base, license: lic, legalDeadline: '2026-12-10', today });
    expect(s('2026-12-10').state).toBe('ACTIVE');
    expect(s('2026-12-11')).toEqual({
      state: 'SUSPENDED',
      reason: 'LEGAL_ACCEPTANCE',
      accessUntil: '2026-12-10',
    });
    expect(s('2026-12-30').reason).toBe('PAYMENT');
  });

  it('daysBetween counts calendar days in both directions', () => {
    expect(daysBetween('2026-11-22', '2026-11-27')).toBe(5);
    expect(daysBetween('2026-11-22', '2026-11-20')).toBe(-2);
    expect(daysBetween('2027-02-27', '2027-03-01')).toBe(2);
  });
});

describe('student limit', () => {
  it('near limit from 90 %, at limit at 100 %, never without limit', () => {
    expect(isNearLimit(71, 80)).toBe(false);
    expect(isNearLimit(72, 80)).toBe(true);
    expect(isAtLimit(79, 80)).toBe(false);
    expect(isAtLimit(80, 80)).toBe(true);
    expect(isAtLimit(81, 80)).toBe(true);
    expect([isNearLimit(5000, null), isAtLimit(5000, null)]).toEqual([false, false]);
  });

  it('catalog: decision 34 (annual = 10 months)', () => {
    expect(PLAN_CATALOG.map((p) => [p.plan, p.studentLimit, p.monthlyPrice])).toEqual([
      ['BASIC', 80, '79.00'],
      ['STANDARD', 250, '129.00'],
      ['MULTISITE', null, '199.00'],
    ]);
    for (const p of PLAN_CATALOG) {
      expect(Number(p.annualPrice)).toBe(Number(p.monthlyPrice) * 10);
    }
  });

  it('B24: the free trial has the Básico limit (80 students)', () => {
    expect(TRIAL_PLAN).toBe('BASIC');
    expect(TRIAL_STUDENT_LIMIT).toBe(planEntry('BASIC').studentLimit);
    expect(TRIAL_STUDENT_LIMIT).toBe(80);
  });

  it('F29: an unpaid trial is deleted 15 days after the suspension (day 22)', () => {
    expect(UNPAID_TRIAL_DELETE_DAYS).toBe(15);
    // trial started 2026-11-01 → last day 2026-11-08, suspended 11-09, deleted 11-24
    expect(unpaidTrialDeletionDate('2026-11-08')).toBe('2026-11-24');
    // B29: powered off on the suspension day, the day after the last day of the trial.
    expect(unpaidTrialPowerOffDate('2026-11-08')).toBe('2026-11-09');
    expect(unpaidTrialPowerOffDate('2026-12-31')).toBe('2027-01-01');
    expect(unpaidTrialDeletionDate('2026-12-25')).toBe('2027-01-10');
  });

  it('B24: the limit in force is the license one (null = Ilimitado), else the trial one', () => {
    expect(studentLimitOf(null)).toBe(TRIAL_STUDENT_LIMIT);
    expect(studentLimitOf({ studentLimit: 250 })).toBe(250);
    expect(studentLimitOf({ studentLimit: null })).toBeNull();
    // a license with a smaller limit than the trial still wins
    expect(studentLimitOf({ studentLimit: 10 })).toBe(10);
    expect(studentLimitOf(null, null)).toBeNull();
    expect(isNearLimit(72, studentLimitOf(null))).toBe(true);
    expect(isAtLimit(80, studentLimitOf(null))).toBe(true);
  });

  it('sales contact: prefilled WhatsApp and mailto links', () => {
    const c = salesContact('51916501927', 'contacto@acadexy.app', 'Academia & Co', 'demo-1');
    expect(c.whatsappUrl).toBe(
      'https://wa.me/51916501927?text=Hola%2C%20quiero%20mejorar%20el%20plan%20de%20Academia%20%26%20Co%20(instalaci%C3%B3n%20demo-1).',
    );
    expect(
      c.mailtoUrl?.startsWith('mailto:contacto@acadexy.app?subject=Mejorar%20plan&body='),
    ).toBe(true);
    expect(salesContact(null, null, 'A', 'b')).toMatchObject({
      whatsappUrl: null,
      mailtoUrl: null,
    });
  });
});
