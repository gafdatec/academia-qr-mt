import { readFileSync } from 'node:fs';
import { BRAND, brandCss, brandPalette } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS, colorTokens, contrastRatio, cssBlock } from './contrast';

/**
 * WHITE-LABEL: the palette derived from ANY academy color keeps every contrast pair of the
 * screens (WCAG AA) in both themes. The fixed tokens (danger, success, warning, surface…) come
 * from globals.css; the brand tokens from `brandPalette()`.
 */
const css = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');
const baseLight = colorTokens(cssBlock(css, '@theme'));
const baseDark = { ...baseLight, ...colorTokens(cssBlock(css, ':root[data-theme="dark"]')) };

const hexOf = (h: number, s: number, l: number) => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/** The whole color wheel, from pale to dark and from gray to fully saturated. */
const SAMPLES = [
  '#000000',
  '#ffffff',
  '#808080',
  BRAND.primaryColor,
  ...Array.from({ length: 24 }, (_, i) => i * 15).flatMap((h) =>
    [
      [1, 0.5],
      [1, 0.25],
      [1, 0.85],
      [0.4, 0.5],
    ].map(([s, l]) => hexOf(h, s ?? 1, l ?? 0.5)),
  ),
];

function failures(tokens: Record<string, string>): string[] {
  return CONTRAST_PAIRS.flatMap(([fg, bg, min]) => {
    const ratio = contrastRatio(tokens[fg] ?? '#000000', tokens[bg] ?? '#000000');
    return ratio >= min ? [] : [`${fg} on ${bg}: ${ratio.toFixed(2)} < ${min}`];
  });
}

describe('brand palette (white-label)', () => {
  it.each(SAMPLES)('academy color %s gives readable light and dark themes', (color) => {
    const p = brandPalette(color);
    const light = { ...baseLight, ...p.scale, ...p.light };
    const dark = { ...baseDark, ...p.scale, ...p.dark };
    expect({ light: failures(light), dark: failures(dark) }).toEqual({ light: [], dark: [] });
    expect(contrastRatio('#ffffff', p.scale['brand-900'] ?? '')).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(p.scale['brand-100'] ?? '', p.scale['brand-900'] ?? ''),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('the defaults of globals.css are the palette of the configured brand', () => {
    const p = brandPalette(BRAND.primaryColor);
    for (const [name, value] of Object.entries({ ...p.scale, ...p.light }))
      expect([name, baseLight[name]]).toEqual([name, value]);
  });

  it('the injected CSS overrides the stylesheet tokens for every theme', () => {
    const out = brandCss(brandPalette('#c8102e'));
    expect(out).toContain('html:root{--color-brand-950:');
    expect(out).toContain('html:root[data-theme="dark"]{--color-mist:');
    expect(out).toContain('html .theme-light{--color-mist:');
    expect(out).not.toMatch(/[<>]/);
  });
});
