import { addDaysIso, LeaveCreateSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import {
  daysLabel,
  endEarlySchema,
  isOpenLeave,
  leaveBadge,
  leaveFormSchema,
  leavePreview,
  leaveStartBounds,
  toLeavePayload,
} from './leave-form';

const TODAY = '2026-11-17';
const monthly = {
  status: 'ACTIVE' as const,
  feePlan: {
    id: 'p',
    name: 'Mensualidad',
    amount: '120.00',
    currency: 'PEN' as const,
    billingMode: 'ENROLLMENT_CYCLE' as const,
  },
  nextPeriodStart: '2026-12-15',
};

describe('F15 leave (descanso) helpers', () => {
  it('first day: today − 30 … today + 60, never before the enrollment', () => {
    expect(leaveStartBounds({ startDate: '2026-03-15' }, TODAY)).toEqual({
      min: '2026-10-18',
      max: '2027-01-16',
    });
    expect(leaveStartBounds({ startDate: '2026-11-10' }, TODAY).min).toBe('2026-11-10');
  });

  it('validates like the API (≤ 90 days, end ≥ start, reason) and builds its body', () => {
    const schema = leaveFormSchema({ startDate: '2026-03-15' }, TODAY);
    const ok = schema.parse({ startDate: TODAY, endDate: '2026-11-30', reason: ' Esguince ' });
    expect(LeaveCreateSchema.safeParse(toLeavePayload(ok)).success).toBe(true);
    expect(toLeavePayload(ok)).toEqual({
      startDate: TODAY,
      endDate: '2026-11-30',
      reason: 'Esguince',
    });
    const long = schema.safeParse({
      startDate: TODAY,
      endDate: addDaysIso(TODAY, 90),
      reason: 'Lesión',
    });
    expect(long.error?.issues[0]?.message).toBe('Un descanso dura como máximo 90 días.');
    const back = schema.safeParse({
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      reason: 'Lesión',
    });
    expect(back.error?.issues[0]?.message).toMatch(/No puede empezar antes del 18\/10\/2026/);
    const reversed = schema.safeParse({
      startDate: TODAY,
      endDate: '2026-11-16',
      reason: 'Lesión',
    });
    expect(reversed.error?.issues[0]?.path).toEqual(['endDate']);
  });

  it('preview: monthly plans move the next due date the same days; other plans do not', () => {
    expect(leavePreview(monthly, TODAY, '2026-11-30')).toEqual({
      kind: 'shift',
      days: 14,
      nextFrom: '2026-12-15',
      nextTo: '2026-12-29',
    });
    // A leave after the next period start only lengthens that period.
    expect(leavePreview(monthly, '2026-12-20', '2026-12-25')).toMatchObject({
      kind: 'shift',
      nextFrom: null,
    });
    expect(
      leavePreview(
        { ...monthly, feePlan: { ...monthly.feePlan, billingMode: 'CALENDAR_MONTH' } },
        TODAY,
        '2026-11-20',
      ),
    ).toEqual({ kind: 'no-shift', days: 4 });
    expect(leavePreview({ ...monthly, feePlan: null }, TODAY, TODAY)).toEqual({
      kind: 'no-shift',
      days: 1,
    });
    expect(leavePreview(monthly, TODAY, '2026-11-01')).toBeNull();
  });

  it('labels: in force vs ahead, finished ones disappear', () => {
    expect(leaveBadge({ startDate: '2026-11-10', endDate: '2026-11-30' }, TODAY)).toBe(
      'En descanso hasta el 30/11/2026',
    );
    expect(leaveBadge({ startDate: '2026-11-20', endDate: '2026-11-30' }, TODAY)).toBe(
      'Descanso del 20/11/2026 al 30/11/2026',
    );
    expect(leaveBadge({ startDate: '2026-11-01', endDate: '2026-11-16' }, TODAY)).toBeNull();
    expect(leaveBadge(null, TODAY)).toBeNull();
    expect([daysLabel(1), daysLabel(14)]).toEqual(['1 día', '14 días']);
    expect(
      ['SCHEDULED', 'ACTIVE', 'FINISHED', 'CANCELLED'].map((state) =>
        isOpenLeave({ state: state as never }),
      ),
    ).toEqual([true, true, false, false]);
  });

  it('"Terminar antes": last day from the start to the day before the current end', () => {
    const schema = endEarlySchema({ startDate: '2026-11-10', endDate: '2026-11-30' });
    expect(schema.safeParse({ lastDay: '2026-11-20' }).success).toBe(true);
    expect(schema.safeParse({ lastDay: '2026-11-30' }).success).toBe(false);
    expect(schema.safeParse({ lastDay: '2026-11-09' }).success).toBe(false);
  });
});
