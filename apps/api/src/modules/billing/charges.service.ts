import {
  addDaysIso,
  type ChargeDto,
  type ChargeWaiveData,
  limaClock,
  type ManualChargeCreateData,
  moneyToCents,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { AuditService } from '../audit/audit.service.js';
import { studentNotFound } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import { invalidField } from '../students/students.rules.js';
import { lockBilling, settle } from './billing.db.js';
import { CHARGE_SELECT, chargeSnapshot, toChargeDto } from './billing.mapper.js';
import { checkPlan, writePlan } from './installments.db.js';

export const chargeNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Charge not found.' });

/** Manual charges are due at most this far ahead. */
const MANUAL_DUE_MAX_DAYS_AHEAD = 366;

/**
 * Manual charges (matrícula, uniforme, torneo, otro) and waivers (exoneración). Monthly fees are
 * never created by hand: they come from the enrollments (billing.db `issuePeriods`).
 */
@Injectable()
export class ChargesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
    private readonly clock: Clock,
  ) {}

  async create(
    ctx: AccessContext,
    input: ManualChargeCreateData,
    meta: RequestMeta,
  ): Promise<ChargeDto> {
    const db = this.prisma.client;
    const now = this.clock.now();
    const today = limaClock(now).date;
    const dueDate = input.dueDate ?? today;
    if (dueDate > addDaysIso(today, MANUAL_DUE_MAX_DAYS_AHEAD)) {
      throw invalidField('dueDate', `must be at most ${MANUAL_DUE_MAX_DAYS_AHEAD} days ahead`);
    }
    const student = await db.student.findFirst({
      where: { AND: [{ id: input.studentId }, scopeWhere(ctx)], deletedAt: null },
      select: { id: true, siteId: true },
    });
    if (!student) throw studentNotFound();
    const row = await db.$transaction(async (tx) => {
      await lockBilling(tx, student.id);
      const created = await tx.charge.create({
        data: {
          studentId: student.id,
          siteId: student.siteId,
          concept: input.concept,
          description: input.description,
          amount: input.amount,
          dueDate: toDbDate(dueDate),
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      // B13: payment plan agreed at creation (pago a cuenta).
      if (input.installments) {
        checkPlan(input.installments, { netCents: moneyToCents(input.amount), dueDate }, today);
        await writePlan(tx, created.id, input.installments, { userId: ctx.userId, at: now });
      }
      // Existing credit (saldo a favor) pays the new charge right away.
      await settle(tx, student.id);
      const after = await tx.charge.findUniqueOrThrow({
        where: { id: created.id },
        select: CHARGE_SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'CREATE',
          entity: 'charge',
          entityId: after.id,
          siteId: after.siteId,
          after: chargeSnapshot(after),
        },
        meta,
      );
      return after;
    });
    await this.debts.invalidate(student.id);
    return toChargeDto(row, today);
  }

  /** Waives what is still owed (PENDING / PARTIALLY_PAID → WAIVED); payments stay as they are. */
  async waive(
    ctx: AccessContext,
    id: string,
    input: ChargeWaiveData,
    meta: RequestMeta,
  ): Promise<ChargeDto> {
    const db = this.prisma.client;
    const found = await db.charge.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: { studentId: true },
    });
    if (!found) throw chargeNotFound();
    const now = this.clock.now();
    const row = await db.$transaction(async (tx) => {
      await lockBilling(tx, found.studentId);
      await tx.$queryRaw`SELECT id FROM charges WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.charge.findUniqueOrThrow({ where: { id }, select: CHARGE_SELECT });
      if (before.status !== 'PENDING' && before.status !== 'PARTIALLY_PAID') {
        throw new AppException(HttpStatus.CONFLICT, 'CHARGE_NOT_OPEN', {
          detail: 'Only PENDING or PARTIALLY_PAID charges can be waived.',
          extensions: { status: before.status },
        });
      }
      const after = await tx.charge.update({
        where: { id },
        data: {
          status: 'WAIVED',
          waivedAt: now,
          waivedById: ctx.userId,
          waivedReason: input.reason,
        },
        select: CHARGE_SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'CHARGE_WAIVED',
          entity: 'charge',
          entityId: id,
          siteId: after.siteId,
          before: chargeSnapshot(before),
          after: { status: 'WAIVED', reason: input.reason },
        },
        meta,
      );
      return after;
    });
    await this.debts.invalidate(found.studentId);
    return toChargeDto(row, limaClock(now).date);
  }
}
