import type { CatalogOfferDto } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { founderPriceOf, foundersSlotsText, foundersTakenShare, foundersTerms } from './founders';
import { SITE_PLANS } from './plans';

const OFFER: CatalogOfferDto = {
  code: 'FOUNDERS',
  label: 'Academias Fundadoras',
  slots: 10,
  taken: 3,
  remaining: 7,
  months: 12,
  prices: [
    { plan: 'BASIC', monthlyPrice: '69.00', annualPrice: '690.00' },
    { plan: 'STANDARD', monthlyPrice: '119.00', annualPrice: '1190.00' },
    { plan: 'MULTISITE', monthlyPrice: '179.00', annualPrice: '1790.00' },
  ],
};

describe('founders offer on the site (F37)', () => {
  it('prices every plan from the signed offer, next to the regular price', () => {
    const [basic, standard, multi] = SITE_PLANS;
    expect(basic?.monthly).toBe('89');
    expect(basic && founderPriceOf(OFFER, basic)).toEqual({ monthly: '69', annual: '690' });
    expect(standard && founderPriceOf(OFFER, standard)).toEqual({
      monthly: '119',
      annual: '1 190',
    });
    expect(multi && founderPriceOf(OFFER, multi)).toEqual({ monthly: '179', annual: '1 790' });
  });

  it('shows nothing without an offer or for a plan it does not price', () => {
    const basic = SITE_PLANS[0];
    expect(basic && founderPriceOf(null, basic)).toBeNull();
    const partial = { ...OFFER, prices: OFFER.prices.slice(1) };
    expect(basic && founderPriceOf(partial, basic)).toBeNull();
    const zero = {
      ...OFFER,
      prices: [{ plan: 'BASIC' as const, monthlyPrice: '0.00', annualPrice: '0.00' }],
    };
    expect(basic && founderPriceOf(zero, basic)).toBeNull();
  });

  it('counts the real slots the panel signed', () => {
    expect(foundersSlotsText(OFFER)).toBe('Quedan 7 de 10 cupos');
    expect(foundersSlotsText({ remaining: 1, slots: 10 })).toBe('Queda 1 de 10 cupos');
    expect(foundersTakenShare(OFFER)).toBeCloseTo(0.3);
    expect(foundersTakenShare({ taken: 12, slots: 10 })).toBe(1);
    expect(foundersTakenShare({ taken: 0, slots: 0 })).toBe(1);
  });

  it('says how long it lasts and what comes after', () => {
    expect(foundersTerms(OFFER)).toBe(
      'Para las primeras 10 academias: este precio por 12 meses, pagues al mes o al año. Después, el precio regular.',
    );
  });
});
