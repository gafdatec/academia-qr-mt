import {
  ACADEMY_HEADER,
  type AcademyBrandDto,
  AcademyBrandSchema,
  API_PREFIX,
  BRAND,
  PRODUCT_BRAND,
  type UiBrand,
} from '@alq/shared';
import { headers } from 'next/headers';
import { cache } from 'react';
import { isPool } from './host';

/** `found: false` = there is no academy at this address (never because the API failed). */
export interface RequestBrand {
  brand: UiBrand;
  found: boolean;
}

interface Entry {
  brand: AcademyBrandDto | null;
  until: number;
}

const FOUND_MS = 60_000;
/** Short: an academy just created must open at once. */
const MISSING_MS = 5_000;
const TIMEOUT_MS = 4_000;
const MAX_ENTRIES = 1_000;
const entries = new Map<string, Entry>();

/**
 * Brand of an academy from the API, kept a minute in this process. If the API does not answer,
 * the last one known is used (or `undefined`): a page without its colors beats no page.
 */
export async function loadAcademyBrand(
  slug: string,
  now = Date.now(),
  doFetch: typeof fetch = fetch,
): Promise<AcademyBrandDto | null | undefined> {
  const known = entries.get(slug);
  if (known && known.until > now) return known.brand;
  try {
    const res = await doFetch(`${process.env.ALQ_API_ORIGIN}${API_PREFIX}/academy/brand`, {
      headers: { [ACADEMY_HEADER]: slug, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return remember(slug, null, now + MISSING_MS);
    if (!res.ok) return known?.brand ?? undefined;
    return remember(slug, AcademyBrandSchema.parse(await res.json()), now + FOUND_MS);
  } catch {
    return known?.brand ?? undefined;
  }
}

function remember(slug: string, brand: AcademyBrandDto | null, until: number) {
  if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value ?? '');
  entries.delete(slug);
  entries.set(slug, { brand, until });
  return brand;
}

/** Brand of the request. Dedicated: the one of the build, without reading the request (static). */
export const requestBrand = cache(async (): Promise<RequestBrand> => {
  if (!isPool()) return { brand: BRAND, found: true };
  const slug = (await headers()).get(ACADEMY_HEADER);
  if (!slug) return { brand: PRODUCT_BRAND, found: false };
  const brand = await loadAcademyBrand(slug);
  return { brand: brand ?? PRODUCT_BRAND, found: brand !== null };
});
