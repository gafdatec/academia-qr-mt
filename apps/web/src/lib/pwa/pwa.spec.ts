import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { UserRole } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import {
  appleStartupImages,
  findPwaAsset,
  PWA_ASSETS,
  PWA_ICONS,
  PWA_SPLASH_SCREENS,
  pwaAssetPixels,
  pwaAssetUrl,
} from './assets';
import { BRAND_COLOR } from './brand-art';
import { APP_START_PATH, appStartPath, SCANNER_PATH } from './start';

const source = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');

describe('appStartPath (start of the installed app, decision 22)', () => {
  const cases: Array<[UserRole, string]> = [
    ['SYSTEM_ADMIN', SCANNER_PATH],
    ['SITE_ADMIN', SCANNER_PATH],
    ['GENERAL_ADMIN', '/admin'],
    ['GUARDIAN', '/portal/qr'],
    ['STUDENT', '/portal/qr'],
  ];
  it.each(cases)('%s → %s', (role, path) => {
    expect(appStartPath({ role })).toBe(path);
  });

  it('nobody signed in → login page', () => {
    expect(appStartPath(null)).toBe('/ingresar');
  });
});

describe('PWA assets', () => {
  it('file names are unique PNGs under /pwa', () => {
    const files = PWA_ASSETS.map((a) => a.file);
    expect(new Set(files).size).toBe(files.length);
    for (const asset of PWA_ASSETS) {
      expect(asset.file).toMatch(/^[a-z0-9-]+\.png$/);
      expect(pwaAssetUrl(asset)).toBe(`/pwa/${asset.file}`);
      expect(findPwaAsset(asset.file)).toBe(asset);
    }
    expect(findPwaAsset('../secret.png')).toBeUndefined();
  });

  it('Android needs 192 and 512 icons plus a maskable one', () => {
    const sizes = PWA_ICONS.filter((i) => i.shape === 'rounded').map((i) => i.size);
    expect(sizes).toEqual(expect.arrayContaining([192, 512]));
    expect(PWA_ICONS.some((i) => i.shape === 'maskable' && i.size >= 512)).toBe(true);
  });

  it('iPhone launch images: name = real pixels, media query in CSS pixels, portrait', () => {
    expect(PWA_SPLASH_SCREENS.length).toBeGreaterThanOrEqual(10);
    for (const s of PWA_SPLASH_SCREENS) {
      const { width, height } = pwaAssetPixels(s);
      expect(s.file).toBe(`apple-splash-${width}x${height}.png`);
      expect(height).toBeGreaterThan(width);
    }
    const media = appleStartupImages().map((i) => i.media);
    expect(new Set(media).size).toBe(media.length);
    expect(media).toContain(
      '(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
    );
  });
});

describe('web app manifest', async () => {
  const m = await manifest();

  it('fixed id, start page by role, brand-color launch screen', () => {
    expect(m.id).toBe('/');
    expect(m.start_url).toBe(APP_START_PATH);
    expect(m.scope).toBe('/');
    expect(m.display).toBe('standalone');
    expect(m.background_color).toBe(BRAND_COLOR);
    expect(m.theme_color).toBe(BRAND_COLOR);
  });

  it('every PNG icon of the manifest is a generated asset with its real size', () => {
    const pngs = [...(m.icons ?? []), ...(m.shortcuts ?? []).flatMap((s) => s.icons ?? [])].filter(
      (i) => i.type === 'image/png',
    );
    expect(pngs.length).toBeGreaterThanOrEqual(4);
    for (const icon of pngs) {
      const asset = findPwaAsset(icon.src.replace('/pwa/', ''));
      expect(asset?.kind).toBe('icon');
      if (asset?.kind === 'icon') expect(icon.sizes).toBe(`${asset.size}x${asset.size}`);
    }
    expect(m.icons?.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it('shortcuts open the scanner and the family QR', () => {
    expect(m.shortcuts?.map((s) => s.url)).toEqual(['/admin/escaner', '/portal/qr']);
  });

  it('the start page is precached (it must open without a connection)', () => {
    expect(source('app/serwist/[path]/route.ts')).toContain(
      `{ url: '${APP_START_PATH}', revision }`,
    );
  });

  it('the service worker still never skips waiting on its own (the notice asks first)', () => {
    const sw = source('sw.ts');
    expect(sw).not.toMatch(/skipWaiting:\s*true/);
  });
});
