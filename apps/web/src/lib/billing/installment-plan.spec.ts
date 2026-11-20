import { describe, expect, it } from 'vitest';
import {
  checkPlanDraft,
  needsPlanPrompt,
  newPlanDraft,
  type PlanContext,
  paidPerPart,
  planBounds,
  presetParts,
  presetsFor,
  splitCents,
} from './installment-plan';

const TODAY = '2026-11-17';
const fresh: PlanContext = { netCents: 10_000, paidCents: 0, dueDate: TODAY, today: TODAY };
const partly: PlanContext = {
  netCents: 12_000,
  paidCents: 5_000,
  dueDate: '2026-11-05',
  today: TODAY,
};

describe('F15 payment plan (pago a cuenta) helpers', () => {
  it('bounds: first part on the due date, last within 60 days of the later of due and today', () => {
    expect(planBounds(partly)).toEqual({ first: '2026-11-05', last: '2027-01-16' });
    expect(planBounds({ dueDate: '2026-12-01', today: TODAY })).toEqual({
      first: '2026-12-01',
      last: '2027-01-30',
    });
  });

  it('splits cents with the leftover on the first part', () => {
    expect(splitCents(10_000, 3)).toEqual([3_334, 3_333, 3_333]);
    expect(splitCents(7_001, 2)).toEqual([3_501, 3_500]);
  });

  it('shortcuts: "the rest" when money was paid, halves and thirds otherwise', () => {
    expect(presetsFor(partly).map((p) => p.value)).toEqual(['REST_ONE', 'REST_TWO', 'CUSTOM']);
    expect(presetsFor(fresh).map((p) => p.value)).toEqual(['HALF', 'THIRDS', 'CUSTOM']);
    expect(presetParts('REST_ONE', partly)).toEqual([
      { amount: '50.00', dueDate: '2026-11-05' },
      { amount: '70.00', dueDate: '2026-12-02' },
    ]);
    expect(presetParts('REST_TWO', partly)).toEqual([
      { amount: '50.00', dueDate: '2026-11-05' },
      { amount: '35.00', dueDate: '2026-12-02' },
      { amount: '35.00', dueDate: '2026-12-17' },
    ]);
    expect(presetParts('HALF', fresh)).toEqual([
      { amount: '50.00', dueDate: TODAY },
      { amount: '50.00', dueDate: '2026-12-02' },
    ]);
    expect(presetParts('THIRDS', fresh).map((p) => p.amount)).toEqual(['33.34', '33.33', '33.33']);
    expect(newPlanDraft(partly).preset).toBe('REST_ONE');
    expect(newPlanDraft(fresh).preset).toBe('HALF');
  });

  it('every shortcut passes the API rules', () => {
    for (const ctx of [partly, fresh]) {
      for (const preset of presetsFor(ctx)) {
        const check = checkPlanDraft(
          { preset: preset.value, parts: presetParts(preset.value, ctx), note: '' },
          ctx,
        );
        expect(check.ok, preset.value).toBe(true);
      }
    }
  });

  it('refuses what the API refuses, in Spanish, pointing at the part', () => {
    const draft = (parts: { amount: string; dueDate: string }[], note = '') => ({
      preset: 'CUSTOM' as const,
      parts,
      note,
    });
    const one = checkPlanDraft(draft([{ amount: '100', dueDate: TODAY }]), fresh);
    expect(one).toMatchObject({ ok: false, message: 'El cronograma debe tener de 2 a 6 partes.' });
    const sum = checkPlanDraft(
      draft([
        { amount: '50', dueDate: TODAY },
        { amount: '40', dueDate: '2026-11-30' },
      ]),
      fresh,
    );
    expect(sum).toMatchObject({ ok: false });
    expect(!sum.ok && sum.message).toContain('faltan S/');
    expect(
      checkPlanDraft(
        draft([
          { amount: '50', dueDate: '2026-11-30' },
          { amount: '50', dueDate: '2026-11-30' },
        ]),
        fresh,
      ),
    ).toMatchObject({ ok: false, part: 1 });
    expect(
      checkPlanDraft(
        draft([
          { amount: '50', dueDate: '2026-11-16' },
          { amount: '50', dueDate: '2026-11-30' },
        ]),
        fresh,
      ),
    ).toMatchObject({ ok: false, part: 0 });
    expect(
      checkPlanDraft(
        draft([
          { amount: '50', dueDate: TODAY },
          { amount: '50', dueDate: '2027-01-17' },
        ]),
        fresh,
      ),
    ).toMatchObject({ ok: false, part: 1 });
    expect(
      checkPlanDraft(
        draft([
          { amount: '0', dueDate: TODAY },
          { amount: '100', dueDate: '2026-11-30' },
        ]),
        fresh,
      ),
    ).toMatchObject({ ok: false, part: 0 });
  });

  it('accepts commas and sends normalized amounts with the note', () => {
    const check = checkPlanDraft(
      {
        preset: 'CUSTOM',
        parts: [
          { amount: '60,5', dueDate: TODAY },
          { amount: '39.5', dueDate: '2026-11-30' },
        ],
        note: '  Paga con la gratificación ',
      },
      fresh,
    );
    expect(check).toEqual({
      ok: true,
      plan: {
        parts: [
          { amount: '60.50', dueDate: TODAY },
          { amount: '39.50', dueDate: '2026-11-30' },
        ],
        note: 'Paga con la gratificación',
      },
    });
  });

  it('paid money covers the parts in order; only partly paid charges without a plan prompt', () => {
    expect(
      paidPerPart(
        [
          { amount: '30.00', dueDate: TODAY },
          { amount: '70.00', dueDate: '2026-12-01' },
        ],
        5_000,
      ),
    ).toEqual([3_000, 2_000]);
    expect(needsPlanPrompt({ status: 'PARTIALLY_PAID', installments: [] })).toBe(true);
    expect(needsPlanPrompt({ status: 'PENDING', installments: [] })).toBe(false);
    expect(
      needsPlanPrompt({
        status: 'PARTIALLY_PAID',
        installments: [
          { number: 1, amount: '50.00', dueDate: TODAY, paid: '50.00', status: 'PAID' },
        ],
      }),
    ).toBe(false);
  });
});
