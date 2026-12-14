import { describe, expect, it } from 'vitest';
import { BRAND, BRAND_CONFIG, BRAND_SPORTS, brandSchema } from './brand.js';

describe('brand sport (F38)', () => {
  it('is optional: an academy branch without it gets football', () => {
    const { sport: _ignored, ...withoutSport } = BRAND_CONFIG as Record<string, unknown>;
    expect(brandSchema.parse(withoutSport).sport).toBe('football');
    expect(BRAND_SPORTS).toContain(BRAND.sport);
  });

  it('accepts every drawn sport and rejects others', () => {
    for (const sport of BRAND_SPORTS) {
      expect(brandSchema.parse({ ...BRAND_CONFIG, sport }).sport).toBe(sport);
    }
    expect(() => brandSchema.parse({ ...BRAND_CONFIG, sport: 'golf' })).toThrow();
  });
});
