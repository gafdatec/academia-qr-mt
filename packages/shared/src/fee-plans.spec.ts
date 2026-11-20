import { describe, expect, it } from 'vitest';
import { billingRuleErrors, FeePlanCreateSchema, FeePlanUpdateSchema } from './fee-plans.js';

describe('FeePlanCreateSchema', () => {
  it('defaults to ENROLLMENT_CYCLE (monthly, B10: no cycle days) and normalizes the amount', () => {
    const p = FeePlanCreateSchema.parse({ name: 'Mensualidad', amount: '120' });
    expect(p).toMatchObject({
      billingMode: 'ENROLLMENT_CYCLE',
      cycleDays: null,
      dueDay: null,
      sessionsPerCycle: null,
      amount: '120.00',
    });
  });

  it('CALENDAR_MONTH needs dueDay and no cycleDays', () => {
    expect(
      FeePlanCreateSchema.safeParse({ name: 'Mes', amount: '100', billingMode: 'CALENDAR_MONTH' })
        .success,
    ).toBe(false);
    const ok = FeePlanCreateSchema.parse({
      name: 'Mes',
      amount: '100',
      billingMode: 'CALENDAR_MONTH',
      dueDay: 5,
    });
    expect(ok.cycleDays).toBeNull();
    expect(
      FeePlanCreateSchema.safeParse({
        name: 'Mes',
        amount: '100',
        billingMode: 'CALENDAR_MONTH',
        dueDay: 5,
        cycleDays: 30,
      }).success,
    ).toBe(false);
    expect(
      FeePlanCreateSchema.safeParse({
        name: 'Mes',
        amount: '100',
        billingMode: 'CALENDAR_MONTH',
        dueDay: 29,
      }).success,
    ).toBe(false);
  });

  it('SESSION_PACKAGE needs sessionsPerCycle; dueDay only for CALENDAR_MONTH', () => {
    expect(
      FeePlanCreateSchema.safeParse({ name: 'Paq', amount: '100', billingMode: 'SESSION_PACKAGE' })
        .success,
    ).toBe(false);
    expect(
      FeePlanCreateSchema.safeParse({
        name: 'Paq',
        amount: '100',
        billingMode: 'SESSION_PACKAGE',
        sessionsPerCycle: 12,
      }).success,
    ).toBe(true);
    expect(FeePlanCreateSchema.safeParse({ name: 'Ciclo', amount: '100', dueDay: 5 }).success).toBe(
      false,
    );
  });

  it('rejects float amounts and unknown keys', () => {
    expect(FeePlanCreateSchema.safeParse({ name: 'X1', amount: 120 }).success).toBe(false);
    expect(
      FeePlanCreateSchema.safeParse({ name: 'X1', amount: '120', currency: 'USD' }).success,
    ).toBe(false);
  });
});

describe('billingRuleErrors / FeePlanUpdateSchema', () => {
  it('reports every incoherent field', () => {
    expect(
      billingRuleErrors({
        billingMode: 'ENROLLMENT_CYCLE',
        dueDay: 5,
        cycleDays: 30,
        sessionsPerCycle: null,
      }).map((e) => e.path),
    ).toEqual(['dueDay', 'cycleDays']);
    expect(
      billingRuleErrors({
        billingMode: 'SESSION_PACKAGE',
        dueDay: null,
        cycleDays: 45,
        sessionsPerCycle: 12,
      }),
    ).toEqual([]);
  });

  it('update is partial and non-empty', () => {
    expect(FeePlanUpdateSchema.safeParse({}).success).toBe(false);
    expect(FeePlanUpdateSchema.parse({ amount: '95.5', isActive: false })).toEqual({
      amount: '95.50',
      isActive: false,
    });
  });
});
