import { Prisma } from '@alq/database';
import type { Page, SiteCreateData, SiteDto, SiteListQuery, SiteUpdateData } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { diffSite, SITE_SELECT, type SiteRow, toDecimal, toSiteDto } from './sites.mapper.js';

type Tx = Prisma.TransactionClient;

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Site not found.' });
}

/**
 * Sites (locales). Reads are scoped by the AccessContext (SITE_ADMIN: only assigned,
 * non-deleted sites); writes are SYSTEM_ADMIN only (permission matrix) and audited in the
 * same transaction. Out-of-scope ids answer 404, never 403 (no enumeration).
 */
@Injectable()
export class SitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Rows the caller may see. Deleted rows only for SYSTEM_ADMIN and only when asked. */
  private visible(ctx: AccessContext, withDeleted: boolean): Prisma.SiteWhereInput {
    return {
      ...(withDeleted && ctx.role === 'SYSTEM_ADMIN' ? {} : { deletedAt: null }),
      ...(ctx.allSites ? {} : { id: { in: ctx.siteIds } }),
    };
  }

  async list(ctx: AccessContext, query: SiteListQuery): Promise<Page<SiteDto>> {
    const where: Prisma.SiteWhereInput = {
      ...this.visible(ctx, query.includeDeleted),
      status: query.status,
      OR: query.q
        ? [
            { name: { contains: query.q, mode: 'insensitive' } },
            { code: { contains: query.q, mode: 'insensitive' } },
            { district: { contains: query.q, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.site.count({ where }),
      this.prisma.client.site.findMany({
        where,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: SITE_SELECT,
      }),
    ]);
    return { items: rows.map(toSiteDto), page: query.page, pageSize: query.pageSize, total };
  }

  async findOne(ctx: AccessContext, id: string): Promise<SiteDto> {
    const row = await this.prisma.client.site.findFirst({
      // AND, not spread: the scope filter also constrains `id` and must not replace it.
      where: { AND: [{ id }, this.visible(ctx, true)] },
      select: SITE_SELECT,
    });
    if (!row) throw notFound();
    return toSiteDto(row);
  }

  async create(ctx: AccessContext, input: SiteCreateData, meta: RequestMeta): Promise<SiteDto> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const row = await tx.site.create({
          data: {
            ...input,
            latitude: toDecimal(input.latitude),
            longitude: toDecimal(input.longitude),
          },
          select: SITE_SELECT,
        });
        // Gap-free receipt counter for this site (B10), created with the site.
        await tx.sequence.create({ data: { siteId: row.id, name: 'receipt', value: 0 } });
        const dto = toSiteDto(row);
        await this.record(tx, ctx, 'CREATE', row.id, null, dto, meta);
        return dto;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppException(HttpStatus.CONFLICT, 'SITE_CODE_TAKEN', {
          detail: 'Another site already uses this code.',
          errors: [{ path: 'code', message: 'is already taken' }],
        });
      }
      throw error;
    }
  }

  /** Partial update. A patch that changes nothing returns the site untouched and is not audited. */
  async update(
    ctx: AccessContext,
    id: string,
    input: SiteUpdateData,
    meta: RequestMeta,
  ): Promise<SiteDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const before = toSiteDto(await this.lock(tx, id, 'active'));
      const candidate: SiteDto = { ...before, ...input };
      const diff = diffSite(before, candidate);
      if (Object.keys(diff.after).length === 0) return before;

      const data: Prisma.SiteUpdateInput = { ...input };
      if ('latitude' in input) data.latitude = toDecimal(input.latitude);
      if ('longitude' in input) data.longitude = toDecimal(input.longitude);
      const row = await tx.site.update({ where: { id }, data, select: SITE_SELECT });
      const after = toSiteDto(row);
      const changed = diffSite(before, after);
      await this.record(tx, ctx, 'UPDATE', id, changed.before, changed.after, meta);
      return after;
    });
  }

  /** Soft delete. Blocked while the site still has active students. */
  async remove(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      const site = await this.lock(tx, id, 'active');
      const activeStudents = await tx.student.count({
        where: { siteId: id, deletedAt: null, status: 'ACTIVE' },
      });
      if (activeStudents > 0) {
        throw new AppException(HttpStatus.CONFLICT, 'SITE_HAS_ACTIVE_STUDENTS', {
          detail: 'Move or withdraw the active students of this site first.',
          extensions: { activeStudents },
        });
      }
      const deletedAt = new Date();
      await tx.site.update({ where: { id }, data: { deletedAt, status: 'INACTIVE' } });
      await this.record(
        tx,
        ctx,
        'DELETE',
        id,
        { status: site.status, deletedAt: null },
        { status: 'INACTIVE', deletedAt: deletedAt.toISOString() },
        meta,
      );
    });
  }

  /** Brings a soft-deleted site back as INACTIVE (it is re-activated explicitly with PATCH). */
  async restore(ctx: AccessContext, id: string, meta: RequestMeta): Promise<SiteDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const site = await this.lock(tx, id, 'deleted');
      const row = await tx.site.update({
        where: { id },
        data: { deletedAt: null, status: 'INACTIVE' },
        select: SITE_SELECT,
      });
      await this.record(
        tx,
        ctx,
        'RESTORE',
        id,
        { deletedAt: site.deletedAt?.toISOString() ?? null },
        { deletedAt: null, status: 'INACTIVE' },
        meta,
      );
      return toSiteDto(row);
    });
  }

  /**
   * Locks the row (SELECT … FOR UPDATE) inside the transaction so concurrent writes on the same
   * site serialize, then reads it. 404 when it does not exist or is not in the expected state.
   */
  private async lock(tx: Tx, id: string, state: 'active' | 'deleted'): Promise<SiteRow> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM sites WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) throw notFound();
    const row = await tx.site.findUniqueOrThrow({ where: { id }, select: SITE_SELECT });
    const deleted = row.deletedAt !== null;
    if (deleted !== (state === 'deleted')) throw notFound();
    return row;
  }

  private record(
    tx: Tx,
    ctx: AccessContext,
    action: 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE',
    siteId: string,
    before: object | null,
    after: object,
    meta: RequestMeta,
  ): Promise<void> {
    return this.audit.record(
      tx,
      { userId: ctx.userId, role: ctx.role },
      {
        action,
        entity: 'site',
        entityId: siteId,
        siteId,
        before: before as Record<string, unknown> | null,
        after: after as Record<string, unknown>,
      },
      meta,
    );
  }
}
