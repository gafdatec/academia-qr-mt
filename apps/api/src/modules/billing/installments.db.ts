import {
  addDaysIso,
  INSTALLMENT_MAX_DAYS,
  type InstallmentPlanData,
  moneyToCents,
} from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import type { Tx } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';

export const installmentsInvalid = (detail: string) =>
  new AppException(HttpStatus.CONFLICT, 'INSTALLMENTS_INVALID', { detail });

/**
 * Rules of a payment plan (pago a cuenta, B13) for a charge: the parts add up to its net amount,
 * the first is not before its due date and the last at most {@link INSTALLMENT_MAX_DAYS} days
 * after the later of the due date and today. The schema already checked 2-6 ascending parts.
 */
export function checkPlan(
  plan: InstallmentPlanData,
  charge: { netCents: number; dueDate: string },
  today: string,
): void {
  const total = plan.parts.reduce((sum, p) => sum + moneyToCents(p.amount), 0);
  if (total !== charge.netCents) {
    throw installmentsInvalid('The parts must add up to the net amount of the charge.');
  }
  const first = plan.parts[0]?.dueDate ?? '';
  const last = plan.parts.at(-1)?.dueDate ?? '';
  if (first < charge.dueDate) {
    throw installmentsInvalid('The first part cannot be due before the due date of the charge.');
  }
  const latest = [charge.dueDate, today].sort()[1] ?? today;
  if (last > addDaysIso(latest, INSTALLMENT_MAX_DAYS)) {
    throw installmentsInvalid(`The last part must be due within ${INSTALLMENT_MAX_DAYS} days.`);
  }
}

/**
 * Replaces the plan of a charge (caller holds `lockBilling` and the charge row). The deferred
 * trigger `charge_installments_guard` re-checks the whole plan at commit.
 */
export async function writePlan(
  tx: Tx,
  chargeId: string,
  plan: InstallmentPlanData | null,
  by: { userId: string; at: Date },
): Promise<void> {
  await tx.chargeInstallment.deleteMany({ where: { chargeId } });
  if (plan) {
    await tx.chargeInstallment.createMany({
      data: plan.parts.map((p, index) => ({
        chargeId,
        number: index + 1,
        amount: p.amount,
        dueDate: toDbDate(p.dueDate),
      })),
    });
  }
  await tx.charge.update({
    where: { id: chargeId },
    data: plan
      ? {
          installmentNote: plan.note ?? null,
          installmentSetById: by.userId,
          installmentSetAt: by.at,
        }
      : { installmentNote: null, installmentSetById: null, installmentSetAt: null },
  });
}
