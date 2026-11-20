/**
 * WHITE-LABEL: every brand color of the UI derived from ONE hex color (BRAND.primaryColor).
 * The hue and chroma come from the academy's color; the lightness of each token is fixed, so the
 * WCAG AA contrast pairs of `apps/web/src/lib/theme/contrast.spec.ts` hold for any hue (checked by
 * `brand-palette.spec.ts` over the whole color wheel). Math: OKLCH (perceptual lightness).
 */

type Lch = { l: number; c: number; h: number };

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Lch {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255)) as [
    number,
    number,
    number,
  ];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

function oklchToLinear({ l, c, h }: Lch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH to hex, lowering the chroma (never the lightness) until the color fits in sRGB. */
export function oklchToHex(color: Lch): string {
  let c = color.c;
  let rgb = oklchToLinear({ ...color, c });
  while (!inGamut(rgb) && c > 0) {
    c = Math.max(0, c - 0.002);
    rgb = oklchToLinear({ ...color, c });
  }
  return `#${rgb
    .map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** [token, lightness, chroma factor (of the brand chroma), chroma cap] */
type Spec = [string, number, number, number];

const SCALE: Spec[] = [
  ['brand-950', 0.22, 1, 0.12],
  ['brand-900', 0.27, 1, 0.14],
  ['brand-800', 0.33, 1, 0.15],
  ['brand-700', 0.4, 1, 0.16],
  ['brand-500', 0.55, 1, 0.18],
  ['brand-100', 0.93, 0.25, 0.04],
];

const LIGHT: Spec[] = [
  ['mist', 0.965, 0.1, 0.012],
  ['line', 0.87, 0.2, 0.025],
  ['field', 0.6, 0.3, 0.05],
  ['ink', 0.21, 0.25, 0.04],
  ['muted', 0.45, 0.3, 0.05],
  ['heading', 0.27, 1, 0.14],
  ['accent', 0.4, 1, 0.16],
  ['accent-soft', 0.93, 0.25, 0.04],
  ['primary', 0.27, 1, 0.14],
  ['primary-hover', 0.33, 1, 0.15],
  ['primary-active', 0.22, 1, 0.12],
  ['focus', 0.55, 1, 0.18],
  ['info', 0.55, 1, 0.18],
  ['info-solid', 0.5, 1, 0.18],
];

const DARK: Spec[] = [
  ['mist', 0.17, 0.2, 0.02],
  ['surface', 0.21, 0.2, 0.025],
  ['line', 0.32, 0.25, 0.04],
  ['field', 0.6, 0.35, 0.06],
  ['ink', 0.93, 0.1, 0.015],
  ['muted', 0.77, 0.2, 0.03],
  ['heading', 0.97, 0.05, 0.01],
  ['accent', 0.79, 0.7, 0.12],
  ['accent-soft', 0.3, 0.5, 0.06],
  // primary: >= 3:1 on surface AND white text >= 4.5:1 on it (lightness window 0.51-0.56)
  ['primary', 0.54, 1, 0.16],
  ['primary-hover', 0.5, 1, 0.16],
  ['primary-active', 0.46, 1, 0.15],
  ['focus', 0.76, 0.8, 0.13],
  ['info', 0.68, 0.9, 0.15],
  ['info-solid', 0.5, 1, 0.16],
];

function build(specs: Spec[], base: Lch): Record<string, string> {
  return Object.fromEntries(
    specs.map(([name, l, factor, cap]) => [
      name,
      oklchToHex({ l, c: Math.min(base.c * factor, cap), h: base.h }),
    ]),
  );
}

export type BrandPalette = {
  /** Fixed scale (same in both themes): sidebar, auth panel, banners, camera. */
  scale: Record<string, string>;
  light: Record<string, string>;
  dark: Record<string, string>;
};

export function brandPalette(primaryHex: string): BrandPalette {
  const base = hexToOklch(primaryHex);
  return { scale: build(SCALE, base), light: build(LIGHT, base), dark: build(DARK, base) };
}

const vars = (tokens: Record<string, string>) =>
  Object.entries(tokens)
    .map(([name, value]) => `--color-${name}:${value};`)
    .join('');

/**
 * CSS that the root layout puts in <head>: it overrides the default tokens of globals.css with
 * the brand ones. `html:root` outranks the `:root` of the stylesheet whatever the order.
 */
export function brandCss(palette: BrandPalette): string {
  return [
    `html:root{${vars({ ...palette.scale, ...palette.light })}}`,
    `html:root[data-theme="dark"]{${vars(palette.dark)}}`,
    `html .theme-light{${vars(palette.light)}}`,
  ].join('\n');
}
