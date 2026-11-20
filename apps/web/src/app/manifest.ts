import { APP_NAME, APP_SHORT_NAME, BRAND } from '@alq/shared';
import type { MetadataRoute } from 'next';
import { PWA_ICONS, pwaAssetUrl } from '@/lib/pwa/assets';
import { BRAND_COLOR } from '@/lib/pwa/brand-art';
import { APP_START_PATH } from '@/lib/pwa/start';

const icon = (file: string) => {
  const found = PWA_ICONS.find((i) => i.file === file);
  if (!found) throw new Error(`manifest: unknown icon ${file}`);
  return { src: pwaAssetUrl(found), sizes: `${found.size}x${found.size}`, type: 'image/png' };
};

/**
 * Installable PWA (F7; F13: PNG icons, start by role, shortcuts). `id` is fixed so a later
 * change of `start_url` keeps the installed app (the id would otherwise follow the start URL).
 * Brand-color background: Android builds the launch screen from it and the icon (iOS: launch images in
 * the root layout).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: `Asistencia con QR de ${BRAND.name}`,
    lang: 'es-PE',
    dir: 'ltr',
    start_url: APP_START_PATH,
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: BRAND_COLOR,
    theme_color: BRAND_COLOR,
    categories: ['education', 'sports'],
    prefer_related_applications: false,
    icons: [
      { ...icon('icon-192.png'), purpose: 'any' },
      { ...icon('icon-512.png'), purpose: 'any' },
      { ...icon('icon-maskable-512.png'), purpose: 'maskable' },
    ],
    shortcuts: [
      {
        name: 'Escáner de asistencia',
        short_name: 'Escáner',
        description: 'Tomar asistencia con el código QR',
        url: '/admin/escaner',
        icons: [{ ...icon('shortcut-96.png'), purpose: 'any' }],
      },
      {
        name: 'Código QR de mis hijos',
        short_name: 'Mi QR',
        description: 'Mostrar el código QR para la asistencia',
        url: '/portal/qr',
        icons: [{ ...icon('shortcut-96.png'), purpose: 'any' }],
      },
    ],
  };
}
