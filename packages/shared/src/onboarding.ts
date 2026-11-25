import { z } from 'zod';
import type { UserRole } from './auth.js';

/**
 * B23 · in-app onboarding (guides, "Primeros pasos"). Single catalog for the API (which tours a
 * role may save, which checklist items it computes) and the web (steps, texts, routes).
 *
 * `version`: raise it when a screen changes enough that its guide must be shown again; a saved
 * row with an older version counts as PENDING (same idea as the legal versions of B18).
 * `welcome` and `checklist` are not guides: they remember the welcome dialog and whether the
 * "Primeros pasos" card was hidden.
 * F26: one guide per record screen (student, guardian, group): offered the first time any record
 * of that kind is opened (in practice the first one created), never again on the others.
 */
const STAFF = ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const;
const MANAGERS = ['SYSTEM_ADMIN', 'SITE_ADMIN'] as const;
const FAMILY = ['GUARDIAN', 'STUDENT'] as const;
const EVERYONE = [...STAFF, ...FAMILY] as const;

export interface OnboardingTourDefinition {
  version: number;
  roles: readonly UserRole[];
  /** `system` = welcome / checklist flags (never listed as a guide). */
  kind: 'guide' | 'system';
}

export const ONBOARDING_TOURS = {
  welcome: { version: 1, roles: EVERYONE, kind: 'system' },
  checklist: { version: 1, roles: EVERYONE, kind: 'system' },
  'admin.overview': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.sites': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.users': { version: 1, roles: ['SYSTEM_ADMIN'], kind: 'guide' },
  'admin.fee-plans': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.groups': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.group-record': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.students': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.student-record': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.guardians': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.guardian-record': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.imports': { version: 1, roles: ['SYSTEM_ADMIN'], kind: 'guide' },
  'admin.scanner': { version: 1, roles: MANAGERS, kind: 'guide' },
  'admin.attendance': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.billing': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.reports': { version: 1, roles: STAFF, kind: 'guide' },
  'admin.my-plan': { version: 1, roles: STAFF, kind: 'guide' },
  'portal.home': { version: 1, roles: FAMILY, kind: 'guide' },
  'portal.qr': { version: 1, roles: FAMILY, kind: 'guide' },
  'portal.profile': { version: 1, roles: ['GUARDIAN'], kind: 'guide' },
} as const satisfies Record<string, OnboardingTourDefinition>;

export type OnboardingTourKey = keyof typeof ONBOARDING_TOURS;
export const ONBOARDING_TOUR_KEYS = Object.keys(ONBOARDING_TOURS) as [
  OnboardingTourKey,
  ...OnboardingTourKey[],
];
export type OnboardingGuideKey = {
  [K in OnboardingTourKey]: (typeof ONBOARDING_TOURS)[K]['kind'] extends 'guide' ? K : never;
}[OnboardingTourKey];

/** Upper bound of the saved step (no guide has more steps; checked by the web catalog spec). */
export const ONBOARDING_MAX_STEP = 30;

export const ONBOARDING_STATUSES = ['PENDING', 'COMPLETED', 'DISMISSED'] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export function tourAllowed(role: UserRole, key: OnboardingTourKey): boolean {
  return (ONBOARDING_TOURS[key].roles as readonly UserRole[]).includes(role);
}

/** Guides of a role, in catalog order (the order of the help menu). */
export function guidesFor(role: UserRole): OnboardingGuideKey[] {
  return ONBOARDING_TOUR_KEYS.filter(
    (key): key is OnboardingGuideKey =>
      ONBOARDING_TOURS[key].kind === 'guide' && tourAllowed(role, key),
  );
}

/**
 * "Primeros pasos": the order the software is set up and used. `data` items are done when the
 * API finds that record in the caller's scope (a SITE_ADMIN only counts his sites); `tour`
 * items are done when that guide was completed.
 */
export const ONBOARDING_CHECKLIST_ITEMS = {
  overview: { tour: 'admin.overview' },
  sites: { data: 'sites' },
  users: { data: 'users' },
  'fee-plans': { data: 'fee-plans' },
  groups: { data: 'groups' },
  students: { data: 'students' },
  attendance: { data: 'attendance' },
  payments: { data: 'payments' },
  'guide-attendance': { tour: 'admin.attendance' },
  'guide-billing': { tour: 'admin.billing' },
  'guide-reports': { tour: 'admin.reports' },
  'portal-home': { tour: 'portal.home' },
  'portal-qr': { tour: 'portal.qr' },
  'portal-profile': { tour: 'portal.profile' },
} as const satisfies Record<string, { tour: OnboardingGuideKey } | { data: string }>;

export type OnboardingChecklistItemId = keyof typeof ONBOARDING_CHECKLIST_ITEMS;
export type OnboardingDataCheck = {
  [K in OnboardingChecklistItemId]: (typeof ONBOARDING_CHECKLIST_ITEMS)[K] extends {
    data: infer D;
  }
    ? D
    : never;
}[OnboardingChecklistItemId];

export const ONBOARDING_CHECKLISTS: Readonly<
  Record<UserRole, readonly OnboardingChecklistItemId[]>
> = {
  SYSTEM_ADMIN: [
    'overview',
    'sites',
    'users',
    'fee-plans',
    'groups',
    'students',
    'attendance',
    'payments',
  ],
  SITE_ADMIN: ['overview', 'fee-plans', 'groups', 'students', 'attendance', 'payments'],
  GENERAL_ADMIN: ['overview', 'guide-attendance', 'guide-billing', 'guide-reports'],
  GUARDIAN: ['portal-home', 'portal-qr', 'portal-profile'],
  STUDENT: ['portal-home', 'portal-qr'],
};

export const OnboardingTourParamSchema = z.enum(ONBOARDING_TOUR_KEYS);

/** `PUT /onboarding/tours/:key`: the guide was finished or closed at `step` (0-based). */
export const OnboardingTourUpdateSchema = z
  .object({
    status: z.enum(['COMPLETED', 'DISMISSED']),
    step: z.number().int().min(0).max(ONBOARDING_MAX_STEP).default(0),
  })
  .strict();
export type OnboardingTourUpdateInput = z.output<typeof OnboardingTourUpdateSchema>;

export interface OnboardingTourStateDto {
  key: OnboardingTourKey;
  /** Version of the catalog (what the web shows). */
  version: number;
  /** PENDING when never saved or saved for an older version. */
  status: OnboardingStatus;
  step: number;
}

export interface OnboardingChecklistItemDto {
  id: OnboardingChecklistItemId;
  done: boolean;
}

/** `GET /onboarding/me` (any signed-in role, own progress only). */
export interface OnboardingStateDto {
  welcome: OnboardingStatus;
  /** Guides of the caller's role (without `welcome` / `checklist`). */
  tours: OnboardingTourStateDto[];
  checklist: {
    /** The card was hidden ("Ocultar"); the help menu still opens the guides. */
    dismissed: boolean;
    items: OnboardingChecklistItemDto[];
  };
}
