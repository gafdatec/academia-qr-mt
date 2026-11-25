import { FAQS, SITE } from '@/content/site';
import { PRICING, SITE_PLANS } from '@/lib/plans';

/**
 * F27 · origin and indexing come from build-time env (`NEXT_PUBLIC_*`, declared in turbo.json).
 * Like the F14 landing, search engines are allowed only with NEXT_PUBLIC_SITE_INDEXING=on, so a
 * preview or staging build is never indexed by mistake.
 */
export const DEFAULT_SITE_URL = 'https://acadexy.app';

export function siteUrl(raw = process.env.NEXT_PUBLIC_SITE_URL): string {
  const value = raw?.trim() || DEFAULT_SITE_URL;
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error(`NEXT_PUBLIC_SITE_URL must use https: ${value}`);
  }
  return url.origin;
}

export function indexingEnabled(raw = process.env.NEXT_PUBLIC_SITE_INDEXING): boolean {
  return raw === 'on';
}

/** Public demo of the system (optional). Only http(s) links are accepted. */
export function demoUrl(raw = process.env.NEXT_PUBLIC_DEMO_URL): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error(`NEXT_PUBLIC_DEMO_URL must use https: ${value}`);
  return url.toString();
}

export function buildJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#org`,
        name: SITE.company,
        legalName: SITE.legalName,
        url: origin,
        logo: `${origin}/brand/logo.png`,
        email: SITE.email,
        taxID: SITE.ruc,
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Huancayo',
          addressRegion: 'Junín',
          addressCountry: 'PE',
        },
        contactPoint: {
          '@type': 'ContactPoint',
          telephone: `+${SITE.whatsapp}`,
          contactType: 'sales',
          areaServed: 'PE',
          availableLanguage: 'es',
        },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${origin}/#app`,
        name: SITE.name,
        url: origin,
        description: SITE.description,
        image: `${origin}/og.png`,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'es-PE',
        publisher: { '@id': `${origin}/#org` },
        offers: SITE_PLANS.map((p) => ({
          '@type': 'Offer',
          name: `Plan ${p.name}`,
          description: p.students,
          price: p.monthlyPrice,
          priceCurrency: 'PEN',
          priceSpecification: {
            '@type': 'UnitPriceSpecification',
            price: p.monthlyPrice,
            priceCurrency: 'PEN',
            unitText: 'MONTH',
            valueAddedTaxIncluded: PRICING.includesTax,
          },
        })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: FAQS.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ],
  };
}

/** JSON for a `<script type="application/ld+json">`: `<` escaped so text can never close it. */
export function jsonLdScript(origin: string): string {
  return JSON.stringify(buildJsonLd(origin)).replace(/</g, '\\u003c');
}
