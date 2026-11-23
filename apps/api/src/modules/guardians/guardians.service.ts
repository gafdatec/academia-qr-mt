import type { Prisma } from '@alq/database';
import {
  type GuardianDto,
  type GuardianListQuery,
  type GuardianLookupQuery,
  type GuardianLookupResponse,
  type Page,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, isStaff } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import {
  deactivateAccount,
  guardianNotFound,
  lockGuardian,
  personAnonymized,
  type Tx,
} from '../people/people.db.js';
import {
  assertStaffCaller,
  assertSystemAdmin,
  childVisibleWhere,
  guardianVisibleWhere,
  ownGuardianId,
  withDeleted,
} from '../people/people-scope.js';
import { guardianSelect, toGuardianDto } from './guardians.mapper.js';

/**
 * Guardians (apoderados). Not bound to a site: staff see them through their live children in
 * scope; a guardian sees and edits (part of) their own profile via `/guardians/me`. They are
 * created with a student (StudentsService / StudentGuardiansService), never on their own.
 */
@Injectable()
export class GuardiansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: AccessContext, query: GuardianListQuery): Promise<Page<GuardianDto>> {
    const q = query.q;
    const where: Prisma.GuardianWhereInput = {
      AND: [
        guardianVisibleWhere(ctx),
        withDeleted(ctx, query.includeDeleted) ? {} : { deletedAt: null },
        query.consent === 'pending' ? { dataConsentAt: null } : {},
        q
          ? {
              OR: [
                { firstName: { contains: q, mode: 'insensitive' } },
                { lastName: { contains: q, mode: 'insensitive' } },
                { documentNumber: { contains: q.toUpperCase() } },
                { phone: { contains: q } },
                { email: { contains: q.toLowerCase() } },
              ],
            }
          : {},
      ],
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.guardian.count({ where }),
      this.prisma.client.guardian.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: guardianSelect(childVisibleWhere(ctx)),
      }),
    ]);
    const view = isStaff(ctx) ? 'staff' : 'self';
    return {
      items: rows.map((r) => toGuardianDto(r, view)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async findOne(ctx: AccessContext, id: string): Promise<GuardianDto> {
    const row = await this.prisma.client.guardian.findFirst({
      where: {
        AND: [{ id }, guardianVisibleWhere(ctx)],
        ...(ctx.role === 'SYSTEM_ADMIN' ? {} : { deletedAt: null }),
      },
      select: guardianSelect(childVisibleWhere(ctx)),
    });
    if (!row) throw guardianNotFound();
    return toGuardianDto(row, isStaff(ctx) ? 'staff' : 'self');
  }

  /** The caller's own guardian profile (GUARDIAN role only). */
  async me(ctx: AccessContext): Promise<GuardianDto> {
    return this.findOne(ctx, ownGuardianId(ctx));
  }

  /** Exact match by document, name only: lets staff confirm a person before linking them. */
  async lookup(ctx: AccessContext, query: GuardianLookupQuery): Promise<GuardianLookupResponse> {
    assertStaffCaller(ctx);
    const row = await this.prisma.client.guardian.findFirst({
      where: {
        documentType: query.documentType,
        documentNumber: query.documentNumber,
        deletedAt: null,
      },
      select: { firstName: true, lastName: true },
    });
    return { found: row !== null, guardian: row };
  }

  /** Soft delete, only once no live student is linked (staff never see orphans otherwise). */
  async remove(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    assertStaffCaller(ctx);
    await this.prisma.client.$transaction(async (tx) => {
      await lockGuardian(tx, ctx, id);
      const children = await tx.studentGuardian.count({
        where: { guardianId: id, student: { deletedAt: null } },
      });
      if (children > 0) {
        throw new AppException(HttpStatus.CONFLICT, 'GUARDIAN_HAS_STUDENTS', {
          detail: 'Unlink this guardian from their students first.',
          extensions: { students: children },
        });
      }
      const row = await tx.guardian.findUniqueOrThrow({ where: { id }, select: { userId: true } });
      const now = new Date();
      await tx.guardian.update({ where: { id }, data: { deletedAt: now } });
      const account = await deactivateAccount(tx, row.userId, now);
      await this.record(tx, ctx, meta, {
        action: 'DELETE',
        entity: 'guardian',
        entityId: id,
        before: { deletedAt: null },
        after: { deletedAt: now.toISOString(), ...account },
      });
    });
  }

  /** SYSTEM_ADMIN only. The portal account stays INACTIVE until staff switch it on. */
  async restore(ctx: AccessContext, id: string, meta: RequestMeta): Promise<GuardianDto> {
    assertSystemAdmin(ctx);
    return this.prisma.client.$transaction(async (tx) => {
      await lockGuardian(tx, ctx, id, 'deleted');
      const { anonymizedAt } = await tx.guardian.findUniqueOrThrow({
        where: { id },
        select: { anonymizedAt: true },
      });
      if (anonymizedAt) throw personAnonymized();
      const row = await tx.guardian.update({
        where: { id },
        data: { deletedAt: null },
        select: guardianSelect(childVisibleWhere(ctx)),
      });
      await this.record(tx, ctx, meta, {
        action: 'RESTORE',
        entity: 'guardian',
        entityId: id,
        before: { deleted: true },
        after: { deletedAt: null },
      });
      return toGuardianDto(row, 'staff');
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
