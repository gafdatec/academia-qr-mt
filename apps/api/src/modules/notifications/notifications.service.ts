import type { NotificationListQuery, NotificationPageDto, UnreadCountDto } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { NOTIFICATION_SELECT, ownWhere, toNotificationDto } from './notifications.mapper.js';

/** In-app notifications of the caller (bell for staff, portal for families). */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: AccessContext, query: NotificationListQuery): Promise<NotificationPageDto> {
    const db = this.prisma.client;
    const scope = ownWhere(ctx);
    const where = query.unread ? { ...scope, readAt: null } : scope;
    const [rows, total, unread] = await Promise.all([
      db.notification.findMany({
        where,
        select: NOTIFICATION_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      db.notification.count({ where }),
      db.notification.count({ where: { ...scope, readAt: null } }),
    ]);
    return {
      items: rows.map(toNotificationDto),
      total,
      unread,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async unreadCount(ctx: AccessContext): Promise<UnreadCountDto> {
    const unread = await this.prisma.client.notification.count({
      where: { ...ownWhere(ctx), readAt: null },
    });
    return { unread };
  }

  /** Idempotent. Someone else's (or unknown) id → 404, never revealing that it exists. */
  async markRead(ctx: AccessContext, id: string): Promise<void> {
    const db = this.prisma.client;
    const { count } = await db.notification.updateMany({
      where: { id, userId: ctx.userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (count > 0) return;
    const own = await db.notification.findFirst({
      where: { id, userId: ctx.userId },
      select: { id: true },
    });
    if (!own) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', {
        detail: 'Notification not found.',
      });
    }
  }

  async markAllRead(ctx: AccessContext): Promise<void> {
    await this.prisma.client.notification.updateMany({
      where: { ...ownWhere(ctx), readAt: null },
      data: { readAt: new Date() },
    });
  }
}
