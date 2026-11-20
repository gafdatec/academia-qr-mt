'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * F18 · wide screens (laptops and monitors). Same widths as Tailwind's `xl` and `2xl`, so the
 * CSS breakpoints and the JS layouts switch together. Below `xl` every screen keeps the
 * mobile-first layout (one column), which is also what 200 % zoom gets (WCAG 1.4.10 reflow).
 */
export const WIDE_QUERY = '(min-width: 80rem)'; // 1280 px
export const XWIDE_QUERY = '(min-width: 96rem)'; // 1536 px

export type ScreenWidth = 'narrow' | 'wide' | 'xwide';

function media(query: string): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query)
    : null;
}

/** `true` while the media query matches; `false` on the server and without `matchMedia`. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = media(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => media(query)?.matches ?? false,
    () => false,
  );
}

export function screenWidthOf(wide: boolean, xwide: boolean): ScreenWidth {
  if (xwide) return 'xwide';
  return wide ? 'wide' : 'narrow';
}

/** Layout of records with several columns: one below 1280 px, two up to 1535, three above. */
export function useScreenWidth(): ScreenWidth {
  return screenWidthOf(useMediaQuery(WIDE_QUERY), useMediaQuery(XWIDE_QUERY));
}
