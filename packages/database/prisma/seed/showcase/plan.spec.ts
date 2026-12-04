import { describe, expect, it } from 'vitest';
import { addDays } from '../dates.js';
import { planAttendance } from './attendance.js';
import { owedOn, planCycles } from './billing.js';
import { buildShowcasePlan, SHOWCASE_GROUPS, WITHDRAWN_COUNT } from './plan.js';
import { createRng } from './random.js';

const TODAY = '2026-12-04';
const NOW = new Date('2026-12-04T22:30:00.000Z'); // 17:30 in Lima

describe('B34 showcase plan', () => {
  const plan = buildShowcasePlan(TODAY);

  it('is deterministic for a date and changes with it', () => {
    expect(buildShowcasePlan(TODAY)).toEqual(plan);
    expect(buildShowcasePlan(addDays(TODAY, 1)).students[0]).not.toEqual(plan.students[0]);
  });

  it('fills every group, withdraws a few and stays under the Basic plan cap with the base seed', () => {
    const total = SHOWCASE_GROUPS.reduce((acc, g) => acc + g.size, 0);
    expect(plan.students).toHaveLength(total);
    const withdrawn = plan.students.filter((s) => s.endDate !== null);
    expect(withdrawn).toHaveLength(WITHDRAWN_COUNT);
    expect(plan.students.length - withdrawn.length + 5).toBeLessThanOrEqual(80);
    for (const s of withdrawn) expect(s.endDate && s.endDate < TODAY).toBe(true);
  });

  it('uses unique 8-digit DNIs and fictitious contacts', () => {
    const dnis = [...plan.students.map((s) => s.dni), ...plan.guardians.map((g) => g.dni)];
    expect(new Set(dnis).size).toBe(dnis.length);
    for (const d of dnis) expect(d).toMatch(/^\d{8}$/);
    for (const g of plan.guardians) expect(g.email).toMatch(/^[a-z]+\.[a-z]+\d+@example\.com$/);
    expect(plan.guardians.length).toBeLessThan(plan.students.length); // some siblings
  });

  it('spreads sign-ups over the year, more in recent months', () => {
    const starts = plan.students.map((s) => s.startDate);
    expect(starts.every((d) => d >= addDays(TODAY, -360) && d <= addDays(TODAY, -3))).toBe(true);
    const recent = starts.filter((d) => d > addDays(TODAY, -120)).length;
    expect(recent).toBeGreaterThan(starts.length / 3);
  });

  it('bills monthly up to 7 days ahead and keeps debtors owing', () => {
    const rng = createRng(1);
    for (const s of plan.students) {
      const cycles = planCycles(rng, s, TODAY);
      expect(cycles[0]?.paidOn).toBe(s.startDate);
      expect(cycles.every((c) => c.periodStart <= addDays(TODAY, 7))).toBe(true);
      expect(cycles.every((c) => c.paidOn === null || c.paidOn <= TODAY)).toBe(true);
      if (s.payer === 'debtor') expect(owedOn(cycles, addDays(TODAY, 1))).toBe(true);
      if (s.endDate) expect(cycles.every((c) => c.paidOn !== null)).toBe(true);
    }
    expect(plan.students.some((s) => s.payer === 'debtor')).toBe(true);
  });

  it('attends only scheduled, started classes inside the enrollment', () => {
    const rng = createRng(2);
    const s = plan.students.find((x) => x.endDate === null && x.startDate < addDays(TODAY, -60));
    if (!s) throw new Error('no long enrollment in the plan');
    const cycles = planCycles(rng, s, TODAY);
    const rows = planAttendance(rng, s, cycles, {
      today: TODAY,
      now: NOW,
      schedules: new Map([['FRIDAY', '16:00']]),
      cancelled: new Set([addDays(TODAY, -7)]),
      leave: { start: addDays(TODAY, -14), end: addDays(TODAY, -14) },
    });
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) {
      expect(r.weekday).toBe('FRIDAY');
      expect(r.sessionDate >= s.startDate && r.sessionDate <= TODAY).toBe(true);
      expect(r.checkedInAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      expect([addDays(TODAY, -7), addDays(TODAY, -14)]).not.toContain(r.sessionDate);
    }
  });
});
