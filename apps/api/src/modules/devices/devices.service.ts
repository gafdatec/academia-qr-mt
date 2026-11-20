import type { Prisma } from '@alq/database';
import type { DeviceListQuery, Page, RegisterDeviceInput } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, assertSiteAccess } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

const DEVICE_SELECT = {
  id: true,
  label: true,
  userId: true,
  siteId: true,
  lastSeenAt: true,
  lastSyncAt: true,
  revokedAt: true,
  createdAt: true,
  user: { select: { firstName: true, lastName: true, role: true } },
  site: { select: { code: true, name: true } },
} satisfies Prisma.DeviceSelect;

export type DeviceView = Prisma.DeviceGetPayload<{ select: typeof DEVICE_SELECT }>;

function revoked(): AppException {
  return new AppException(HttpStatus.FORBIDDEN, 'DEVICE_REVOKED', {
    detail: 'This device has been revoked. Contact the administrator.',
  });
}

/**
 * Phones/browsers that work offline (scanner PWA). The client generates the id (UUID v7);
 * registering is idempotent for the same user. Revoked devices can never sync again (B9).
 */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async register(
    ctx: AccessContext,
    input: RegisterDeviceInput,
    meta: RequestMeta,
  ): Promise<DeviceView> {
    const siteId = input.siteId ?? ctx.activeSiteId;
    if (siteId) assertSiteAccess(ctx, siteId);

    return this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.device.findUnique({
        where: { id: input.id },
        select: { userId: true, revokedAt: true },
      });
      if (existing && existing.userId !== ctx.userId) {
        throw new AppException(HttpStatus.CONFLICT, 'DEVICE_CONFLICT', {
          detail: 'This device id is registered to another user.',
        });
      }
      if (existing?.revokedAt) throw revoked();

      const data = {
        label: input.label,
        siteId,
        userAgent: meta.userAgent,
        lastSeenAt: new Date(),
      };
      if (existing) {
        return tx.device.update({ where: { id: input.id }, data, select: DEVICE_SELECT });
      }
      const device = await tx.device.create({
        data: { id: input.id, userId: ctx.userId, ...data },
        select: DEVICE_SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'CREATE',
          entity: 'device',
          entityId: device.id,
          siteId,
          after: { label: device.label, siteId },
        },
        meta,
      );
      return device;
    });
  }

  /** SITE_ADMIN: own devices. SYSTEM/GENERAL_ADMIN: all, with optional filters. */
  async list(ctx: AccessContext, query: DeviceListQuery): Promise<Page<DeviceView>> {
    const where: Prisma.DeviceWhereInput = {
      ...(ctx.allSites ? { userId: query.userId } : { userId: ctx.userId }),
      siteId: query.siteId,
      ...(query.includeRevoked === 'true' ? {} : { revokedAt: null }),
    };
    const [total, items] = await this.prisma.client.$transaction([
      this.prisma.client.device.count({ where }),
      this.prisma.client.device.findMany({
        where,
        orderBy: [{ lastSeenAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: DEVICE_SELECT,
      }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  /** Idempotent. Audited as DEVICE_REVOKED. */
  async revoke(ctx: AccessContext, id: string, meta: RequestMeta): Promise<DeviceView> {
    return this.prisma.client.$transaction(async (tx) => {
      const device = await tx.device.findUnique({
        where: { id },
        select: { revokedAt: true, siteId: true },
      });
      if (!device)
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Device not found.' });
      if (device.revokedAt)
        return tx.device.findUniqueOrThrow({ where: { id }, select: DEVICE_SELECT });
      const now = new Date();
      const updated = await tx.device.update({
        where: { id },
        data: { revokedAt: now },
        select: DEVICE_SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'DEVICE_REVOKED',
          entity: 'device',
          entityId: id,
          siteId: device.siteId,
          before: { revokedAt: null },
          after: { revokedAt: now },
        },
        meta,
      );
      return updated;
    });
  }

  /** For offline sync (B9): throws 403 DEVICE_REVOKED unless the device is live and owned. */
  async assertUsable(deviceId: string, userId: string): Promise<void> {
    const device = await this.prisma.client.device.findUnique({
      where: { id: deviceId },
      select: { userId: true, revokedAt: true },
    });
    if (!device || device.userId !== userId || device.revokedAt) throw revoked();
  }
}
