import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BRAND_SPORTS } from '@alq/shared';
import { describe, expect, it } from 'vitest';

/** F38 · static checks of the loading styles and drawings (node environment: real files). */
const read = (file: string) =>
  readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), 'utf8');
const CSS = read('loading.css');

describe('loading.css (F38)', () => {
  it('appears only after 150 ms and stops shining with reduced motion', () => {
    expect(CSS).toMatch(
      /\.alq-loading-in\s*\{\s*animation: alq-loading-in 200ms ease-out 150ms both;/,
    );
    const reduced = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toContain('.alq-skeleton::after');
    expect(reduced).toContain('display: none');
  });

  it('uses only semantic color tokens (light and dark)', () => {
    expect(CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(read('skeletons.tsx')).not.toMatch(/#[0-9a-fA-F]{6}\b|bg-white|text-brand-/);
  });

  it('the CSS swap timing matches the number of sports (4 slots)', () => {
    expect(BRAND_SPORTS).toHaveLength(4);
    expect(CSS).toContain('animation: alq-swap calc(var(--alq-slot) * 4)');
    expect(CSS).toMatch(/@keyframes alq-swap \{\s*0% \{\s*opacity: 1;\s*\}\s*25% \{/);
  });

  it('reduced motion: everything still, the first (main) ball visible', () => {
    const reduced = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.alq-sport__icon \{\s*animation: none;/);
    expect(reduced).toMatch(/\.alq-sport__icon:first-child \{\s*opacity: 1;/);
  });

  it('stays light (< 20 KB of drawings, styles and component)', () => {
    const bytes = ['loading.css', 'sport-balls.tsx', 'sport-loader.tsx']
      .map((f) => Buffer.byteLength(read(f)))
      .reduce((a, b) => a + b, 0);
    expect(bytes).toBeLessThan(20 * 1024);
  });
});
