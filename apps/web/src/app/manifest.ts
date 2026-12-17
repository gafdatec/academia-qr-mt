import { appName, appShortName } from '@alq/shared';
import type { MetadataRoute } from 'next';
import { PWA_ICONS, pwaAssetUrl } from '@/lib/pwa/assets';
import { brandColor } from '@/lib/pwa/brand-art';
import { APP_START_PATH } from '@/lib/pwa/start';
import { requestBrand } from '@/lib/tenancy/academy-brand';
import { isPool } from '@/lib/tenancy/host';

const iconOf = (file: string, version: string) => {
  const found = PWA_ICONS.find((i) => i.file === file);
  if (!found) throw new Error(`manifest: unknown icon ${file}`);
  return {
    src: `${pwaAssetUrl(found)}${version}`,
    sizes: `${found.size}x${found.size}`,
    type: 'image/png',
  };
};

/**
 * Installable PWA (F7; F13: PNG icons, start by role, shortcuts). `id` is fixed so a later
 * change of `start_url` keeps the installed app (the id would otherwise follow the start URL).
 * Brand-color background: Android builds the launch screen from it and the icon (iOS: launch images in
 * the root layout). F40: in a pool, the name, color and icons of the academy of the subdomain.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { brand } = await requestBrand();
  const color = brandColor(brand.primaryColor);
  // Another address when the look changes: that is how an installed app gets its new icon.
  const version = isPool()
    ? `?v=${encodeURIComponent(brand.initials)}-${brand.primaryColor.slice(1)}`
    : '';
  const icon = (file: string) => iconOf(file, version);
  return {
    id: '/',
    name: appName(brand),
    short_name: appShortName(brand),
    description: `Asistencia con QR de ${brand.name}`,
    lang: 'es-PE',
    dir: 'ltr',
    start_url: APP_START_PATH,
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: color,
    theme_color: color,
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
