'use client';

import {
  type AcademyBrandDto,
  AcademyBrandSchema,
  BRAND,
  brandCss,
  brandPalette,
  type UiBrand,
} from '@alq/shared';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { isPool } from './host';

const BrandContext = createContext<UiBrand>(BRAND);

/** Brand of the academy on screen. Never read `BRAND` in a component: in a pool it is Acadexy. */
export const useBrand = () => useContext(BrandContext);

/**
 * F40 · the server already sent the right brand. Pages that come from the offline copy of the
 * service worker are the exception: they keep the brand of the day they were saved, so there it
 * is asked again (pool only).
 */
export function BrandProvider({ brand, children }: { brand: UiBrand; children: ReactNode }) {
  const [current, setCurrent] = useState(brand);
  useEffect(() => {
    if (!isPool() || !navigator.serviceWorker?.controller) return;
    const abort = new AbortController();
    apiFetch<AcademyBrandDto>('/academy/brand', { signal: abort.signal, skipRefresh: true })
      .then((answer) => {
        const fresh = AcademyBrandSchema.parse(answer);
        setCurrent((old) => (sameBrand(old, fresh) ? old : fresh));
        const style = document.getElementById('brand-theme');
        const css = brandCss(brandPalette(fresh.primaryColor));
        if (style && style.textContent !== css) style.textContent = css;
      })
      .catch(() => undefined); // offline, or no answer: the saved brand is fine
    return () => abort.abort();
  }, []);
  return <BrandContext.Provider value={current}>{children}</BrandContext.Provider>;
}

const KEYS = [
  'name',
  'shortName',
  'subtitle',
  'initials',
  'primaryColor',
  'defaultProvince',
  'sport',
] as const;

export function sameBrand(a: UiBrand, b: UiBrand): boolean {
  return KEYS.every((key) => a[key] === b[key]) && a.logo?.src === b.logo?.src;
}
