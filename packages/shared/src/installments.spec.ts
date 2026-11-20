import { describe, expect, it } from 'vitest';
import {
  InstallmentPlanSchema,
  installmentStates,
  nextDueOf,
  overdueCentsOf,
  type PlanPart,
} from './installments.js';
import { LeaveCreateSchema, leaveDays, leaveState } from './leaves.js';
import { can, READ_ONLY_ROLES } from './permissions.js';

const PARTS: PlanPart[] = [
  { amountCents: 5000, dueDate: '2026-11-01' },
  { amountCents: 3000, dueDate: '2026-11-16' },
  { amountCents: 2000, dueDate: '2026-12-01' },
];

describe('payment plans (B13) — same rule as the SQL functions', () => {
  it('without a plan the whole balance is due on the due date', () => {
    expect(overdueCentsOf(10000, 0, '2026-11-01', [], '2026-11-01')).toBe(0);
    expect(overdueCentsOf(10000, 4000, '2026-11-01', [], '2026-11-02')).toBe(6000);
    expect(nextDueOf(10000, 4000, '2026-11-01', [])).toBe('2026-11-01');
    expect(nextDueOf(10000, 10000, '2026-11-01', [])).toBeNull();
  });

  it('payments fill the parts in order; only parts before the cut-off are overdue', () => {
    expect(overdueCentsOf(10000, 0, '2026-11-01', PARTS, '2026-11-02')).toBe(5000);
    expect(overdueCentsOf(10000, 5000, '2026-11-01', PARTS, '2026-11-16')).toBe(0);
    expect(overdueCentsOf(10000, 5000, '2026-11-01', PARTS, '2026-11-17')).toBe(3000);
    expect(overdueCentsOf(10000, 6000, '2026-11-01', PARTS, '2026-11-17')).toBe(2000);
    expect(overdueCentsOf(10000, 8000, '2026-11-01', PARTS, '2026-12-02')).toBe(2000);
    expect(nextDueOf(10000, 5000, '2026-11-01', PARTS)).toBe('2026-11-16');
    expect(nextDueOf(10000, 8000, '2026-11-01', PARTS)).toBe('2026-12-01');
    expect(nextDueOf(10000, 10000, '2026-11-01', PARTS)).toBeNull();
  });

  it('states of each part', () => {
    expect(installmentStates(PARTS, 6000, '2026-11-10').map((p) => [p.paid, p.status])).toEqual([
      ['50.00', 'PAID'],
      ['10.00', 'PARTIAL'],
      ['0.00', 'PENDING'],
    ]);
    expect(installmentStates(PARTS, 6000, '2026-11-17')[1]?.status).toBe('OVERDUE');
    expect(installmentStates([], 0, '2026-11-17')).toEqual([]);
  });

  it('schema: 2-6 parts, positive money, ascending dates', () => {
    const part = (amount: string, dueDate: string) => ({ amount, dueDate });
    const ok = { parts: [part('50.00', '2026-11-01'), part('50', '2026-11-16')] };
    expect(InstallmentPlanSchema.safeParse(ok).success).toBe(true);
    expect(InstallmentPlanSchema.safeParse({ parts: [part('100.00', '2026-11-01')] }).success).toBe(
      false,
    );
    expect(
      InstallmentPlanSchema.safeParse({
        parts: [part('50.00', '2026-11-16'), part('50.00', '2026-11-16')],
      }).success,
    ).toBe(false);
    expect(
      InstallmentPlanSchema.safeParse({
        parts: [part('0.00', '2026-11-01'), part('100.00', '2026-11-16')],
      }).success,
    ).toBe(false);
    expect(InstallmentPlanSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
});

describe('leaves (B13)', () => {
  it('inclusive days and state by date', () => {
    expect(leaveDays('2026-11-10', '2026-11-10')).toBe(1);
    expect(leaveDays('2026-11-10', '2026-11-16')).toBe(7);
    expect(leaveDays('2026-02-27', '2026-03-02')).toBe(4);
    const leave = { startDate: '2026-11-10', endDate: '2026-11-16', cancelled: false };
    expect(leaveState(leave, '2026-11-09')).toBe('SCHEDULED');
    expect(leaveState(leave, '2026-11-16')).toBe('ACTIVE');
    expect(leaveState(leave, '2026-11-17')).toBe('FINISHED');
    expect(leaveState({ ...leave, cancelled: true }, '2026-11-12')).toBe('CANCELLED');
  });

  it('schema: the end is never before the start', () => {
    const body = { startDate: '2026-11-10', endDate: '2026-11-09', reason: 'Lesión' };
    expect(LeaveCreateSchema.safeParse(body).success).toBe(false);
    expect(LeaveCreateSchema.safeParse({ ...body, endDate: '2026-11-10' }).success).toBe(true);
  });
});

describe('billing.remind (B13)', () => {
  it('is the only non-read action of the read-only role', () => {
    expect(can('GENERAL_ADMIN', 'billing', 'remind')).toBe(true);
    expect(can('SITE_ADMIN', 'billing', 'remind')).toBe(true);
    expect(can('GUARDIAN', 'billing', 'remind')).toBe(false);
    expect(can('STUDENT', 'billing', 'remind')).toBe(false);
    expect(READ_ONLY_ROLES).toEqual(['GENERAL_ADMIN']);
    expect(can('GENERAL_ADMIN', 'billing', 'write')).toBe(false);
  });
});
