import type { Prisma } from '@alq/database';
import {
  addDaysIso,
  centsToMoney,
  limaClock,
  type StudentUniformDto,
  UNIFORM_DELIVERY_MAX_DAYS_BACK,
  type UniformDeliveryCreateData,
  type UniformDeliveryDto,
  type UniformDeliveryRevokeData,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, isStaff, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { cents } from '../billing/billing.db.js';
import { studentNotFound } from '../people/people.db.js';
import { fromDbDate, iso, toDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { invalidField } from '../students/students.rules.js';

const DELIVERY_SELECT = {
  id: true,
  studentId: true,
  siteId: true,
  chargeId: true,
  deliveredOn: true,
  items: true,
  receivedBy: true,
  notes: true,
  revokedAt: true,
  revokeReason: true,
  createdAt: true,
  deliveredBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.UniformDeliverySelect;

type DeliveryRow = Prisma.UniformDeliveryGetPayload<{ select: typeof DELIVERY_SELECT }>;

/** `staff = false` (families) hides internal notes and who handed it over. */
function toDto(row: DeliveryRow, staff: boolean): UniformDeliveryDto {
  return {
    id: row.id,
    studentId: row.studentId,
    chargeId: row.chargeId,
    deliveredOn: fromDbDate(row.deliveredOn),
    items: row.items,
    receivedBy: row.receivedBy,
    notes: staff ? row.notes : null,
    deliveredBy: staff ? row.deliveredBy : null,
    revokedAt: iso(row.revokedAt),
    revokeReason: staff ? row.revokeReason : null,
    createdAt: row.createdAt.toISOString(),
  };
}

const deliveryNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Uniform delivery not found.' });

const alreadyDelivered = () =>
  new AppException(HttpStatus.CONFLICT, 'UNIFORM_ALREADY_DELIVERED', {
    detail: 'The uniform of this charge was already delivered.',
  });

/**
 * B13 uniform deliveries (client feedback of 16-nov-2026): a record of the hand-over so nobody
 * argues later whether the uniform was delivered. Independent of the payment (it may be handed
 * over with a balance owed). Never deleted: a mistake is revoked with a reason.
 */
@Injectable()
export class UniformsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Staff in scope, the student's guardians and the student (read-only). */
  async ofStudent(ctx: AccessContext, studentId: string): Promise<StudentUniformDto> {
    const db = this.prisma.client;
    const student = await db.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true },
    });
    if (!student) throw studentNotFound();
    const [rows, pending] = await Promise.all([
      db.uniformDelivery.findMany({
        where: { studentId },
        orderBy: [{ deliveredOn: 'desc' }, { id: 'desc' }],
        take: 50,
        select: DELIVERY_SELECT,
      }),
      db.charge.findMany({
        where: {
          studentId,
          concept: 'UNIFORM',
          status: { in: ['PENDING', 'PARTIALLY_PAID', 'PAID'] },
          uniformDeliveries: { none: { revokedAt: null } },
        },
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
        select: { id: true, description: true, amount: true, discount: true, amountPaid: true },
      }),
    ]);
    const staff = isStaff(ctx);
    return {
      studentId,
      status:
        pending.length > 0 ? 'PENDING' : rows.some((r) => !r.revokedAt) ? 'DELIVERED' : 'NONE',
      pendingCharges: pending.map((c) => ({
        id: c.id,
        description: c.description,
        balance: centsToMoney(cents(c.amount) - cents(c.discount) - cents(c.amountPaid)),
      })),
      deliveries: rows.map((r) => toDto(r, staff)),
    };
  }

  async deliver(
    ctx: AccessContext,
    studentId: string,
    input: UniformDeliveryCreateData,
    meta: RequestMeta,
  ): Promise<UniformDeliveryDto> {
    const db = this.prisma.client;
    const today = limaClock(this.clock.now()).date;
    const deliveredOn = input.deliveredOn ?? today;
    if (deliveredOn > today) throw invalidField('deliveredOn', 'must not be in the future');
    if (deliveredOn < addDaysIso(today, -UNIFORM_DELIVERY_MAX_DAYS_BACK)) {
      throw invalidField(
        'deliveredOn',
        `must be within the last ${UNIFORM_DELIVERY_MAX_DAYS_BACK} days`,
      );
    }
    const student = await db.student.findFirst({
      where: { AND: [{ id: studentId }, scopeWhere(ctx)], deletedAt: null },
      select: { id: true, siteId: true },
    });
    if (!student) throw studentNotFound();
    try {
      const row = await db.$transaction(async (tx) => {
        if (input.chargeId) {
          // Lock the charge: two admins delivering the same uniform at once serialize here.
          await tx.$queryRaw`SELECT id FROM charges WHERE id = ${input.chargeId}::uuid FOR UPDATE`;
          const charge = await tx.charge.findFirst({
            where: { id: input.chargeId, studentId: student.id, concept: 'UNIFORM' },
            select: { status: true, uniformDeliveries: { where: { revokedAt: null }, take: 1 } },
          });
          if (!charge || charge.status === 'WAIVED' || charge.status === 'CANCELLED') {
            throw invalidField('chargeId', 'is not a uniform charge of this student');
          }
          if (charge.uniformDeliveries.length > 0) throw alreadyDelivered();
        }
        const created = await tx.uniformDelivery.create({
          data: {
            studentId: student.id,
            siteId: student.siteId,
            chargeId: input.chargeId ?? null,
            deliveredOn: toDbDate(deliveredOn),
            items: input.items,
            receivedBy: input.receivedBy ?? null,
            notes: input.notes ?? null,
            deliveredById: ctx.userId,
          },
          select: DELIVERY_SELECT,
        });
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'UNIFORM_DELIVERED',
            entity: 'uniform_delivery',
            entityId: created.id,
            siteId: created.siteId,
            // Ids, date and items only: who received it is a personal name.
            after: {
              studentId: student.id,
              chargeId: created.chargeId,
              deliveredOn,
              items: created.items,
            },
          },
          meta,
        );
        return created;
      });
      return toDto(row, true);
    } catch (error) {
      // Partial unique index `uniform_deliveries_live_charge_key` (race outside the row lock).
      if ((error as { code?: string }).code === 'P2002') throw alreadyDelivered();
      throw error;
    }
  }

  async revoke(
    ctx: AccessContext,
    id: string,
    input: UniformDeliveryRevokeData,
    meta: RequestMeta,
  ): Promise<UniformDeliveryDto> {
    const now = this.clock.now();
    const row = await this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM uniform_deliveries WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.uniformDelivery.findFirst({
        where: { AND: [{ id }, scopeWhere(ctx)] },
        select: { revokedAt: true, siteId: true, studentId: true },
      });
      if (!before) throw deliveryNotFound();
      if (before.revokedAt) {
        throw new AppException(HttpStatus.CONFLICT, 'DELIVERY_REVOKED', {
          detail: 'This delivery was already revoked.',
        });
      }
      const after = await tx.uniformDelivery.update({
        where: { id },
        data: { revokedAt: now, revokedById: ctx.userId, revokeReason: input.reason },
        select: DELIVERY_SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'uniform_delivery',
          entityId: id,
          siteId: before.siteId,
          before: { revoked: false },
          after: { revoked: true, reason: input.reason, studentId: before.studentId },
        },
        meta,
      );
      return after;
    });
    return toDto(row, true);
  }
}
