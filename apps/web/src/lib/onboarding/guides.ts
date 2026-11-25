import { guidesFor, type OnboardingGuideKey, type UserRole } from '@alq/shared';
import type { GuideDefinition } from './guide-types';
import { ADMIN_GUIDES } from './guides-admin';
import { OPERATION_GUIDES } from './guides-operation';
import { PORTAL_GUIDES } from './guides-portal';
import { RECORD_GUIDES } from './guides-records';

/** F25 · every guide of `@alq/shared` ONBOARDING_TOURS (the catalog spec checks both lists). */
export const GUIDES: Readonly<Record<OnboardingGuideKey, GuideDefinition>> = {
  ...ADMIN_GUIDES,
  ...RECORD_GUIDES,
  ...OPERATION_GUIDES,
  ...PORTAL_GUIDES,
};

function normalize(pathname: string): string {
  const path = pathname.replace(/\/+$/, '');
  return path === '' ? '/' : path;
}

/** The guide of the screen at `pathname` for this role (null = the screen has none). */
export function guideForPath(role: UserRole, pathname: string): OnboardingGuideKey | null {
  const path = normalize(pathname);
  return guidesFor(role).find((key) => GUIDES[key].routes.includes(path)) ?? null;
}

/** First route of a guide: where "Ver guía" of another screen navigates before starting. */
export function guideHome(key: OnboardingGuideKey): string {
  return GUIDES[key].routes[0] ?? '/';
}
