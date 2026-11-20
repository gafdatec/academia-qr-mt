import type {
  AccountStatusName,
  ChargeConceptName,
  ChargeDto,
  ChargeStatusName,
  InstallmentStateName,
  PaymentMethodName,
} from '@alq/shared';
import { formatCalendarDate } from '@/lib/people/labels';

export const BILLING_HREF = '/admin/pagos';
export const CANCELLATIONS_HREF = '/admin/clases-canceladas';

/** `/admin/pagos/recibo?id=…` (static page; the id is validated before any request). */
export function receiptHref(paymentId: string): string {
  return `${BILLING_HREF}/recibo?id=${encodeURIComponent(paymentId)}`;
}

export const CONCEPT_LABELS: Record<ChargeConceptName, string> = {
  MONTHLY_FEE: 'Mensualidad',
  ENROLLMENT_FEE: 'Matrícula',
  UNIFORM: 'Uniforme',
  TOURNAMENT: 'Torneo',
  OTHER: 'Otro',
};

export const CHARGE_STATUS_LABELS: Record<ChargeStatusName, string> = {
  PENDING: 'Por pagar',
  PARTIALLY_PAID: 'Pago parcial',
  PAID: 'Pagada',
  WAIVED: 'Exonerada',
  CANCELLED: 'Anulada',
};

export const METHOD_LABELS: Record<PaymentMethodName, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  BANK_TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  OTHER: 'Otro',
};

/** Methods that usually carry an operation number (Yape, Plin, transfer, card). */
export const METHODS_WITH_OPERATION: readonly PaymentMethodName[] = [
  'YAPE',
  'PLIN',
  'BANK_TRANSFER',
  'CARD',
];

export const ACCOUNT_STATUS_LABELS: Record<AccountStatusName, string> = {
  UP_TO_DATE: 'Al día',
  DUE_SOON: 'Por vencer',
  OVERDUE: 'Con deuda vencida',
};

export const ACCOUNT_STATUS_TONES = {
  UP_TO_DATE: 'success',
  DUE_SOON: 'warning',
  OVERDUE: 'danger',
} as const satisfies Record<AccountStatusName, 'success' | 'warning' | 'danger'>;

type Tone = 'neutral' | 'warning' | 'danger' | 'success' | 'muted';

/** Badge of a charge: an open charge past due + grace reads "Vencida" (the API decides). */
export function chargeBadge(charge: Pick<ChargeDto, 'status' | 'overdue'>): {
  label: string;
  tone: Tone;
} {
  const open = charge.status === 'PENDING' || charge.status === 'PARTIALLY_PAID';
  if (open && charge.overdue) {
    return {
      label: charge.status === 'PARTIALLY_PAID' ? 'Vencida · pago parcial' : 'Vencida',
      tone: 'danger',
    };
  }
  const tone: Record<ChargeStatusName, Tone> = {
    PENDING: 'warning',
    PARTIALLY_PAID: 'warning',
    PAID: 'success',
    WAIVED: 'muted',
    CANCELLED: 'muted',
  };
  return { label: CHARGE_STATUS_LABELS[charge.status], tone: tone[charge.status] };
}

export function isOpenCharge(charge: Pick<ChargeDto, 'status'>): boolean {
  return charge.status === 'PENDING' || charge.status === 'PARTIALLY_PAID';
}

/** "Mensualidad · 15/11/2026 al 14/12/2026" or the manual description. */
export function chargeTitle(
  charge: Pick<ChargeDto, 'concept' | 'description' | 'periodStart' | 'periodEnd'>,
): string {
  if (charge.periodStart && charge.periodEnd) {
    return `${CONCEPT_LABELS[charge.concept]} · ${formatCalendarDate(charge.periodStart)} al ${formatCalendarDate(charge.periodEnd)}`;
  }
  return charge.description;
}

/** "1 cuota" / "3 cuotas". */
export function chargesCount(n: number): string {
  return n === 1 ? '1 cuota' : `${n} cuotas`;
}

/** F15: state of one part of a payment plan (pago a cuenta). */
export const INSTALLMENT_STATUS_LABELS: Record<InstallmentStateName, string> = {
  PAID: 'Pagada',
  PARTIAL: 'Pago parcial',
  PENDING: 'Por pagar',
  OVERDUE: 'Vencida',
};

export const INSTALLMENT_STATUS_TONES = {
  PAID: 'success',
  PARTIAL: 'warning',
  PENDING: 'neutral',
  OVERDUE: 'danger',
} as const satisfies Record<InstallmentStateName, Tone>;
