/** Groups open on a static record page like students (`/admin/grupos/ficha?id=…`). */
export const GROUPS_HREF = '/admin/grupos';
/** F16: the groups list opened on the "Sin profesor" filter (`?profesor=sin`). */
export const WITHOUT_COACH_PARAM = 'profesor';
export const GROUPS_WITHOUT_COACH_HREF = `${GROUPS_HREF}?${WITHOUT_COACH_PARAM}=sin`;
export const FEE_PLANS_HREF = '/admin/planes';

export function groupRecordHref(id: string): string {
  return `${GROUPS_HREF}/ficha?id=${encodeURIComponent(id)}`;
}
