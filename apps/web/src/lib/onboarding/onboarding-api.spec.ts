import type { OnboardingStateDto } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { applyTour } from './onboarding-api';
import { tourConfig } from './tour-runner';

const STATE: OnboardingStateDto = {
  welcome: 'PENDING',
  tours: [
    { key: 'admin.students', version: 1, status: 'PENDING', step: 0 },
    { key: 'admin.billing', version: 1, status: 'PENDING', step: 0 },
  ],
  checklist: { dismissed: false, items: [{ id: 'students', done: false }] },
};

describe('F25 · cached onboarding state', () => {
  it('applies a saved guide, the welcome and the checklist flag', () => {
    const guide = applyTour(STATE, {
      key: 'admin.students',
      version: 1,
      status: 'COMPLETED',
      step: 3,
    });
    expect(guide.tours[0]).toEqual({
      key: 'admin.students',
      version: 1,
      status: 'COMPLETED',
      step: 3,
    });
    expect(guide.tours[1]?.status).toBe('PENDING');
    expect(
      applyTour(STATE, { key: 'welcome', version: 1, status: 'DISMISSED', step: 0 }).welcome,
    ).toBe('DISMISSED');
    const hidden = applyTour(STATE, { key: 'checklist', version: 1, status: 'DISMISSED', step: 0 });
    expect(hidden.checklist).toEqual({ ...STATE.checklist, dismissed: true });
    const back = applyTour(hidden, { key: 'checklist', version: 1, status: 'COMPLETED', step: 0 });
    expect(back.checklist.dismissed).toBe(false);
  });
});

describe('F25 · guide settings', () => {
  it('Spanish buttons, theme overlay, no closing by a click outside; no motion when asked', () => {
    const full = tourConfig(false);
    expect(full).toMatchObject({
      nextBtnText: 'Siguiente',
      prevBtnText: 'Anterior',
      doneBtnText: 'Listo',
      closeBtnLabel: 'Cerrar la guía',
      overlayClickBehavior: 'none',
      overlayColor: 'var(--color-brand-950)',
      popoverClass: 'alq-tour',
      allowKeyboardControl: true,
      animate: true,
    });
    expect(tourConfig(true)).toMatchObject({ animate: false, smoothScroll: false });
  });
});
