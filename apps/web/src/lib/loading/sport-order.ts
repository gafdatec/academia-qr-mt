import { BRAND_SPORTS, type BrandSport } from '@alq/shared';

/**
 * F38 · balls of the loading animation in the order they are shown: the academy's main sport
 * (`BRAND.sport`) first, then the others in their usual order. The first one is also the still
 * picture for people who ask for less movement.
 */
export function sportSequence(main: BrandSport): BrandSport[] {
  return [main, ...BRAND_SPORTS.filter((sport) => sport !== main)];
}

/**
 * Negative-delay shift (in slots) of the ball at `index`, so that at time 0 the first ball is
 * visible and each next one appears one slot later (`.alq-sport__icon` in loading.css).
 */
export function sportShift(index: number, count: number): number {
  return (count - index) % count;
}
