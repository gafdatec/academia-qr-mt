import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { centsToMoney, MoneySchema, moneyToCents } from './money.js';
import { cleanText } from './text.js';

/**
 * B13 payment plans (pago a cuenta, client feedback of 16-nov-2026): a charge can be split in
 * 2-6 parts, each with its amount and date ("50 % hoy, 50 % en 15 días"). The charge keeps its
 * own due date; payments fill the parts in order and only the parts already due count as debt.
 * The same rules live in SQL (`charge_next_due`, `charge_overdue_amount`).
 */
export const INSTALLMENT_MIN_PARTS = 2;
export const INSTALLMENT_MAX_PARTS = 6;
/** The last part is due at most this many days after the later of the due date and today. */
export const INSTALLMENT_MAX_DAYS = 60;

const PartSchema = z
  .object({
    amount: MoneySchema.refine((v) => moneyToCents(v) > 0, { message: 'must be greater than 0' }),
    dueDate: IsoDateSchema,
  })
  .strict();

export const InstallmentPlanSchema = z
  .object({
    parts: z.array(PartSchema).min(INSTALLMENT_MIN_PARTS).max(INSTALLMENT_MAX_PARTS),
    note: cleanText(3, 200).nullable().optional(),
  })
  .strict()
  .refine((v) => v.parts.every((p, i) => i === 0 || p.dueDate > (v.parts[i - 1]?.dueDate ?? '')), {
    message: 'dates must be in ascending order',
    path: ['parts'],
  });
export type InstallmentPlanInput = z.input<typeof InstallmentPlanSchema>;
export type InstallmentPlanData = z.output<typeof InstallmentPlanSchema>;

export const INSTALLMENT_STATES = ['PAID', 'PARTIAL', 'PENDING', 'OVERDUE'] as const;
export type InstallmentStateName = (typeof INSTALLMENT_STATES)[number];

export interface ChargeInstallmentDto {
  number: number;
  amount: string;
  dueDate: string;
  /** Part of this installment already covered by payments. */
  paid: string;
  /** OVERDUE = not fully paid and past its date + the site's grace days. */
  status: InstallmentStateName;
}

export interface PlanPart {
  amountCents: number;
  dueDate: string;
}

/** Date of the oldest money still owed (first part not covered); null when nothing is owed. */
export function nextDueOf(
  netCents: number,
  paidCents: number,
  dueDate: string,
  parts: readonly PlanPart[],
): string | null {
  if (paidCents >= netCents) return null;
  let upto = 0;
  for (const part of parts) {
    upto += part.amountCents;
    if (upto > paidCents) return part.dueDate;
  }
  return dueDate;
}

/** Cents already due before `cutoff` (today − grace) and not paid. */
export function overdueCentsOf(
  netCents: number,
  paidCents: number,
  dueDate: string,
  parts: readonly PlanPart[],
  cutoff: string,
): number {
  if (parts.length === 0) return dueDate < cutoff ? Math.max(netCents - paidCents, 0) : 0;
  const due = parts.reduce((sum, p) => sum + (p.dueDate < cutoff ? p.amountCents : 0), 0);
  return Math.max(due - paidCents, 0);
}

/** State of each part: payments fill the parts in order. */
export function installmentStates(
  parts: readonly PlanPart[],
  paidCents: number,
  cutoff: string,
): ChargeInstallmentDto[] {
  let left = paidCents;
  return parts.map((part, index) => {
    const paid = Math.min(left, part.amountCents);
    left -= paid;
    const status: InstallmentStateName =
      paid >= part.amountCents
        ? 'PAID'
        : part.dueDate < cutoff
          ? 'OVERDUE'
          : paid > 0
            ? 'PARTIAL'
            : 'PENDING';
    return {
      number: index + 1,
      amount: centsToMoney(part.amountCents),
      dueDate: part.dueDate,
      paid: centsToMoney(paid),
      status,
    };
  });
}
