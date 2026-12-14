import { z } from 'zod';

/**
 * WHITE-LABEL: identity of the academy that uses this installation. This is the ONLY place to
 * change the name, initials, color and logo (see docs/BRANDING.md). After editing, rebuild
 * (`pnpm build`) or restart `pnpm dev`.
 *
 * - `primaryColor`: any hex color of the academy. Every UI color (light and dark theme, PWA
 *   icon, emails) is derived from it by `brandPalette()`, which keeps WCAG AA contrast, so a very
 *   light or very dark color still gives readable screens.
 * - `logo`: null = text wordmark. To use the academy's logo put the file in
 *   `apps/web/public/brand/` and set `{ src: '/brand/logo.svg', alt: '<name>' }`.
 */
export const BRAND_CONFIG = {
  // F28: the demo installation of the base repo shows the product brand (Acadexy). A copy for an
  // academy replaces these values with the academy's own (docs/BRANDING.md).
  name: 'Acadexy',
  shortName: 'Acadexy',
  subtitle: 'Demo',
  initials: 'AX',
  primaryColor: '#0066fd',
  logo: { src: '/brand/logo.png', alt: 'Acadexy' } as { src: string; alt: string } | null,
  defaultProvince: 'Lima',
};

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'hex color like #1a2b3c');

/**
 * F38: sports drawn by the loading animation. `sport` (optional in `BRAND_CONFIG`, default
 * `football`) is the academy's main sport: its ball comes first and is the still picture for
 * people who ask for less movement. An academy branch may add e.g. `sport: 'volleyball'`.
 */
export const BRAND_SPORTS = ['football', 'volleyball', 'basketball', 'tennis'] as const;
export type BrandSport = (typeof BRAND_SPORTS)[number];

export const brandSchema = z.object({
  name: z.string().trim().min(2).max(80),
  shortName: z.string().trim().min(2).max(40),
  subtitle: z.string().trim().max(60),
  initials: z.string().trim().min(1).max(3),
  primaryColor: hex,
  logo: z
    .object({ src: z.string().startsWith('/brand/'), alt: z.string().trim().min(2) })
    .nullable(),
  defaultProvince: z.string().trim().min(2).max(80),
  sport: z.enum(BRAND_SPORTS).default('football'),
});

export type Brand = z.infer<typeof brandSchema>;

/** Validated brand: a wrong value fails the build with a clear message, not a broken screen. */
export const BRAND: Brand = brandSchema.parse(BRAND_CONFIG);

/** Product name shown in titles, the installed app and the API docs. */
export const APP_NAME = `${BRAND.shortName} · Asistencia`;
/** Short name of the installed app (home screen label). */
export const APP_SHORT_NAME = `Asistencia ${BRAND.initials}`;
