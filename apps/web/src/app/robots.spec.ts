import { describe, expect, it } from 'vitest';
import robots from './robots';

describe('robots.txt of the internal system (F14)', () => {
  it('disallows every crawler on every path and lists no sitemap', () => {
    const r = robots();
    expect(r.rules).toEqual({ userAgent: '*', disallow: '/' });
    expect(r.sitemap).toBeUndefined();
  });
});
