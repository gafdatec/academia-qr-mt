import { type ChargeDto, type InstallmentPlanData, limaClock } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { AuditService } from '../audit/audit.service.js';
import { fromDbDate } from '../people/people.mapper.js';
import { cents, lockBilling } from './billing.db.js';
import { CHARGE_SELECT, chargeSnapshot, toChargeDto } from './billing.mapper.js';
import { chargeNotFound } from './charges.service.js';
import { checkPlan, writePlan } from './installments.db.js';

/**
 * B13 payment plans (pago a cuenta): `PUT /charges/:id/installments` sets or replaces the parts
 * of an open charge, `DELETE` removes them (the charge is due on its own date again). Payments
 * are not touched: money stays assigned to the charge and fills the parts in order.
 */
@Injectable()
export class InstallmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
  ) {}

  set(ctx: AccessContext, id: string, plan: InstallmentPlanData, meta: RequestMeta) {
    return this.change(ctx, id, plan, meta);
  }

  clear(ctx: AccessContext, id: string, meta: RequestMeta) {
    return this.change(ctx, id, null, meta);
  }

  private async change(
    ctx: AccessContext,
    id: string,
    plan: InstallmentPlanData | null,
    meta: RequestMeta,
  ): Promise<ChargeDto> {
    const db = this.prisma.client;
    const found = await db.charge.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: { studentId: true },
    });
    if (!found) throw chargeNotFound();
    const now = this.clock.now();
    const today = limaClock(now).date;
    const row = await db.$transaction(async (tx) => {
      await lockBilling(tx, found.studentId);
      await tx.$queryRaw`SELECT id FROM charges WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.charge.findUniqueOrThrow({ where: { id }, select: CHARGE_SELECT });
      if (before.status !== 'PENDING' && before.status !== 'PARTIALLY_PAID') {
        throw new AppException(HttpStatus.CONFLICT, 'CHARGE_NOT_OPEN', {
          detail: 'Only PENDING or PARTIALLY_PAID charges can have a payment plan.',
          extensions: { status: before.status },
        });
      }
      if (plan) {
        checkPlan(
          plan,
          {
            netCents: cents(before.amount) - cents(before.discount),
            dueDate: fromDbDate(before.dueDate),
          },
          today,
        );
      }
      await writePlan(tx, id, plan, { userId: ctx.userId, at: now });
      const after = await tx.charge.findUniqueOrThrow({ where: { id }, select: CHARGE_SELECT });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'CHARGE_PLAN_SET',
          entity: 'charge',
          entityId: id,
          siteId: after.siteId,
          before: { installments: chargeSnapshot(before).installments },
          after: { installments: chargeSnapshot(after).installments, note: plan?.note ?? null },
        },
        meta,
      );
      return after;
    });
    await this.debts.invalidate(found.studentId);
    return toChargeDto(row, today);
  }
}
