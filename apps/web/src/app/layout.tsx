// F25: base styles of the guides (driver.js); globals.css themes them (`.alq-tour`).
import 'driver.js/dist/driver.css';
import './globals.css';
// F38: skeletons and the sports loading animation (plain CSS, runs before hydration).
import '@/components/loading/loading.css';
import { APP_NAME, APP_SHORT_NAME, BRAND, brandCss, brandPalette } from '@alq/shared';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { appleStartupImages } from '@/lib/pwa/assets';
import { BRAND_COLOR } from '@/lib/pwa/brand-art';
import { THEME_SCRIPT } from '@/lib/theme/theme';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: `Sistema de asistencia con QR de ${BRAND.name}`,
  robots: { index: false, follow: false },
  // F13: installed on iPhone (home screen): standalone, short title and brand-color launch images.
  // The touch icon comes from app/apple-icon.tsx.
  appleWebApp: {
    capable: true,
    title: APP_SHORT_NAME,
    statusBarStyle: 'default',
    startupImage: appleStartupImages(),
  },
  formatDetection: { telephone: false },
  // Older iOS versions only read the apple- prefixed tag for launch images.
  other: { 'apple-mobile-web-app-capable': 'yes' },
};

/** WHITE-LABEL: the brand palette, computed once at build time from BRAND.primaryColor. */
const BRAND_CSS = brandCss(brandPalette(BRAND.primaryColor));

export const viewport: Viewport = {
  themeColor: BRAND_COLOR,
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before React hydrates (F12): expected mismatch.
    <html lang="es-PE" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: constant script (lib/theme/theme.ts), no request or user data; it must run before the first paint */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: CSS built from the validated brand hex color (packages/shared brand.ts), no request or user data */}
        <style id="brand-theme" dangerouslySetInnerHTML={{ __html: BRAND_CSS }} />
      </head>
      <body className="min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
