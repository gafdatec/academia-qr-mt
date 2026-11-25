import { describe, expect, it } from 'vitest';
import { USER_ROLES } from './auth.js';
import {
  guidesFor,
  ONBOARDING_CHECKLIST_ITEMS,
  ONBOARDING_CHECKLISTS,
  ONBOARDING_TOUR_KEYS,
  ONBOARDING_TOURS,
  OnboardingTourParamSchema,
  OnboardingTourUpdateSchema,
  tourAllowed,
} from './onboarding.js';

describe('B23 · onboarding catalog', () => {
  it('keys are short, dotted and lowercase (DB check `user_onboarding_tour_key_chk`)', () => {
    for (const key of ONBOARDING_TOUR_KEYS) {
      expect(key).toMatch(/^[a-z]+(\.[a-z-]+)?$/);
      expect(key.length).toBeLessThanOrEqual(40);
      expect(ONBOARDING_TOURS[key].version).toBeGreaterThanOrEqual(1);
    }
  });

  it('admin guides are for staff, portal guides for families', () => {
    for (const key of ONBOARDING_TOUR_KEYS) {
      const roles: readonly string[] = ONBOARDING_TOURS[key].roles;
      if (key.startsWith('admin.')) expect(roles.every((r) => r.endsWith('ADMIN'))).toBe(true);
      if (key.startsWith('portal.')) {
        expect(roles.every((r) => r === 'GUARDIAN' || r === 'STUDENT')).toBe(true);
      }
    }
    expect(tourAllowed('GENERAL_ADMIN', 'admin.scanner')).toBe(false);
    expect(tourAllowed('SITE_ADMIN', 'admin.users')).toBe(false);
    expect(tourAllowed('STUDENT', 'portal.profile')).toBe(false);
    expect(tourAllowed('STUDENT', 'welcome')).toBe(true);
  });

  it('guidesFor never returns the system flags', () => {
    for (const role of USER_ROLES) {
      const guides = guidesFor(role);
      expect(guides.length).toBeGreaterThan(0);
      expect(guides).not.toContain('welcome');
      expect(guides).not.toContain('checklist');
    }
    expect(guidesFor('SYSTEM_ADMIN')).toContain('admin.users');
    // F26: every staff role gets the three record guides; families never.
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(guidesFor(role)).toEqual(
        expect.arrayContaining([
          'admin.student-record',
          'admin.guardian-record',
          'admin.group-record',
        ]),
      );
    }
    expect(guidesFor('GUARDIAN')).toEqual(['portal.home', 'portal.qr', 'portal.profile']);
  });

  it('every checklist of a role only uses guides that role may complete', () => {
    for (const role of USER_ROLES) {
      for (const id of ONBOARDING_CHECKLISTS[role]) {
        const item = ONBOARDING_CHECKLIST_ITEMS[id];
        if ('tour' in item) expect(tourAllowed(role, item.tour)).toBe(true);
      }
    }
  });

  it('families never get data items (the API only counts staff data)', () => {
    for (const role of ['GUARDIAN', 'STUDENT'] as const) {
      for (const id of ONBOARDING_CHECKLISTS[role]) {
        expect('data' in ONBOARDING_CHECKLIST_ITEMS[id]).toBe(false);
      }
    }
  });

  it('validates the key and the update body', () => {
    expect(OnboardingTourParamSchema.safeParse('admin.students').success).toBe(true);
    expect(OnboardingTourParamSchema.safeParse('admin.nope').success).toBe(false);
    expect(OnboardingTourUpdateSchema.parse({ status: 'COMPLETED' })).toEqual({
      status: 'COMPLETED',
      step: 0,
    });
    expect(OnboardingTourUpdateSchema.safeParse({ status: 'PENDING' }).success).toBe(false);
    expect(OnboardingTourUpdateSchema.safeParse({ status: 'DISMISSED', step: 31 }).success).toBe(
      false,
    );
    expect(
      OnboardingTourUpdateSchema.safeParse({ status: 'DISMISSED', step: 1, extra: 1 }).success,
    ).toBe(false);
  });
});
