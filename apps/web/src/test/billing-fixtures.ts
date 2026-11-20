import type {
  ChargeDto,
  ClassCancellationDto,
  MakeupCreditDto,
  PaymentDto,
  StudentAccountDto,
} from '@alq/shared';
import { ENROLLMENT_ID, GROUP_ID, PLAN_ID } from './catalog-fixtures';
import { SITE_A_ID, STUDENT_ID } from './fixtures';

export const CHARGE_ID = '0190a000-0000-7000-8000-000000000c11';
export const CHARGE_2_ID = '0190a000-0000-7000-8000-000000000c12';
export const PAYMENT_ID = '0190a000-0000-7000-8000-000000000a01';
export const CANCELLATION_ID = '0190a000-0000-7000-8000-000000000ca1';

const STUDENT = { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe Huamán' };

export function charge(over: Partial<ChargeDto> = {}): ChargeDto {
  return {
    id: CHARGE_ID,
    siteId: SITE_A_ID,
    student: STUDENT,
    enrollmentId: ENROLLMENT_ID,
    concept: 'MONTHLY_FEE',
    description: 'Mensualidad Sub-12 tarde',
    periodStart: '2026-10-15',
    periodEnd: '2026-11-14',
    amount: '170.00',
    discount: '20.00',
    netAmount: '150.00',
    amountPaid: '0.00',
    balance: '150.00',
    dueDate: '2026-10-15',
    status: 'PENDING',
    overdue: true,
    overdueAmount: over.balance ?? '150.00',
    nextDueDate: over.dueDate ?? '2026-10-15',
    installments: [],
    installmentNote: null,
    uniformDelivery: null,
    waivedAt: null,
    waivedReason: null,
    createdAt: '2026-10-08T10:05:00.000Z',
    ...over,
  };
}

export function payment(over: Partial<PaymentDto> = {}): PaymentDto {
  return {
    id: PAYMENT_ID,
    siteId: SITE_A_ID,
    student: STUDENT,
    receiptNumber: 'LIM-01-000123',
    provisionalNumber: null,
    amount: '150.00',
    unallocated: '0.00',
    method: 'YAPE',
    operationNumber: '00981234',
    paidAt: '2026-11-09T15:30:00.000Z',
    status: 'VALID',
    capturedOffline: false,
    allocations: [
      { chargeId: CHARGE_ID, description: 'Mensualidad 15/10 al 14/11', amount: '150.00' },
    ],
    notes: 'Pagó la mamá',
    registeredBy: { id: 'u1', firstName: 'Ana', lastName: 'Torres' },
    voidedAt: null,
    voidReason: null,
    createdAt: '2026-11-09T15:30:00.000Z',
    ...over,
  };
}

export function account(over: Partial<StudentAccountDto> = {}): StudentAccountDto {
  return {
    studentId: STUDENT_ID,
    status: 'OVERDUE',
    overdueCharges: 1,
    overdueAmount: '150.00',
    pendingAmount: '300.00',
    creditBalance: '0.00',
    nextDueDate: '2026-11-15',
    nextDueAmount: '150.00',
    enrollments: [
      {
        enrollmentId: ENROLLMENT_ID,
        groupName: 'Sub-12 tarde',
        status: 'ACTIVE',
        feePlan: { id: PLAN_ID, name: 'Mensualidad', amount: '170.00' },
        discountAmount: '20.00',
        discountPercent: 0,
        netMonthlyFee: '150.00',
        billingAnchorDate: '2026-03-15',
        nextPeriodStart: '2026-12-15',
      },
    ],
    charges: [
      charge(),
      charge({
        id: CHARGE_2_ID,
        periodStart: '2026-11-15',
        periodEnd: '2026-12-14',
        dueDate: '2026-11-15',
        overdue: false,
      }),
    ],
    payments: [payment()],
    ...over,
  };
}

export function cancellation(over: Partial<ClassCancellationDto> = {}): ClassCancellationDto {
  return {
    id: CANCELLATION_ID,
    siteId: SITE_A_ID,
    group: { id: GROUP_ID, name: 'Sub-12 tarde' },
    groupScheduleId: null,
    slot: null,
    sessionDate: '2026-11-09',
    reason: 'Lluvia intensa',
    creditsGranted: 12,
    creditsUsed: 2,
    createdBy: { id: 'u1', firstName: 'Ana', lastName: 'Torres' },
    createdAt: '2026-11-09T20:00:00.000Z',
    revokedAt: null,
    revokeReason: null,
    ...over,
  };
}

export function credit(over: Partial<MakeupCreditDto> = {}): MakeupCreditDto {
  return {
    id: '0190a000-0000-7000-8000-000000000cc1',
    studentId: STUDENT_ID,
    siteId: SITE_A_ID,
    state: 'AVAILABLE',
    expiresOn: '2026-12-09',
    cancellation: {
      id: CANCELLATION_ID,
      groupName: 'Sub-12 tarde',
      sessionDate: '2026-11-09',
      reason: 'Lluvia intensa',
    },
    usedAttendanceId: null,
    usedAt: null,
    createdAt: '2026-11-09T20:00:00.000Z',
    ...over,
  };
}
