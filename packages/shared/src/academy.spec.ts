import { describe, expect, it } from 'vitest';
import { ACADEMY_SLUG_RE, academyOrigin } from './academy.js';

describe('B40 · academy subdomain', () => {
  it('accepts the slugs of the database CHECK and nothing else', () => {
    for (const ok of ['abc', 'academia-x', 'a1b', 'a'.repeat(40)]) {
      expect(ACADEMY_SLUG_RE.test(ok), ok).toBe(true);
    }
    for (const bad of ['ab', 'a--b', '-abc', 'abc-', 'ABC', 'a.b', 'a b', 'abc\n', 'a, b', '']) {
      expect(ACADEMY_SLUG_RE.test(bad), bad).toBe(false);
    }
    expect(ACADEMY_SLUG_RE.test('a'.repeat(41))).toBe(false);
  });

  it('builds the origin of an academy, with the port of local development', () => {
    expect(academyOrigin('https://acadexy.app', 'academia-x')).toBe(
      'https://academia-x.acadexy.app',
    );
    expect(academyOrigin('http://localhost:3000', 'abc')).toBe('http://abc.localhost:3000');
  });
});
