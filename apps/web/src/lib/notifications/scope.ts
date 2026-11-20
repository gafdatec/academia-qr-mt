'use client';

import { useMemo } from 'react';
import { useActiveSite } from '../site/site-context';
import type { NotificationScope } from './types';

/** Admin notices follow the site selector (`null` = every site in scope). */
export function useAdminNotificationScope(): NotificationScope {
  const { siteId } = useActiveSite();
  return useMemo(() => ({ area: 'admin', siteId }), [siteId]);
}

export const PORTAL_SCOPE: NotificationScope = { area: 'portal' };
