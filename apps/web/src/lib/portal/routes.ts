import { z } from 'zod';

/**
 * Family portal (F9). Static pages: the child goes in `?id=` (record) or in the hash (QR). The
 * QR page is precached by the service worker, and a precached URL must not carry a query string,
 * so its student travels as `#<id>` (never sent to the server or the service worker).
 */
export const PORTAL_HREF = '/portal';
export const PORTAL_QR_HREF = '/portal/qr';
export const PORTAL_PROFILE_HREF = '/portal/perfil';

export function childHref(studentId: string): string {
  return `${PORTAL_HREF}/alumno?id=${encodeURIComponent(studentId)}`;
}

export function childQrHref(studentId: string): string {
  return `${PORTAL_QR_HREF}#${encodeURIComponent(studentId)}`;
}

const Id = z.uuid();

/** `#<uuid>` → the id in lower case; anything else is ignored (never sent to the API). */
export function readHashId(hash: string): string | null {
  const parsed = Id.safeParse(hash.replace(/^#/, ''));
  return parsed.success ? parsed.data.toLowerCase() : null;
}
