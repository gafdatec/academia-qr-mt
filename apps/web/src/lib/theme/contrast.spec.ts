import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colorTokens, contrastRatio, cssBlock, CONTRAST_PAIRS as PAIRS } from './contrast';

const css = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');
const light = colorTokens(cssBlock(css, '@theme'));
const dark = { ...light, ...colorTokens(cssBlock(css, ':root[data-theme="dark"]')) };
const paper = colorTokens(cssBlock(css, '@utility theme-light'));

describe('theme tokens (WCAG AA)', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('%s theme: every text and component pair has enough contrast', (_name, tokens) => {
    const failures = PAIRS.flatMap(([fg, bg, min]) => {
      const a = tokens[fg];
      const b = tokens[bg];
      if (!a || !b) return [`missing token ${a ? bg : fg}`];
      const ratio = contrastRatio(a, b);
      return ratio >= min ? [] : [`${fg} on ${bg}: ${ratio.toFixed(2)} < ${min}`];
    });
    expect(failures).toEqual([]);
  });

  it('dark theme redefines every semantic token of the light theme', () => {
    const semantic = Object.keys(light).filter((name) => !name.startsWith('brand-'));
    const overridden = Object.keys(colorTokens(cssBlock(css, ':root[data-theme="dark"]')));
    expect(semantic.filter((name) => !overridden.includes(name))).toEqual([]);
  });

  it('theme-light (QR, receipt) uses exactly the light values', () => {
    expect(Object.keys(paper).length).toBeGreaterThan(10);
    for (const [name, value] of Object.entries(paper))
      expect([name, light[name]]).toEqual([name, value]);
  });

  it('brand areas: white text and the white focus ring are readable on brand-900', () => {
    expect(contrastRatio('#ffffff', light['brand-900'] ?? '')).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(light['brand-100'] ?? '', light['brand-900'] ?? ''),
    ).toBeGreaterThanOrEqual(4.5);
    expect(css).toMatch(/@utility on-brand \{\s*--color-focus: #ffffff;/);
  });

  it('the contrast formula matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});
