import { Prisma } from '@alq/database';
import type { GroupCreateData, GroupDto, GroupListQuery, GroupUpdateData, Page } from '@alq/shared';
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
import { assertActiveSite, type Tx } from '../people/people.db.js';
import { auditDiff } from '../people/people.mapper.js';
import { assertSystemAdmin, withDeleted } from '../people/people-scope.js';
import { targetSiteOf } from '../students/students.rules.js';
import { countOpenEnrollments, groupNotFound, lockGroup, toDbTime } from './catalog.db.js';
import {
  GROUP_SELECT,
  groupSnapshot,
  readGroup as read,
  scheduleSnapshot,
  toGroupDto,
} from './groups.mapper.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

export function groupNameTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'GROUP_NAME_TAKEN', {
    detail: 'The site already has a group with this name (it may be deleted: restore it).',
    errors: [{ path: 'name', message: 'is already used in this site' }],
  });
}

/**
 * Groups (categories/teams) of a site with their weekly schedule. Staff in site scope only
 * (families read their schedule through `/students/:id/schedule`). Out of scope = 404.
 * Schedules → GroupSchedulesService.
 */
@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: AccessContext, query: GroupListQuery): Promise<Page<GroupDto>> {
    const q = query.q;
    const where: Prisma.GroupWhereInput = {
      AND: [
        scopeWhere(ctx),
        withDeleted(ctx, query.includeDeleted) ? {} : { deletedAt: null },
        query.weekday ? { schedules: { some: { weekday: query.weekday } } } : {},
        query.coach === 'missing' ? { coachName: null } : {},
        q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { category: { contains: q, mode: 'insensitive' } },
                { coachName: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {},
      ],
      status: query.status,
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.group.count({ where }),
      this.prisma.client.group.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: GROUP_SELECT,
      }),
    ]);
    return { items: rows.map(toGroupDto), page: query.page, pageSize: query.pageSize, total };
  }

  async findOne(ctx: AccessContext, id: string): Promise<GroupDto> {
    const row = await this.prisma.client.group.findFirst({
      where: {
        AND: [{ id }, scopeWhere(ctx)],
        ...(ctx.role === 'SYSTEM_ADMIN' ? {} : { deletedAt: null }),
      },
      select: GROUP_SELECT,
    });
    if (!row) throw groupNotFound();
    return toGroupDto(row);
  }

  async create(ctx: AccessContext, input: GroupCreateData, meta: RequestMeta): Promise<GroupDto> {
    const siteId = targetSiteOf(ctx, input.siteId);
    assertSiteAccess(ctx, siteId);
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await assertActiveSite(tx, siteId);
        await assertNameFree(tx, siteId, input.name);
        const group = await tx.group.create({
          data: {
            siteId,
            name: input.name,
            category: input.category ?? null,
            minBirthYear: input.minBirthYear ?? null,
            maxBirthYear: input.maxBirthYear ?? null,
            coachName: input.coachName ?? null,
            capacity: input.capacity ?? null,
            schedules: {
              create: input.schedules.map((s) => ({
                weekday: s.weekday,
                startTime: toDbTime(s.startTime),
                endTime: toDbTime(s.endTime),
                location: s.location ?? null,
              })),
            },
          },
          select: { id: true },
        });
        const row = await read(tx, group.id);
        const dto = toGroupDto(row);
        await this.record(tx, ctx, meta, {
          action: 'CREATE',
          entity: 'group',
          entityId: group.id,
          siteId,
          after: { ...groupSnapshot(row), schedules: dto.schedules.map(scheduleSnapshot) },
        });
        return dto;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw groupNameTaken();
      throw error;
    }
  }

  async update(
    ctx: AccessContext,
    id: string,
    input: GroupUpdateData,
    meta: RequestMeta,
  ): Promise<GroupDto> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const locked = await lockGroup(tx, ctx, id);
        const before = await read(tx, id);
        const minBirthYear =
          input.minBirthYear === undefined ? before.minBirthYear : input.minBirthYear;
        const maxBirthYear =
          input.maxBirthYear === undefined ? before.maxBirthYear : input.maxBirthYear;
        if (minBirthYear != null && maxBirthYear != null && minBirthYear > maxBirthYear) {
          throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
            detail: 'The request contains invalid fields.',
            errors: [{ path: 'minBirthYear', message: 'must not be after maxBirthYear' }],
          });
        }
        if (input.name && input.name !== before.name) {
          await assertNameFree(tx, locked.siteId, input.name, id);
        }
        if (input.capacity != null && input.capacity < before._count.enrollments) {
          throw new AppException(HttpStatus.CONFLICT, 'GROUP_FULL', {
            detail: 'The capacity cannot be below the open enrollments of the group.',
            extensions: { openEnrollments: before._count.enrollments },
          });
        }
        if (input.status === 'ACTIVE' && before.status !== 'ACTIVE') {
          await assertActiveSite(tx, locked.siteId);
        }
        await tx.group.update({
          where: { id },
          data: {
            name: input.name,
            category: input.category,
            minBirthYear: input.minBirthYear,
            maxBirthYear: input.maxBirthYear,
            coachName: input.coachName,
            capacity: input.capacity,
            status: input.status,
          },
        });
        const after = await read(tx, id);
        const diff = auditDiff(groupSnapshot(before), groupSnapshot(after));
        if (Object.keys(diff.after).length > 0) {
          await this.record(tx, ctx, meta, {
            action: 'UPDATE',
            entity: 'group',
            entityId: id,
            siteId: locked.siteId,
            before: diff.before,
            after: diff.after,
          });
        }
        return toGroupDto(after);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw groupNameTaken();
      throw error;
    }
  }

  /** Soft delete (status INACTIVE), only without open enrollments. */
  async remove(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      const locked = await lockGroup(tx, ctx, id);
      const open = await countOpenEnrollments(tx, { groupId: id });
      if (open > 0) {
        throw new AppException(HttpStatus.CONFLICT, 'GROUP_HAS_ACTIVE_ENROLLMENTS', {
          detail: 'End the open (active or paused) enrollments of this group first.',
          extensions: { openEnrollments: open },
        });
      }
      const now = new Date();
      await tx.group.update({ where: { id }, data: { deletedAt: now, status: 'INACTIVE' } });
      await this.record(tx, ctx, meta, {
        action: 'DELETE',
        entity: 'group',
        entityId: id,
        siteId: locked.siteId,
        before: { status: locked.status, deletedAt: null },
        after: { status: 'INACTIVE', deletedAt: now.toISOString() },
      });
    });
  }

  /** SYSTEM_ADMIN only. Comes back INACTIVE (re-activated explicitly with PATCH). */
  async restore(ctx: AccessContext, id: string, meta: RequestMeta): Promise<GroupDto> {
    assertSystemAdmin(ctx);
    return this.prisma.client.$transaction(async (tx) => {
      const locked = await lockGroup(tx, ctx, id, 'deleted');
      const site = await tx.site.findUniqueOrThrow({
        where: { id: locked.siteId },
        select: { deletedAt: true },
      });
      if (site.deletedAt) {
        throw new AppException(HttpStatus.CONFLICT, 'SITE_NOT_ACTIVE', {
          detail: 'Restore the site of this group first.',
        });
      }
      await tx.group.update({ where: { id }, data: { deletedAt: null, status: 'INACTIVE' } });
      await this.record(tx, ctx, meta, {
        action: 'RESTORE',
        entity: 'group',
        entityId: id,
        siteId: locked.siteId,
        before: { deletedAt: locked.deletedAt?.toISOString() ?? null },
        after: { deletedAt: null, status: 'INACTIVE' },
      });
      return toGroupDto(await read(tx, id));
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}

/** Names are unique per site (deleted groups included), compared case-insensitively. */
async function assertNameFree(tx: Tx, siteId: string, name: string, exceptId?: string) {
  const taken = await tx.group.findFirst({
    where: {
      siteId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (taken) throw groupNameTaken();
}
