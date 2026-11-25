import type { MetadataRoute } from 'next';
import { indexingEnabled, siteUrl } from '@/lib/seo';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  const origin = siteUrl();
  if (!indexingEnabled()) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/' }, sitemap: `${origin}/sitemap.xml`, host: origin };
}
