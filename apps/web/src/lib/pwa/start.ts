import type { MeResponse } from '@alq/shared';
import { homeForRole, ROUTES } from '@/lib/auth/routes';
import { FAMILY_OFFLINE_ROUTE, isFamily, takesAttendance } from '@/lib/offline/session-cache';

/**
 * Where the installed app opens (manifest `start_url`, decision 22). A separate route keeps `/`
 * as it was for the browser; this one is precached, so it also routes without a connection
 * (with the session copy kept on the phone, F7/F9).
 */
export const APP_START_PATH = '/inicio';

/** The scanner works offline for staff who take attendance (F7). */
export const SCANNER_PATH = '/admin/escaner';

/**
 * - staff who take attendance → the scanner (the reason the app is on their phone)
 * - other staff → their panel
 * - families → the QR of their children (also saved for offline use, F9)
 * - nobody signed in → the login page
 */
export function appStartPath(me: Pick<MeResponse, 'role'> | null): string {
  if (!me) return ROUTES.login;
  if (takesAttendance(me)) return SCANNER_PATH;
  if (isFamily(me)) return FAMILY_OFFLINE_ROUTE;
  return homeForRole(me.role);
}
