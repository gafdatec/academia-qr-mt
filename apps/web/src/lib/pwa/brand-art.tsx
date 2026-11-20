import { BRAND, brandPalette } from '@alq/shared';
import type { ReactElement } from 'react';

/**
 * Artwork of the installed app (F13; WHITE-LABEL): the academy initials (`BRAND.initials`) in
 * white on the brand color, drawn with `next/og` at build time. No PNG is kept in the repo: the
 * favicon, the app icons and the iOS launch images are generated from this file and change with
 * the brand (`packages/shared/src/brand.ts`).
 */
export const BRAND_COLOR = brandPalette(BRAND.primaryColor).scale['brand-900'] ?? '#121669';

/** The initials centered on a transparent square of `size` px. */
function mark(size: number): ReactElement {
  const fontSize = Math.round(size * (BRAND.initials.length > 2 ? 0.34 : 0.44));
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        color: '#ffffff',
        fontSize,
        fontWeight: 800,
        letterSpacing: -fontSize * 0.04,
      }}
    >
      {BRAND.initials.toUpperCase()}
    </div>
  );
}

export type IconShape = 'rounded' | 'square' | 'maskable';

/**
 * App icon of `size` px.
 * - `rounded`: same look as the favicon (corner radius 6/32), for "any" purpose icons.
 * - `square`: full bleed, for iOS (it rounds the corners itself and rejects transparency).
 * - `maskable`: full bleed with the mark shrunk to 70 % so it stays inside the 80 % safe circle
 *   that Android launchers keep when they cut the icon into a circle or a squircle.
 */
export function AppIcon({ size, shape }: { size: number; shape: IconShape }): ReactElement {
  const inner = shape === 'maskable' ? Math.round(size * 0.7) : size;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        background: BRAND_COLOR,
        borderRadius: shape === 'rounded' ? (size * 6) / 32 : 0,
      }}
    >
      {mark(inner)}
    </div>
  );
}

/**
 * iOS launch image: brand-color screen with the mark in the middle (the same look Android builds
 * from the manifest `background_color` and icon), so the app opens without a white flash.
 */
export function SplashScreen({ width, height }: { width: number; height: number }): ReactElement {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width,
        height,
        background: BRAND_COLOR,
      }}
    >
      {mark(Math.round(Math.min(width, height) * 0.4))}
    </div>
  );
}
