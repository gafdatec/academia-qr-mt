import type { Prisma } from '@alq/database';
import {
  addDaysIso,
  type ChargeDto,
  centsToMoney,
  installmentStates,
  nextDueOf,
  overdueCentsOf,
  type PaymentDto,
  type PlanPart,
} from '@alq/shared';
import { fromDbDate, iso } from '../people/people.mapper.js';
import { cents } from './billing.db.js';

const PERSON = { select: { id: true, firstName: true, lastName: true } } as const;

export const CHARGE_SELECT = {
  id: true,
  siteId: true,
  enrollmentId: true,
  concept: true,
  description: true,
  periodStart: true,
  periodEnd: true,
  amount: true,
  discount: true,
  amountPaid: true,
  dueDate: true,
  status: true,
  waivedAt: true,
  waivedReason: true,
  createdAt: true,
  student: PERSON,
  site: { select: { paymentGraceDays: true } },
  // B13: payment plan (pago a cuenta) and the live delivery of a UNIFORM charge
  installmentNote: true,
  installments: {
    orderBy: { number: 'asc' },
    select: { number: true, amount: true, dueDate: true },
  },
  uniformDeliveries: {
    where: { revokedAt: null },
    take: 1,
    select: { id: true, deliveredOn: true },
  },
  // B37: WhatsApp reminders opened for the charge (counter shown to staff only)
  _count: { select: { reminders: true } },
} satisfies Prisma.ChargeSelect;

export type ChargeRow = Prisma.ChargeGetPayload<{ select: typeof CHARGE_SELECT }>;

/** Parts of the payment plan of a charge row (B13), in order. */
export function planParts(row: Pick<ChargeRow, 'installments'>): PlanPart[] {
  return row.installments.map((i) => ({
    amountCents: cents(i.amount),
    dueDate: fromDbDate(i.dueDate),
  }));
}

/**
 * `today` = business date (Lima) used for the `overdue` flag. `staff` = false hides the
 * WhatsApp reminder counter from families (B37).
 */
export function toChargeDto(row: ChargeRow, today: string, staff = true): ChargeDto {
  const net = cents(row.amount) - cents(row.discount);
  const paid = cents(row.amountPaid);
  const open = row.status === 'PENDING' || row.status === 'PARTIALLY_PAID';
  const dueDate = fromDbDate(row.dueDate);
  const parts = planParts(row);
  const cutoff = addDaysIso(today, -row.site.paymentGraceDays);
  const overdue = open ? overdueCentsOf(net, paid, dueDate, parts, cutoff) : 0;
  const delivery = row.uniformDeliveries[0];
  return {
    id: row.id,
    siteId: row.siteId,
    student: row.student,
    enrollmentId: row.enrollmentId,
    concept: row.concept,
    description: row.description,
    periodStart: row.periodStart ? fromDbDate(row.periodStart) : null,
    periodEnd: row.periodEnd ? fromDbDate(row.periodEnd) : null,
    amount: row.amount.toFixed(2),
    discount: row.discount.toFixed(2),
    netAmount: centsToMoney(net),
    amountPaid: row.amountPaid.toFixed(2),
    balance: centsToMoney(open ? net - paid : 0),
    dueDate,
    status: row.status,
    overdue: overdue > 0,
    overdueAmount: centsToMoney(overdue),
    nextDueDate: open ? nextDueOf(net, paid, dueDate, parts) : null,
    installments: installmentStates(parts, paid, cutoff),
    installmentNote: row.installmentNote,
    uniformDelivery: delivery
      ? { id: delivery.id, deliveredOn: fromDbDate(delivery.deliveredOn) }
      : null,
    waivedAt: iso(row.waivedAt),
    waivedReason: row.waivedReason,
    reminderCount: staff ? row._count.reminders : 0,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Audited fields of a charge (ids and amounts: no personal data). */
export function chargeSnapshot(row: ChargeRow): Record<string, unknown> {
  return {
    studentId: row.student.id,
    enrollmentId: row.enrollmentId,
    concept: row.concept,
    description: row.description,
    amount: row.amount.toFixed(2),
    discount: row.discount.toFixed(2),
    amountPaid: row.amountPaid.toFixed(2),
    dueDate: fromDbDate(row.dueDate),
    status: row.status,
    installments: row.installments.map((i) => ({
      amount: i.amount.toFixed(2),
      dueDate: fromDbDate(i.dueDate),
    })),
  };
}

export const PAYMENT_SELECT = {
  id: true,
  siteId: true,
  receiptNumber: true,
  provisionalNumber: true,
  amount: true,
  method: true,
  operationNumber: true,
  paidAt: true,
  status: true,
  capturedOffline: true,
  notes: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  studentId: true,
  student: PERSON,
  registeredBy: PERSON,
  allocations: {
    orderBy: { charge: { dueDate: 'asc' } },
    select: { chargeId: true, amount: true, charge: { select: { description: true } } },
  },
} satisfies Prisma.PaymentSelect;

export type PaymentRow = Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

/** `staff = false` (guardians) hides internal notes and who registered it. */
export function toPaymentDto(row: PaymentRow, staff: boolean): PaymentDto {
  const allocated = row.allocations.reduce((sum, a) => sum + cents(a.amount), 0);
  return {
    id: row.id,
    siteId: row.siteId,
    student: row.student,
    receiptNumber: row.receiptNumber,
    provisionalNumber: row.provisionalNumber,
    amount: row.amount.toFixed(2),
    unallocated: centsToMoney(row.status === 'VALID' ? cents(row.amount) - allocated : 0),
    method: row.method,
    operationNumber: row.operationNumber,
    paidAt: row.paidAt.toISOString(),
    status: row.status,
    capturedOffline: row.capturedOffline,
    allocations: row.allocations.map((a) => ({
      chargeId: a.chargeId,
      description: a.charge.description,
      amount: a.amount.toFixed(2),
    })),
    notes: staff ? row.notes : null,
    registeredBy: staff ? row.registeredBy : null,
    voidedAt: iso(row.voidedAt),
    voidReason: row.voidReason,
    createdAt: row.createdAt.toISOString(),
  };
}

export function paymentSnapshot(row: PaymentRow): Record<string, unknown> {
  return {
    studentId: row.studentId,
    receiptNumber: row.receiptNumber,
    provisionalNumber: row.provisionalNumber,
    amount: row.amount.toFixed(2),
    method: row.method,
    paidAt: row.paidAt.toISOString(),
    capturedOffline: row.capturedOffline,
    allocations: row.allocations.map((a) => ({
      chargeId: a.chargeId,
      amount: a.amount.toFixed(2),
    })),
  };
}
