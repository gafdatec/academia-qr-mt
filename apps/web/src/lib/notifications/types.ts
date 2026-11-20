import type { NotificationDto, NotificationPageDto } from '@alq/shared';

/**
 * In-app notifications (B11 `/notifications`, ARQUITECTURA §7.4). The contract lives in
 * `@alq/shared`; these aliases keep the web names short.
 */
export type NotificationItem = NotificationDto;
export type NotificationPage = NotificationPageDto;
export type { NotificationTypeName } from '@alq/shared';

export type NotificationFilter = 'all' | 'unread';

/**
 * Where the notices are read. Admin: the active site of the selector (`x-site-id`; `null` =
 * every site in scope). Portal: families never send `x-site-id` (the API answers 403).
 */
export type NotificationScope =
  | { area: 'admin'; siteId: string | null }
  | { area: 'portal'; siteId?: undefined };
