import type { OnboardingStateDto } from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { applyTour } from './onboarding-api';
import { revealTarget, tourConfig } from './tour-runner';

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

describe('F26 · targets under the sticky top bar', () => {
  const element = (top: number, height: number) => {
    const scrollIntoView = vi.fn();
    return {
      node: {
        getBoundingClientRect: () => ({ top, bottom: top + height, height }),
        scrollIntoView,
      } as unknown as Element,
      scrollIntoView,
    };
  };

  it('centers an element hidden by the top bar or below the screen; leaves visible ones', () => {
    const under = element(30, 200);
    expect(revealTarget(under.node, 900, () => false)).toBe(true);
    expect(under.scrollIntoView).toHaveBeenCalledWith({
      block: 'center',
      inline: 'nearest',
      behavior: 'auto',
    });
    const tall = element(-100, 1200);
    revealTarget(tall.node, 900, () => false);
    expect(tall.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }));
    const below = element(800, 300);
    expect(revealTarget(below.node, 900, () => false)).toBe(true);
    const fine = element(200, 300);
    expect(revealTarget(fine.node, 900, () => false)).toBe(false);
    expect(fine.scrollIntoView).not.toHaveBeenCalled();
    // The help button lives in the sticky top bar: never scrolled.
    const bar = element(12, 44);
    expect(revealTarget(bar.node, 900, () => true)).toBe(false);
    expect(bar.scrollIntoView).not.toHaveBeenCalled();
  });
});
