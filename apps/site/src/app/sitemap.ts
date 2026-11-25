import type { MetadataRoute } from 'next';
import { indexingEnabled, siteUrl } from '@/lib/seo';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexingEnabled()) return [];
  return [{ url: siteUrl(), changeFrequency: 'monthly', priority: 1 }];
}
