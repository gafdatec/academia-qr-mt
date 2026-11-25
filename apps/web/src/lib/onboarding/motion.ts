/**
 * F25 · motion of the onboarding (GSAP). WCAG 2.3.3: people who ask the system for less
 * movement get the final state at once (components use `gsap.matchMedia()` with these
 * queries; imperative code, like the guide cards, asks `prefersReducedMotion()`).
 */
export const MOTION_QUERIES = {
  full: '(prefers-reduced-motion: no-preference)',
  reduced: '(prefers-reduced-motion: reduce)',
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(MOTION_QUERIES.reduced).matches;
}
