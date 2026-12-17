// F25: base styles of the guides (driver.js); globals.css themes them (`.alq-tour`).
import 'driver.js/dist/driver.css';
import './globals.css';
// F38: skeletons and the sports loading animation (plain CSS, runs before hydration).
import '@/components/loading/loading.css';
import { appName, appShortName, brandCss, brandPalette } from '@alq/shared';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AcademyNotFound } from '@/components/brand/academy-not-found';
import { appleStartupImages } from '@/lib/pwa/assets';
import { brandColor } from '@/lib/pwa/brand-art';
import { requestBrand } from '@/lib/tenancy/academy-brand';
import { THEME_SCRIPT } from '@/lib/theme/theme';
import { Providers } from './providers';

/** F40: in a pool the name and color are those of the academy of the subdomain. */
export async function generateMetadata(): Promise<Metadata> {
  const { brand } = await requestBrand();
  const title = appName(brand);
  return {
    title: { default: title, template: `%s · ${title}` },
    description: `Sistema de asistencia con QR de ${brand.name}`,
    robots: { index: false, follow: false },
    // F13: installed on iPhone (home screen): standalone, short title and brand-color launch
    // images. The touch icon comes from app/apple-icon.tsx.
    appleWebApp: {
      capable: true,
      title: appShortName(brand),
      statusBarStyle: 'default',
      startupImage: appleStartupImages(),
    },
    formatDetection: { telephone: false },
    // Older iOS versions only read the apple- prefixed tag for launch images.
    other: { 'apple-mobile-web-app-capable': 'yes' },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const { brand } = await requestBrand();
  return {
    themeColor: brandColor(brand.primaryColor),
    width: 'device-width',
    initialScale: 1,
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { brand, found } = await requestBrand();
  // WHITE-LABEL: every color of the UI comes from the brand color.
  const css = brandCss(brandPalette(brand.primaryColor));
  return (
    // The theme script sets data-theme before React hydrates (F12): expected mismatch.
    <html lang="es-PE" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: constant script (lib/theme/theme.ts), no request or user data; it must run before the first paint */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: CSS computed from a hex color validated by AcademyBrandSchema or brandSchema: only hex colors come out */}
        <style id="brand-theme" dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body className="min-h-dvh antialiased">
        {found ? <Providers brand={brand}>{children}</Providers> : <AcademyNotFound />}
      </body>
    </html>
  );
}
