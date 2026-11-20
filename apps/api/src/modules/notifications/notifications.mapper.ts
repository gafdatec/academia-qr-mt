import type { NotificationDto, NotificationTypeName } from '@alq/shared';
import type { AccessContext } from '../../common/auth/access-context.js';
import { isStaff } from '../../common/auth/access-context.js';

export const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  siteId: true,
  data: true,
  readAt: true,
  createdAt: true,
} as const;

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  siteId: string | null;
  data: unknown;
  readAt: Date | null;
  createdAt: Date;
}

export function toNotificationDto(row: NotificationRow): NotificationDto {
  const data =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data)
      ? (row.data as Record<string, unknown>)
      : null;
  return {
    id: row.id,
    type: row.type as NotificationTypeName,
    title: row.title,
    body: row.body,
    siteId: row.siteId,
    data,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Own notifications only. Staff with an active site (`x-site-id`, or the single site of a
 * SITE_ADMIN) see that site's notices plus the ones without a site.
 */
export function ownWhere(ctx: AccessContext) {
  const site =
    isStaff(ctx) && ctx.activeSiteId
      ? { OR: [{ siteId: ctx.activeSiteId }, { siteId: null }] }
      : {};
  return { userId: ctx.userId, ...site };
}
