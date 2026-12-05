/** WCAG 2.2 relative luminance and contrast ratio of `#rrggbb` colors (F12). */

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) throw new Error(`not a #rrggbb color: ${hex}`);
  const [r, g, b] = match.slice(1).map((part) => channel(Number.parseInt(part, 16)));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

export function contrastRatio(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

/** `--color-<name>: #rrggbb;` declarations of one CSS block body. */
export function colorTokens(block: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const match of block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    const [, name, value] = match;
    if (name && value) tokens[name] = value.toLowerCase();
  }
  return tokens;
}

/** Body of the first block that starts with `selector {` (no nested braces inside). */
export function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`block not found: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

const TEXT = ['ink', 'muted', 'heading', 'accent', 'danger', 'success', 'warning'] as const;
const BACKGROUNDS = ['surface', 'mist', 'accent-soft'] as const;

/** [foreground, background, minimum] pairs the screens actually use. */
export const CONTRAST_PAIRS: [string, string, number][] = [
  ...TEXT.flatMap((fg) => BACKGROUNDS.map((bg): [string, string, number] => [fg, bg, 4.5])),
  ...['ink', 'muted', 'heading'].flatMap((fg) =>
    ['danger-soft', 'success-soft', 'warning-soft'].map((bg): [string, string, number] => [
      fg,
      bg,
      4.5,
    ]),
  ),
  ['danger', 'danger-soft', 4.5],
  ['success', 'success-soft', 4.5],
  ['warning', 'warning-soft', 4.5],
  ['on-primary', 'primary', 4.5],
  ['on-primary', 'primary-hover', 4.5],
  ['on-primary', 'primary-active', 4.5],
  ['on-primary', 'danger-solid', 4.5],
  // F21 scanner answers: white text on the color, and the color on the white button
  ['on-primary', 'success-solid', 4.5],
  ['on-primary', 'warning-solid', 4.5],
  ['on-primary', 'info-solid', 4.5],
  // non-text (WCAG 1.4.11): field borders, focus ring, primary button, chart bars
  ['field', 'surface', 3],
  ['field', 'mist', 3],
  ['focus', 'surface', 3],
  ['focus', 'mist', 3],
  ['primary', 'surface', 3],
  ['info', 'surface', 3],
  ['chart-2', 'surface', 3], // F34: second chart series
];
