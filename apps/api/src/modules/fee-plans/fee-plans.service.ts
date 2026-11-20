import { Prisma } from '@alq/database';
import {
  billingRuleErrors,
  type FeePlanCreateData,
  type FeePlanDto,
  type FeePlanListQuery,
  type FeePlanUpdateData,
  moneyToCents,
  type Page,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type AccessContext,
  assertSiteAccess,
  scopeWhere,
} from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { feePlanNotFound, lockFeePlan, OPEN_STATUSES } from '../groups/catalog.db.js';
import { assertActiveSite, type Tx } from '../people/people.db.js';
import { auditDiff } from '../people/people.mapper.js';
import { targetSiteOf } from '../students/students.rules.js';
import { FEE_PLAN_SELECT, feePlanSnapshot, readFeePlan, toFeePlanDto } from './fee-plans.mapper.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const nameTaken = () =>
  new AppException(HttpStatus.CONFLICT, 'FEE_PLAN_NAME_TAKEN', {
    detail: 'The site already has a fee plan with this name.',
    errors: [{ path: 'name', message: 'is already used in this site' }],
  });

/**
 * Fee plans of a site (tariffs used by enrollments; charge generation is B10). Plans are never
 * deleted: `isActive=false` archives them (no new enrollments, existing ones keep the plan).
 * The billing mode cannot change while open enrollments use the plan, and the amount cannot
 * drop below the largest discount of those enrollments.
 */
@Injectable()
export class FeePlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: AccessContext, query: FeePlanListQuery): Promise<Page<FeePlanDto>> {
    const where: Prisma.FeePlanWhereInput = {
      AND: [
        scopeWhere(ctx),
        query.state === 'all' ? {} : { isActive: query.state === 'active' },
        query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {},
      ],
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.feePlan.count({ where }),
      this.prisma.client.feePlan.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: FEE_PLAN_SELECT,
      }),
    ]);
    return { items: rows.map(toFeePlanDto), page: query.page, pageSize: query.pageSize, total };
  }

  async findOne(ctx: AccessContext, id: string): Promise<FeePlanDto> {
    const row = await this.prisma.client.feePlan.findFirst({
      where: { AND: [{ id }, scopeWhere(ctx)] },
      select: FEE_PLAN_SELECT,
    });
    if (!row) throw feePlanNotFound();
    return toFeePlanDto(row);
  }

  async create(
    ctx: AccessContext,
    input: FeePlanCreateData,
    meta: RequestMeta,
  ): Promise<FeePlanDto> {
    const siteId = targetSiteOf(ctx, input.siteId);
    assertSiteAccess(ctx, siteId);
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await assertActiveSite(tx, siteId);
        await assertNameFree(tx, siteId, input.name);
        const plan = await tx.feePlan.create({
          data: {
            siteId,
            name: input.name,
            amount: input.amount,
            description: input.description ?? null,
            billingMode: input.billingMode,
            dueDay: input.dueDay,
            cycleDays: input.cycleDays,
            sessionsPerCycle: input.sessionsPerCycle,
          },
          select: { id: true },
        });
        const row = await readFeePlan(tx, plan.id);
        await this.record(tx, ctx, meta, {
          action: 'CREATE',
          entity: 'fee_plan',
          entityId: plan.id,
          siteId,
          after: feePlanSnapshot(row),
        });
        return toFeePlanDto(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
  }

  async update(
    ctx: AccessContext,
    id: string,
    input: FeePlanUpdateData,
    meta: RequestMeta,
  ): Promise<FeePlanDto> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const locked = await lockFeePlan(tx, ctx, id, 'update');
        const before = await readFeePlan(tx, id);
        const next = {
          billingMode: input.billingMode ?? before.billingMode,
          dueDay: input.dueDay === undefined ? before.dueDay : input.dueDay,
          cycleDays: input.cycleDays === undefined ? before.cycleDays : input.cycleDays,
          sessionsPerCycle:
            input.sessionsPerCycle === undefined ? before.sessionsPerCycle : input.sessionsPerCycle,
        };
        const errors = billingRuleErrors(next);
        if (errors.length > 0) {
          throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
            detail: 'The billing fields are not coherent with the billing mode.',
            errors,
          });
        }
        if (input.name && input.name !== before.name) {
          await assertNameFree(tx, locked.siteId, input.name, id);
        }
        await assertCompatibleWithEnrollments(
          tx,
          id,
          before.billingMode,
          next.billingMode,
          input.amount,
        );
        if (input.isActive === true && !before.isActive) await assertActiveSite(tx, locked.siteId);
        await tx.feePlan.update({
          where: { id },
          data: {
            name: input.name,
            amount: input.amount,
            description: input.description,
            isActive: input.isActive,
            ...next,
          },
        });
        const after = await readFeePlan(tx, id);
        const diff = auditDiff(feePlanSnapshot(before), feePlanSnapshot(after));
        if (Object.keys(diff.after).length > 0) {
          await this.record(tx, ctx, meta, {
            action: 'UPDATE',
            entity: 'fee_plan',
            entityId: id,
            siteId: locked.siteId,
            before: diff.before,
            after: diff.after,
          });
        }
        return toFeePlanDto(after);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}

async function assertNameFree(tx: Tx, siteId: string, name: string, exceptId?: string) {
  const taken = await tx.feePlan.findFirst({
    where: {
      siteId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (taken) throw nameTaken();
}

/** Open enrollments pin the billing mode and the minimum amount (their discounts). */
async function assertCompatibleWithEnrollments(
  tx: Tx,
  feePlanId: string,
  currentMode: string,
  nextMode: string,
  nextAmount: string | undefined,
): Promise<void> {
  if (nextMode === currentMode && nextAmount === undefined) return;
  const open = await tx.enrollment.aggregate({
    where: { feePlanId, status: OPEN_STATUSES },
    _count: { _all: true },
    _max: { discountAmount: true },
  });
  if (open._count._all === 0) return;
  if (nextMode !== currentMode) {
    throw new AppException(HttpStatus.CONFLICT, 'FEE_PLAN_IN_USE', {
      detail: 'The billing mode cannot change while open enrollments use this plan.',
      extensions: { openEnrollments: open._count._all },
    });
  }
  const maxDiscount = open._max.discountAmount?.toFixed(2) ?? '0.00';
  if (nextAmount !== undefined && moneyToCents(nextAmount) < moneyToCents(maxDiscount)) {
    throw new AppException(HttpStatus.CONFLICT, 'FEE_PLAN_IN_USE', {
      detail: 'The amount cannot be below the discount of an open enrollment of this plan.',
      extensions: { maxDiscount },
    });
  }
}
