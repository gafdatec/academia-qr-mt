import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

/**
 * F14: the internal system (sistema.<dominio>) is never indexed; every response also carries
 * `X-Robots-Tag: noindex, nofollow` (next.config.ts).
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
