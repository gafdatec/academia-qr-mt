import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  guidesFor,
  ONBOARDING_CHECKLISTS,
  ONBOARDING_MAX_STEP,
  ONBOARDING_TOUR_KEYS,
  ONBOARDING_TOURS,
  USER_ROLES,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { CHECKLIST_ENTRIES, checklistProgress, nextItem } from './checklist';
import { copyFor } from './guide-types';
import { GUIDES, guideForPath, guideHome } from './guides';

const SRC = fileURLToPath(new URL('../..', import.meta.url));

/** Every `data-tour="…"` written in the app's components (the anchors of the guides). */
function anchorsInSource(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx$/.test(entry.name) && !entry.name.includes('.spec.')) {
        for (const match of readFileSync(path, 'utf8').matchAll(/data-tour="([a-z0-9-]+)"/g)) {
          found.add(match[1] as string);
        }
        // `<Panel tour="…">` of the portal record passes its anchor through a prop.
        for (const match of readFileSync(path, 'utf8').matchAll(/<Panel tour="([a-z0-9-]+)"/g)) {
          found.add(match[1] as string);
        }
      }
    }
  };
  walk(SRC);
  return found;
}

/** `/admin/alumnos` → app/(admin)/admin/alumnos/page.tsx (route groups in parentheses). */
function pageExists(route: string): boolean {
  const group = route.startsWith('/admin') ? '(admin)' : '(portal)';
  return existsSync(join(SRC, 'app', group, ...route.split('/').filter(Boolean), 'page.tsx'));
}

describe('F25 · guide catalog', () => {
  it('has one definition per guide of the shared catalog, and nothing else', () => {
    const guides = ONBOARDING_TOUR_KEYS.filter((key) => ONBOARDING_TOURS[key].kind === 'guide');
    expect(Object.keys(GUIDES).sort()).toEqual([...guides].sort());
  });

  it('every target of every step exists as a data-tour anchor in the screens', () => {
    const anchors = anchorsInSource();
    const missing: string[] = [];
    for (const [key, guide] of Object.entries(GUIDES)) {
      for (const step of guide.steps) {
        const names = step.target === undefined ? [] : [step.target].flat();
        for (const name of names) if (!anchors.has(name)) missing.push(`${key}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every route is a real page and belongs to one guide per role', () => {
    for (const guide of Object.values(GUIDES)) {
      for (const route of guide.routes) expect(pageExists(route), route).toBe(true);
    }
    for (const role of USER_ROLES) {
      const routes = guidesFor(role).flatMap((key) => GUIDES[key].routes);
      expect(new Set(routes).size).toBe(routes.length);
    }
  });

  it('texts are short enough to read on a phone, in every role', () => {
    for (const role of USER_ROLES) {
      for (const key of guidesFor(role)) {
        const guide = GUIDES[key];
        expect(guide.steps.length).toBeGreaterThan(1);
        expect(guide.steps.length).toBeLessThanOrEqual(ONBOARDING_MAX_STEP);
        expect(copyFor(guide.summary, role).length).toBeLessThanOrEqual(70);
        for (const step of guide.steps) {
          expect(copyFor(step.title, role).length, key).toBeLessThanOrEqual(48);
          expect(copyFor(step.body, role).length, key).toBeLessThanOrEqual(240);
        }
      }
    }
  });

  it('finds the guide of a screen for the role (trailing slash ignored)', () => {
    expect(guideForPath('SITE_ADMIN', '/admin/alumnos/')).toBe('admin.students');
    expect(guideForPath('SYSTEM_ADMIN', '/admin')).toBe('admin.overview');
    expect(guideForPath('GENERAL_ADMIN', '/admin/escaner')).toBeNull();
    // F26: one guide for every record of a kind (the id is in the query string).
    expect(guideForPath('SITE_ADMIN', '/admin/alumnos/ficha')).toBe('admin.student-record');
    expect(guideForPath('GENERAL_ADMIN', '/admin/apoderados/ficha')).toBe('admin.guardian-record');
    expect(guideForPath('SYSTEM_ADMIN', '/admin/grupos/ficha')).toBe('admin.group-record');
    expect(guideForPath('GUARDIAN', '/admin/grupos/ficha')).toBeNull();
    expect(guideForPath('GUARDIAN', '/portal/alumno')).toBe('portal.home');
    expect(guideForPath('STUDENT', '/portal/perfil')).toBeNull();
    expect(guideHome('portal.home')).toBe('/portal');
  });
});

describe('F25 · "Primeros pasos"', () => {
  it('has a text, a screen and a guide of the same role for every item', () => {
    for (const role of USER_ROLES) {
      for (const id of ONBOARDING_CHECKLISTS[role]) {
        const entry = CHECKLIST_ENTRIES[id];
        expect(entry.title.length).toBeGreaterThan(5);
        expect(guidesFor(role)).toContain(entry.guide);
        expect(pageExists(entry.href)).toBe(true);
      }
    }
  });

  it('counts the progress and points to the first item not done', () => {
    const items = [
      { id: 'overview', done: true },
      { id: 'sites', done: false },
      { id: 'users', done: true },
    ] as const;
    expect(checklistProgress(items)).toEqual({ done: 2, total: 3, ratio: 2 / 3, complete: false });
    expect(nextItem(items)).toBe('sites');
    expect(nextItem([{ id: 'portal-qr', done: true }])).toBeNull();
    expect(checklistProgress([]).complete).toBe(true);
  });
});
