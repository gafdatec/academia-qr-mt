import { BRAND, brandPalette } from '@alq/shared';
import type { ReactElement } from 'react';

/**
 * Artwork of the installed app (F13; WHITE-LABEL): the academy initials (`BRAND.initials`) in
 * white on the brand color, drawn with `next/og` at build time. No PNG is kept in the repo: the
 * favicon, the app icons and the iOS launch images are generated from this file and change with
 * the brand (`packages/shared/src/brand.ts`).
 */
export const brandColor = (primary: string) =>
  brandPalette(primary).scale['brand-900'] ?? '#121669';
export const BRAND_COLOR = brandColor(BRAND.primaryColor);

/** F40: what changes from one academy to another; by default, the brand of the build. */
export interface BrandLook {
  initials?: string;
  color?: string;
}

/** The initials centered on a transparent square of `size` px. */
function mark(size: number, initials: string): ReactElement {
  const fontSize = Math.round(size * (initials.length > 2 ? 0.34 : 0.44));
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
      {initials.toUpperCase()}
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
export function AppIcon({
  size,
  shape,
  initials = BRAND.initials,
  color = BRAND_COLOR,
}: { size: number; shape: IconShape } & BrandLook): ReactElement {
  const inner = shape === 'maskable' ? Math.round(size * 0.7) : size;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        background: color,
        borderRadius: shape === 'rounded' ? (size * 6) / 32 : 0,
      }}
    >
      {mark(inner, initials)}
    </div>
  );
}

/**
 * iOS launch image: brand-color screen with the mark in the middle (the same look Android builds
 * from the manifest `background_color` and icon), so the app opens without a white flash.
 */
export function SplashScreen({
  width,
  height,
  initials = BRAND.initials,
  color = BRAND_COLOR,
}: { width: number; height: number } & BrandLook): ReactElement {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width,
        height,
        background: color,
      }}
    >
      {mark(Math.round(Math.min(width, height) * 0.4), initials)}
    </div>
  );
}
