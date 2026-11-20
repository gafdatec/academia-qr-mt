import type { IconShape } from './brand-art';

/**
 * Generated images of the installed app (F13). Each one is a static PNG produced at `next build`
 * by `app/pwa/[asset]/route.tsx` from `brand-art.tsx`; the manifest, the iOS launch images and
 * the tests read this list, so a file name exists in exactly one place.
 */
export const PWA_ASSET_BASE = '/pwa';

export interface PwaIcon {
  kind: 'icon';
  file: string;
  size: number;
  shape: IconShape;
}

/** iPhone screen (portrait, CSS pixels) and its device pixel ratio. */
export interface PwaSplash {
  kind: 'splash';
  file: string;
  /** CSS pixels (what the media query matches). */
  cssWidth: number;
  cssHeight: number;
  ratio: 2 | 3;
}

export type PwaAsset = PwaIcon | PwaSplash;

export const PWA_ICONS: readonly PwaIcon[] = [
  { kind: 'icon', file: 'icon-192.png', size: 192, shape: 'rounded' },
  { kind: 'icon', file: 'icon-512.png', size: 512, shape: 'rounded' },
  { kind: 'icon', file: 'icon-maskable-512.png', size: 512, shape: 'maskable' },
  // Long-press shortcuts of the home-screen icon (Android).
  { kind: 'icon', file: 'shortcut-96.png', size: 96, shape: 'maskable' },
];

/**
 * iPhone screens in use (portrait only: the manifest locks the orientation). iOS shows a launch
 * image only when its size matches the screen exactly; any other model gets the brand-color
 * background of the app without the mark. iPads are left out (the scanner is used on phones).
 */
const IPHONES: ReadonlyArray<[cssWidth: number, cssHeight: number, ratio: 2 | 3]> = [
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
  [430, 932, 3], // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  [428, 926, 3], // 12/13 Pro Max, 14 Plus
  [420, 912, 3], // Air
  [414, 896, 3], // XS Max, 11 Pro Max
  [414, 896, 2], // XR, 11
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [390, 844, 3], // 12, 13, 14, 16e
  [375, 812, 3], // X, XS, 11 Pro, 12/13 mini
  [375, 667, 2], // SE 2nd/3rd gen, 8
];

export const PWA_SPLASH_SCREENS: readonly PwaSplash[] = IPHONES.map(
  ([cssWidth, cssHeight, ratio]) => ({
    kind: 'splash',
    file: `apple-splash-${cssWidth * ratio}x${cssHeight * ratio}.png`,
    cssWidth,
    cssHeight,
    ratio,
  }),
);

export const PWA_ASSETS: readonly PwaAsset[] = [...PWA_ICONS, ...PWA_SPLASH_SCREENS];

export function pwaAssetUrl(asset: Pick<PwaAsset, 'file'>): string {
  return `${PWA_ASSET_BASE}/${asset.file}`;
}

export function findPwaAsset(file: string): PwaAsset | undefined {
  return PWA_ASSETS.find((asset) => asset.file === file);
}

/** Pixel size of the generated PNG. */
export function pwaAssetPixels(asset: PwaAsset): { width: number; height: number } {
  if (asset.kind === 'icon') return { width: asset.size, height: asset.size };
  return { width: asset.cssWidth * asset.ratio, height: asset.cssHeight * asset.ratio };
}

/** `<link rel="apple-touch-startup-image">` entries (Next `appleWebApp.startupImage`). */
export function appleStartupImages(): Array<{ url: string; media: string }> {
  return PWA_SPLASH_SCREENS.map((s) => ({
    url: pwaAssetUrl(s),
    media:
      `(device-width: ${s.cssWidth}px) and (device-height: ${s.cssHeight}px) and ` +
      `(-webkit-device-pixel-ratio: ${s.ratio}) and (orientation: portrait)`,
  }));
}
