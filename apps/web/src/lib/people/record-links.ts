import { z } from 'zod';

/**
 * Records open on static pages with the id in the query string (`/admin/alumnos/ficha?id=…`):
 * pages stay prerendered shells (F7 precaches them) and the data comes from the API.
 */
export const STUDENTS_HREF = '/admin/alumnos';
export const GUARDIANS_HREF = '/admin/apoderados';
/** F17: the guardians list filtered to those without the data consent (`?autorizacion=pendiente`). */
export const CONSENT_PARAM = 'autorizacion';
export const GUARDIANS_PENDING_CONSENT_HREF = `${GUARDIANS_HREF}?${CONSENT_PARAM}=pendiente`;

export function studentRecordHref(id: string): string {
  return `${STUDENTS_HREF}/ficha?id=${encodeURIComponent(id)}`;
}

export function guardianRecordHref(id: string): string {
  return `${GUARDIANS_HREF}/ficha?id=${encodeURIComponent(id)}`;
}

const RecordId = z.uuid();

/** The `id` parameter when it is a UUID; anything else is ignored (never sent to the API). */
export function readRecordId(params: Pick<URLSearchParams, 'getAll'> | null): string | null {
  const values = params?.getAll('id') ?? [];
  if (values.length !== 1) return null;
  const parsed = RecordId.safeParse(values[0]);
  return parsed.success ? parsed.data.toLowerCase() : null;
}
