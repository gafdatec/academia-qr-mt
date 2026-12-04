import type { MetadataRoute } from 'next';
import { indexingEnabled, siteUrl } from '@/lib/seo';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexingEnabled()) return [];
  const origin = siteUrl();
  return [
    { url: origin, changeFrequency: 'monthly', priority: 1 },
    { url: `${origin}/registro`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${origin}/legal/registro`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${origin}/comprobantes`, changeFrequency: 'yearly', priority: 0.3 },
  ];
}
