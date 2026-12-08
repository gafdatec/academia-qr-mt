import { describe, expect, it } from 'vitest';
import { FAQS } from '@/content/site';
import { buildJsonLd, demoUrl, indexingEnabled, jsonLdScript, siteUrl } from './seo';

describe('siteUrl', () => {
  it('defaults to the product domain and keeps only the origin', () => {
    expect(siteUrl(undefined)).toBe('https://acadexy.app');
    expect(siteUrl('https://acadexy.app/x?y=1')).toBe('https://acadexy.app');
  });

  it('rejects plain http outside localhost', () => {
    expect(() => siteUrl('http://acadexy.app')).toThrow(/https/);
    expect(siteUrl('http://localhost:3200')).toBe('http://localhost:3200');
  });
});

describe('indexingEnabled', () => {
  it('is on only with the exact value "on"', () => {
    expect(indexingEnabled('on')).toBe(true);
    for (const v of [undefined, '', 'off', 'true', 'ON']) expect(indexingEnabled(v)).toBe(false);
  });
});

describe('demoUrl', () => {
  it('is null when empty and accepts only https', () => {
    expect(demoUrl(undefined)).toBeNull();
    expect(demoUrl('  ')).toBeNull();
    expect(demoUrl('https://demo.acadexy.app')).toBe('https://demo.acadexy.app/');
    expect(() => demoUrl('javascript:alert(1)')).toThrow();
    expect(() => demoUrl('http://demo.acadexy.app')).toThrow(/https/);
  });
});

describe('JSON-LD', () => {
  it('lists one PEN offer per plan with IGV included and every FAQ', () => {
    const graph = buildJsonLd('https://acadexy.app')['@graph'];
    const app = graph[1] as { offers: { price: string; priceCurrency: string }[] };
    expect(app.offers.map((o) => o.price)).toEqual(['89.00', '149.00', '229.00']);
    expect(app.offers.every((o) => o.priceCurrency === 'PEN')).toBe(true);
    const faq = graph[2] as { mainEntity: unknown[] };
    expect(faq.mainEntity).toHaveLength(FAQS.length);
  });

  it('names the logo and the share image on the site origin', () => {
    const graph = buildJsonLd('https://acadexy.app')['@graph'];
    expect((graph[0] as { logo: string }).logo).toBe('https://acadexy.app/brand/logo.png');
    expect((graph[1] as { image: string }).image).toBe('https://acadexy.app/og.png');
  });

  it('never lets the script tag be closed from the content', () => {
    expect(jsonLdScript('https://acadexy.app')).not.toContain('<');
  });
});
