import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/archivo/wdth.css';
import './globals.css';
import './hero.css';
import './sections.css';
import './features.css';
import './closing.css';
import './footer.css';
import './signup.css';
import './receipts.css';
import { SITE } from '@/content/site';
import { indexingEnabled, jsonLdScript, siteUrl } from '@/lib/seo';

const ORIGIN = siteUrl();
const INDEX = indexingEnabled();

export const metadata: Metadata = {
  metadataBase: new URL(ORIGIN),
  title: SITE.title,
  description: SITE.description,
  applicationName: SITE.name,
  authors: [{ name: SITE.company }],
  publisher: SITE.legalName,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: ORIGIN,
    siteName: SITE.name,
    locale: 'es_PE',
    title: 'Acadexy: asistencia con QR para academias deportivas',
    description:
      'Escanea, registra y avisa a los padres en segundos, en cualquier deporte. Y si alguien debe la cuota, lo sabes en la entrada.',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Acadexy' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Acadexy: asistencia con QR para academias deportivas',
    description: 'Escanea, registra y avisa a los padres en segundos. Prueba gratis.',
    images: ['/og.png'],
  },
  robots: INDEX ? { index: true, follow: true } : { index: false, follow: false },
  formatDetection: { telephone: false },
  category: 'software',
};

export const viewport: Viewport = {
  themeColor: '#021648',
  width: 'device-width',
  initialScale: 1,
};

// Hides what GSAP will reveal only when JS runs and motion is allowed; the text stays in the
// HTML for search engines, and the class is dropped after 3.5 s in case the bundle never loads.
const MOTION_SCRIPT =
  "if(matchMedia('(prefers-reduced-motion: no-preference)').matches){var d=document.documentElement;d.classList.add('anim');setTimeout(function(){d.classList.remove('anim')},3500)}";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-PE" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: fixed inline script, no user data */}
        <script dangerouslySetInnerHTML={{ __html: MOTION_SCRIPT }} />
      </head>
      <body>
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from fixed content, `<` escaped
          dangerouslySetInnerHTML={{ __html: jsonLdScript(ORIGIN) }}
        />
        {children}
      </body>
    </html>
  );
}
