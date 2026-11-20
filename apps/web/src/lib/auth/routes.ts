import type { UserRole } from '@alq/shared';

export const ROUTES = {
  login: '/ingresar',
  forgotPassword: '/olvide-contrasena',
  /** Fixed by the API: the reset email links to `APP_URL/restablecer-contrasena?token=…` (B4). */
  resetPassword: '/restablecer-contrasena',
  changePassword: '/cambiar-contrasena',
  admin: '/admin',
  portal: '/portal',
} as const;

export type Area = 'admin' | 'portal';

const STAFF_ROLES: ReadonlySet<UserRole> = new Set(['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN']);

export function areaForRole(role: UserRole): Area {
  return STAFF_ROLES.has(role) ? 'admin' : 'portal';
}

export function homeForRole(role: UserRole): string {
  return areaForRole(role) === 'admin' ? ROUTES.admin : ROUTES.portal;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  SYSTEM_ADMIN: 'Administrador del sistema',
  GENERAL_ADMIN: 'Administrador general',
  SITE_ADMIN: 'Administrador de local',
  GUARDIAN: 'Apoderado',
  STUDENT: 'Alumno',
};

function pathArea(path: string): Area | null {
  if (path === ROUTES.admin || path.startsWith(`${ROUTES.admin}/`)) return 'admin';
  if (path === ROUTES.portal || path.startsWith(`${ROUTES.portal}/`)) return 'portal';
  return null;
}

/**
 * Only printable ASCII is valid in `next`: backslashes (`/\evil.com`), whitespace, control
 * characters and every non-ASCII code point are rejected. The last rule closes homoglyph tricks
 * such as the fullwidth solidus U+FF0F or the division slash U+2215, which some parsers fold
 * into `/` (all our routes are ASCII; a legitimate non-ASCII path arrives percent-encoded).
 */
function hasUnsafeChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\\' || code <= 0x20 || code >= 0x7f) return true;
  }
  return false;
}

/**
 * Validates a `?next=` value (open-redirect safe): only same-site absolute paths inside the
 * role's own area are kept; anything else returns null so the caller uses the role's home.
 */
export function safeNextPath(raw: string | null | undefined, role: UserRole): string | null {
  if (!raw || raw.length > 512) return null;
  // Must be a plain path: no scheme, no protocol-relative `//`, no backslashes or control chars.
  if (!raw.startsWith('/') || raw.startsWith('//') || hasUnsafeChars(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, 'http://local.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'http://local.invalid') return null;
  if (pathArea(url.pathname) !== areaForRole(role)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Where to go right after a successful login (or after the forced password change). */
export function postLoginPath(
  me: { role: UserRole; mustChangePassword: boolean },
  next: string | null,
): string {
  const target = safeNextPath(next, me.role) ?? homeForRole(me.role);
  if (me.mustChangePassword) {
    return `${ROUTES.changePassword}?next=${encodeURIComponent(target)}`;
  }
  return target;
}

/** Login URL that brings the user back to `currentPath` after signing in. */
export function loginPathFor(currentPath: string): string {
  return pathArea(currentPath)
    ? `${ROUTES.login}?next=${encodeURIComponent(currentPath)}`
    : ROUTES.login;
}
