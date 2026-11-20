import { Prisma } from '@alq/database';
import {
  addDaysIso,
  type ChargeDto,
  type ChargeListQuery,
  limaClock,
  limaInstant,
  type Page,
  type PaymentDto,
  type PaymentListQuery,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import { scopeSql } from '../../common/auth/scope-sql.js';
import { chargeOverdueSql } from '../../common/sql/class-days.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { toDbDate } from '../people/people.mapper.js';
import { CHARGE_SELECT, PAYMENT_SELECT, toChargeDto, toPaymentDto } from './billing.mapper.js';
import { chargeNotFound } from './charges.service.js';
import { paymentNotFound } from './payments.service.js';

const OPEN = { in: ['PENDING' as const, 'PARTIALLY_PAID' as const] };
/** Safety cap of the overdue listing (an academy never has this many overdue charges). */
const OVERDUE_LIMIT = 20_000;

/** Staff listings of charges and payments (site scope; families use /students/:id/billing). */
@Injectable()
export class BillingQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  private today(): string {
    return limaClock(this.clock.now()).date;
  }

  async listCharges(ctx: AccessContext, query: ChargeListQuery): Promise<Page<ChargeDto>> {
    const today = this.today();
    const and: Prisma.ChargeWhereInput[] = [scopeWhere(ctx)];
    if (query.studentId) and.push({ studentId: query.studentId });
    if (query.enrollmentId) and.push({ enrollmentId: query.enrollmentId });
    if (query.concept) and.push({ concept: query.concept });
    if (query.dueFrom) and.push({ dueDate: { gte: toDbDate(query.dueFrom) } });
    if (query.dueTo) and.push({ dueDate: { lte: toDbDate(query.dueTo) } });
    if (query.status === 'OPEN') and.push({ status: OPEN });
    else if (query.status === 'OVERDUE') and.push(await this.overdueWhere(ctx, today));
    else if (query.status !== 'ALL') and.push({ status: query.status });
    const where: Prisma.ChargeWhereInput = { AND: and };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.charge.count({ where }),
      this.prisma.client.charge.findMany({
        where,
        orderBy: [{ dueDate: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: CHARGE_SELECT,
      }),
    ]);
    return {
      items: rows.map((r) => toChargeDto(r, today)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getCharge(ctx: AccessContext, id: string): Promise<ChargeDto> {
    const row = await this.prisma.client.charge.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: CHARGE_SELECT,
    });
    if (!row) throw chargeNotFound();
    return toChargeDto(row, this.today());
  }

  async listPayments(ctx: AccessContext, query: PaymentListQuery): Promise<Page<PaymentDto>> {
    const and: Prisma.PaymentWhereInput[] = [scopeWhere(ctx)];
    if (query.studentId) and.push({ studentId: query.studentId });
    if (query.status) and.push({ status: query.status });
    if (query.method) and.push({ method: query.method });
    // Lima business days → UTC instants.
    if (query.from) and.push({ paidAt: { gte: limaInstant(query.from, '00:00') } });
    if (query.to) and.push({ paidAt: { lt: limaInstant(addDaysIso(query.to, 1), '00:00') } });
    const where: Prisma.PaymentWhereInput = { AND: and };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.payment.count({ where }),
      this.prisma.client.payment.findMany({
        where,
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: PAYMENT_SELECT,
      }),
    ]);
    return {
      items: rows.map((r) => toPaymentDto(r, true)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getPayment(ctx: AccessContext, id: string): Promise<PaymentDto> {
    const row = await this.prisma.client.payment.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: PAYMENT_SELECT,
    });
    if (!row) throw paymentNotFound();
    return toPaymentDto(row, true);
  }

  /**
   * Open charges with money past due + the grace days of THEIR site. B13: with a payment plan
   * only the parts already due count, so the rule lives in SQL (`charge_next_due`).
   */
  private async overdueWhere(ctx: AccessContext, today: string): Promise<Prisma.ChargeWhereInput> {
    const rows = await this.prisma.client.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM charges c JOIN sites cs ON cs.id = c.site_id
      WHERE ${scopeSql(ctx, Prisma.raw('c.site_id'))} AND ${chargeOverdueSql(today)}
      ORDER BY c.due_date DESC, c.id DESC
      LIMIT ${OVERDUE_LIMIT}`;
    return { id: { in: rows.map((r) => r.id) } };
  }
}
