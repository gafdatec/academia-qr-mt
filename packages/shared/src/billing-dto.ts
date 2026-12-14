import type {
  AccountStatusName,
  ChargeConceptName,
  ChargeStatusName,
  PaymentMethodName,
  PaymentStatusName,
} from './billing.js';
import type { ChargeInstallmentDto } from './installments.js';

/** B10 billing responses: money as strings with 2 decimals (PEN), dates YYYY-MM-DD. */

export interface ChargeDto {
  id: string;
  siteId: string;
  student: { id: string; firstName: string; lastName: string };
  enrollmentId: string | null;
  concept: ChargeConceptName;
  description: string;
  periodStart: string | null;
  periodEnd: string | null;
  /** Gross amount before the discount. */
  amount: string;
  discount: string;
  /** amount − discount */
  netAmount: string;
  amountPaid: string;
  /** netAmount − amountPaid (0 when PAID or WAIVED). */
  balance: string;
  dueDate: string;
  status: ChargeStatusName;
  /** Open with money past due + the site's grace days (Lima); with a plan, only parts due. */
  overdue: boolean;
  /** B13: money already past due (the whole balance without a plan). */
  overdueAmount: string;
  /** B13: date of the oldest money still owed (next part of a plan); null when closed. */
  nextDueDate: string | null;
  /** B13: payment plan (pago a cuenta); empty = no plan. */
  installments: ChargeInstallmentDto[];
  installmentNote: string | null;
  /** B13, UNIFORM charges: live delivery of the uniform (null = not delivered yet). */
  uniformDelivery: { id: string; deliveredOn: string } | null;
  waivedAt: string | null;
  waivedReason: string | null;
  /** B37: times a WhatsApp reminder was opened for this charge (always 0 for families). */
  reminderCount: number;
  createdAt: string;
}

export interface PaymentAllocationDto {
  chargeId: string;
  description: string;
  amount: string;
}

export interface PaymentDto {
  id: string;
  siteId: string;
  student: { id: string; firstName: string; lastName: string };
  receiptNumber: string;
  provisionalNumber: string | null;
  amount: string;
  /** Not assigned to any charge yet (saldo a favor). */
  unallocated: string;
  method: PaymentMethodName;
  operationNumber: string | null;
  paidAt: string;
  status: PaymentStatusName;
  capturedOffline: boolean;
  allocations: PaymentAllocationDto[];
  /** Staff only (null for families). */
  notes: string | null;
  registeredBy: { id: string; firstName: string; lastName: string } | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
}

/** Result of `POST /payments`: `replayed` = the same clientRef was already applied. */
export interface PaymentResultDto {
  payment: PaymentDto;
  replayed: boolean;
  /** Charges issued in advance by this payment (`advancePeriods`). */
  issuedChargeIds: string[];
}

export interface EnrollmentBillingDto {
  enrollmentId: string;
  groupName: string;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  feePlan: { id: string; name: string; amount: string } | null;
  discountAmount: string;
  discountPercent: number;
  /** Monthly fee after the discount (null without a plan). */
  netMonthlyFee: string | null;
  billingAnchorDate: string;
  /** Start of the next period not issued yet (null = no automatic billing). */
  nextPeriodStart: string | null;
}

/** `GET /students/:id/billing` — staff in scope and the student's guardians. */
export interface StudentAccountDto {
  studentId: string;
  status: AccountStatusName;
  overdueCharges: number;
  overdueAmount: string;
  /** Everything still owed (overdue or not). */
  pendingAmount: string;
  /** Credit (saldo a favor) from valid payments not assigned to any charge. */
  creditBalance: string;
  nextDueDate: string | null;
  nextDueAmount: string | null;
  enrollments: EnrollmentBillingDto[];
  /** Open charges plus the most recent closed ones. */
  charges: ChargeDto[];
  /** Most recent payments. */
  payments: PaymentDto[];
}

/** `POST /cron/billing`. */
export interface BillingRunResultDto {
  today: string;
  enrollments: number;
  chargesIssued: number;
  failures: number;
}
