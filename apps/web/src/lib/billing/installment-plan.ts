import {
  addDaysIso,
  type ChargeDto,
  centsToMoney,
  INSTALLMENT_MAX_DAYS,
  INSTALLMENT_MAX_PARTS,
  INSTALLMENT_MIN_PARTS,
  type InstallmentPlanInput,
  moneyToCents,
} from '@alq/shared';
import { laterDate } from '@/lib/catalog/enrollment-form';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';

/**
 * F15 pago a cuenta: the web side of the B13 payment plans. The API checks the same rules
 * (`installments.db.ts` `checkPlan` + the deferred SQL guard); here they become Spanish messages
 * before anything is sent.
 */

/** What a plan is drawn on: the charge's net amount, what is already paid and its due date. */
export interface PlanContext {
  netCents: number;
  /** Money already assigned to the charge (0 for a new charge). */
  paidCents: number;
  dueDate: string;
  today: string;
}

export const PLAN_PRESETS = ['REST_ONE', 'REST_TWO', 'HALF', 'THIRDS', 'CUSTOM'] as const;
export type PlanPreset = (typeof PLAN_PRESETS)[number];

export interface PlanPartDraft {
  /** Editable text (S/), as in every money field of the app. */
  amount: string;
  dueDate: string;
}

export interface PlanDraft {
  preset: PlanPreset;
  parts: PlanPartDraft[];
  note: string;
}

const MONEY_TEXT = /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,2})?$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** First day a part may fall on, and the last one (API: due date … max(due, today) + 60). */
export function planBounds(ctx: Pick<PlanContext, 'dueDate' | 'today'>): {
  first: string;
  last: string;
} {
  const start = laterDate(ctx.dueDate, ctx.today);
  return { first: ctx.dueDate, last: addDaysIso(start, INSTALLMENT_MAX_DAYS) };
}

/** Shortcuts offered: with money already paid, how to pay the rest; otherwise how to split. */
export function presetsFor(ctx: PlanContext): readonly { value: PlanPreset; label: string }[] {
  if (ctx.paidCents > 0) {
    return [
      { value: 'REST_ONE', label: 'El resto en 15 días' },
      { value: 'REST_TWO', label: 'El resto en 2 partes (15 y 30 días)' },
      { value: 'CUSTOM', label: 'Personalizado' },
    ];
  }
  return [
    { value: 'HALF', label: '50 % ahora y 50 % en 15 días' },
    { value: 'THIRDS', label: '3 partes (ahora, 15 y 30 días)' },
    { value: 'CUSTOM', label: 'Personalizado' },
  ];
}

/** Splits `cents` in `n` parts; the first one takes the leftover cents. */
export function splitCents(cents: number, n: number): number[] {
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? cents - base * (n - 1) : base));
}

/**
 * Parts of a shortcut. "Now" is the later of today and the due date (no part can be due before
 * the charge). With money already paid, the first part is exactly that money, on the due date,
 * and is shown as paid.
 */
export function presetParts(preset: PlanPreset, ctx: PlanContext): PlanPartDraft[] {
  const now = laterDate(ctx.dueDate, ctx.today);
  const part = (cents: number, date: string): PlanPartDraft => ({
    amount: centsToMoney(cents),
    dueDate: date,
  });
  const rest = ctx.netCents - ctx.paidCents;
  switch (preset) {
    case 'REST_ONE':
      return [part(ctx.paidCents, ctx.dueDate), part(rest, addDaysIso(now, 15))];
    case 'REST_TWO': {
      const [a = 0, b = 0] = splitCents(rest, 2);
      return [
        part(ctx.paidCents, ctx.dueDate),
        part(a, addDaysIso(now, 15)),
        part(b, addDaysIso(now, 30)),
      ];
    }
    case 'HALF': {
      const [a = 0, b = 0] = splitCents(ctx.netCents, 2);
      return [part(a, now), part(b, addDaysIso(now, 15))];
    }
    case 'THIRDS': {
      const [a = 0, b = 0, c = 0] = splitCents(ctx.netCents, 3);
      return [part(a, now), part(b, addDaysIso(now, 15)), part(c, addDaysIso(now, 30))];
    }
    case 'CUSTOM':
      return presetParts(ctx.paidCents > 0 ? 'REST_ONE' : 'HALF', ctx);
  }
}

export function newPlanDraft(ctx: PlanContext): PlanDraft {
  const preset: PlanPreset = ctx.paidCents > 0 ? 'REST_ONE' : 'HALF';
  return { preset, parts: presetParts(preset, ctx), note: '' };
}

/** The current plan of a charge, ready to edit. */
export function draftFromCharge(charge: Pick<ChargeDto, 'installments' | 'installmentNote'>) {
  return {
    preset: 'CUSTOM' as const,
    parts: charge.installments.map((p) => ({ amount: p.amount, dueDate: p.dueDate })),
    note: charge.installmentNote ?? '',
  };
}

export function planContextOf(charge: ChargeDto, today: string): PlanContext {
  return {
    netCents: moneyToCents(charge.netAmount),
    paidCents: moneyToCents(charge.amountPaid),
    dueDate: charge.dueDate,
    today,
  };
}

export type PlanCheck =
  | { ok: true; plan: InstallmentPlanInput }
  | { ok: false; message: string; part?: number };

/** Same rules as the API, in Spanish. `part` = 0-based row with the problem. */
export function checkPlanDraft(draft: PlanDraft, ctx: PlanContext): PlanCheck {
  const n = draft.parts.length;
  if (n < INSTALLMENT_MIN_PARTS || n > INSTALLMENT_MAX_PARTS) {
    return {
      ok: false,
      message: `El cronograma debe tener de ${INSTALLMENT_MIN_PARTS} a ${INSTALLMENT_MAX_PARTS} partes.`,
    };
  }
  const { first, last } = planBounds(ctx);
  let total = 0;
  for (const [i, p] of draft.parts.entries()) {
    const amount = p.amount.trim().replace(',', '.');
    if (!MONEY_TEXT.test(amount) || moneyToCents(amount) <= 0) {
      return { ok: false, part: i, message: `Parte ${i + 1}: escribe un monto mayor que 0.` };
    }
    if (!ISO.test(p.dueDate)) {
      return { ok: false, part: i, message: `Parte ${i + 1}: elige la fecha.` };
    }
    if (p.dueDate < first) {
      return {
        ok: false,
        part: i,
        message: `Parte ${i + 1}: no puede vencer antes del ${formatCalendarDate(first)} (vencimiento del cargo).`,
      };
    }
    if (p.dueDate > last) {
      return {
        ok: false,
        part: i,
        message: `Parte ${i + 1}: la última fecha posible es el ${formatCalendarDate(last)}.`,
      };
    }
    const prev = draft.parts[i - 1];
    if (prev && p.dueDate <= prev.dueDate) {
      return {
        ok: false,
        part: i,
        message: `Parte ${i + 1}: debe vencer después de la parte ${i}.`,
      };
    }
    total += moneyToCents(amount);
  }
  if (total !== ctx.netCents) {
    const diff = ctx.netCents - total;
    return {
      ok: false,
      message: `Las partes suman ${formatMoney(centsToMoney(total))} y el cargo es de ${formatMoney(centsToMoney(ctx.netCents))}: ${diff > 0 ? 'faltan' : 'sobran'} ${formatMoney(centsToMoney(Math.abs(diff)))}.`,
    };
  }
  const note = draft.note.trim();
  if (note && (note.length < 3 || note.length > 200)) {
    return { ok: false, message: 'La nota debe tener de 3 a 200 caracteres.' };
  }
  return {
    ok: true,
    plan: {
      parts: draft.parts.map((p) => ({
        amount: centsToMoney(moneyToCents(p.amount.trim().replace(',', '.'))),
        dueDate: p.dueDate,
      })),
      ...(note ? { note } : {}),
    },
  };
}

/** Covered by payments already (parts fill in order): how much of each draft part is paid. */
export function paidPerPart(parts: readonly PlanPartDraft[], paidCents: number): number[] {
  let left = paidCents;
  return parts.map((p) => {
    const amount = MONEY_TEXT.test(p.amount.trim()) ? moneyToCents(p.amount.trim()) : 0;
    const paid = Math.min(left, amount);
    left -= paid;
    return paid;
  });
}

/** A charge just paid in part that still has no plan: the one to ask "¿cuándo paga el resto?". */
export function needsPlanPrompt(charge: Pick<ChargeDto, 'status' | 'installments'>): boolean {
  return charge.status === 'PARTIALLY_PAID' && charge.installments.length === 0;
}
