import { Prisma } from '@alq/database';
import {
  limaClock,
  type PaymentCreateData,
  type PaymentResultDto,
  type PaymentVoidData,
  periodOf,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { AuditService } from '../audit/audit.service.js';
import { studentNotFound, type Tx } from '../people/people.db.js';
import { fromDbDate } from '../people/people.mapper.js';
import { invalidField } from '../students/students.rules.js';
import { billingHorizon, issuePeriods, lockBilling, refreshCharges, settle } from './billing.db.js';
import {
  PAYMENT_SELECT,
  type PaymentRow,
  paymentSnapshot,
  toPaymentDto,
} from './billing.mapper.js';
import { checkPaidAt, nextReceipt, queuePaymentNotice } from './payment-rules.js';

/** Offline payment (B9/B10 sync): corrected capture instant, device and provisional number. */
export interface OfflinePayment {
  capturedAt: Date;
  deviceId: string;
  provisionalNumber: string;
}

export const paymentNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Payment not found.' });

const clientRefConflict = () =>
  new AppException(HttpStatus.CONFLICT, 'CLIENT_REF_CONFLICT', {
    detail: 'This clientRef was already used for another payment.',
  });

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Payments (ARQUITECTURA §7.3): correlative receipt per site (`sequences`), money assigned to
 * the chosen charges first and then oldest first, the rest kept as credit; optional advance
 * periods. Voiding never deletes: allocations stop counting and the charges reopen (other
 * credit is re-applied). One student's money writes are serialized ({@link lockBilling}).
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
    private readonly mail: MailService,
  ) {}

  async create(
    ctx: AccessContext,
    input: PaymentCreateData,
    meta: RequestMeta,
    offline?: OfflinePayment,
  ): Promise<PaymentResultDto> {
    const db = this.prisma.client;
    const now = this.clock.now();
    const replay = await this.replay(db, input.clientRef, input.studentId);
    if (replay) return { payment: toPaymentDto(replay, true), replayed: true, issuedChargeIds: [] };

    const student = await db.student.findFirst({
      where: { AND: [{ id: input.studentId }, scopeWhere(ctx)], deletedAt: null },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        site: { select: { id: true, code: true, name: true, dueSoonReminderDays: true } },
      },
    });
    if (!student) throw studentNotFound();
    const paidAt = offline?.capturedAt ?? (input.paidAt ? new Date(input.paidAt) : now);
    if (!offline) checkPaidAt(paidAt, now);

    try {
      const out = await db.$transaction(async (tx) => {
        await lockBilling(tx, student.id);
        const again = await this.replay(tx, input.clientRef, student.id);
        if (again) return { row: again, replayed: true, issued: [] as string[] };
        const issued = input.enrollmentId
          ? await this.advance(tx, student.id, input.enrollmentId, input.advancePeriods ?? 1, now)
          : [];
        await this.assertPayable(tx, student.id, input.chargeIds ?? []);
        const receiptNumber = await nextReceipt(tx, student.site.id, student.site.code);
        const created = await tx.payment.create({
          data: {
            studentId: student.id,
            siteId: student.site.id,
            receiptNumber,
            provisionalNumber: offline?.provisionalNumber ?? null,
            clientRef: input.clientRef,
            deviceId: offline?.deviceId ?? null,
            capturedOffline: !!offline,
            amount: input.amount,
            method: input.method,
            operationNumber: input.operationNumber ?? null,
            paidAt,
            notes: input.notes ?? null,
            registeredById: ctx.userId,
          },
          select: { id: true },
        });
        await settle(tx, student.id, { paymentId: created.id, chargeIds: input.chargeIds });
        const row = await tx.payment.findUniqueOrThrow({
          where: { id: created.id },
          select: PAYMENT_SELECT,
        });
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'CREATE',
            entity: 'payment',
            entityId: row.id,
            siteId: row.siteId,
            after: { ...paymentSnapshot(row), issuedChargeIds: issued },
          },
          meta,
        );
        await queuePaymentNotice(tx, row, student.site.name, this.mail);
        return { row, replayed: false, issued };
      });
      if (!out.replayed) {
        await this.debts.invalidate(student.id);
        this.mail.kick();
      }
      return {
        payment: toPaymentDto(out.row, true),
        replayed: out.replayed,
        issuedChargeIds: out.issued,
      };
    } catch (error) {
      // Two requests with the same clientRef at once: the loser reads the winner's payment.
      if (isUniqueViolation(error)) {
        const row = await this.replay(db, input.clientRef, student.id);
        if (row) return { payment: toPaymentDto(row, true), replayed: true, issuedChargeIds: [] };
      }
      throw error;
    }
  }

  async void(
    ctx: AccessContext,
    id: string,
    input: PaymentVoidData,
    meta: RequestMeta,
  ): Promise<PaymentResultDto> {
    const db = this.prisma.client;
    const found = await db.payment.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: { studentId: true },
    });
    if (!found) throw paymentNotFound();
    const row = await db.$transaction(async (tx) => {
      await lockBilling(tx, found.studentId);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.payment.findUniqueOrThrow({ where: { id }, select: PAYMENT_SELECT });
      if (before.status === 'VOIDED') {
        throw new AppException(HttpStatus.CONFLICT, 'PAYMENT_ALREADY_VOIDED', {
          detail: 'The payment is already voided.',
        });
      }
      await tx.payment.update({
        where: { id },
        data: {
          status: 'VOIDED',
          voidedAt: this.clock.now(),
          voidedById: ctx.userId,
          voidReason: input.reason,
        },
      });
      await refreshCharges(
        tx,
        before.allocations.map((a) => a.chargeId),
      );
      await settle(tx, before.studentId);
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'PAYMENT_VOIDED',
          entity: 'payment',
          entityId: id,
          siteId: before.siteId,
          before: paymentSnapshot(before),
          after: { status: 'VOIDED', reason: input.reason },
        },
        meta,
      );
      return tx.payment.findUniqueOrThrow({ where: { id }, select: PAYMENT_SELECT });
    });
    await this.debts.invalidate(found.studentId);
    return { payment: toPaymentDto(row, true), replayed: false, issuedChargeIds: [] };
  }

  /** Same clientRef again: the same student's payment, or a conflict (another student). */
  private async replay(
    db: Pick<Tx, 'payment'>,
    clientRef: string,
    studentId: string,
  ): Promise<PaymentRow | null> {
    const row = await db.payment.findUnique({ where: { clientRef }, select: PAYMENT_SELECT });
    if (row && row.studentId !== studentId) throw clientRefConflict();
    return row;
  }

  /** Issues the due periods of the enrollment plus `periods` more (pago adelantado). */
  private async advance(
    tx: Tx,
    studentId: string,
    enrollmentId: string,
    periods: number,
    now: Date,
  ): Promise<string[]> {
    const e = await tx.enrollment.findFirst({
      where: { id: enrollmentId, studentId },
      select: {
        status: true,
        billingAnchorDate: true,
        feePlan: { select: { billingMode: true, dueDay: true } },
        group: { select: { site: { select: { dueSoonReminderDays: true } } } },
      },
    });
    if (!e) throw invalidField('enrollmentId', "is not one of the student's enrollments");
    if (
      e.status !== 'ACTIVE' ||
      !e.feePlan ||
      !periodOf(e.feePlan, fromDbDate(e.billingAnchorDate), 0)
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'ENROLLMENT_NOT_BILLABLE', {
        detail: 'Only ACTIVE enrollments with a monthly fee plan can be paid in advance.',
      });
    }
    const until = billingHorizon(limaClock(now).date, e.group.site.dueSoonReminderDays);
    return issuePeriods(tx, enrollmentId, { until, extra: periods });
  }

  /** Chosen charges must be open charges of this student. */
  private async assertPayable(tx: Tx, studentId: string, chargeIds: readonly string[]) {
    if (chargeIds.length === 0) return;
    const open = await tx.charge.findMany({
      where: {
        id: { in: [...chargeIds] },
        studentId,
        status: { in: ['PENDING', 'PARTIALLY_PAID'] },
      },
      select: { id: true },
    });
    const ok = new Set(open.map((c) => c.id));
    const bad = chargeIds.find((cid) => !ok.has(cid));
    if (bad) {
      throw new AppException(HttpStatus.CONFLICT, 'CHARGE_NOT_OPEN', {
        detail: 'A chosen charge is not an open charge of this student.',
        extensions: { chargeId: bad },
      });
    }
  }
}
