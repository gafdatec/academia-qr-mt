import { expect, type Page, test } from '@playwright/test';
import { sessionFile } from '../src/env';

/** Width and height from the IHDR chunk of a PNG (bytes 16–23). */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}
interface Manifest {
  id: string;
  start_url: string;
  display: string;
  icons: ManifestIcon[];
  shortcuts: Array<{ url: string; icons: ManifestIcon[] }>;
}

test.describe('app instalable', () => {
  test('manifiesto: íconos PNG reales (Android, maskable) y accesos directos', async ({
    request,
  }) => {
    const manifest = (await (await request.get('/manifest.webmanifest')).json()) as Manifest;
    expect(manifest.id).toBe('/');
    expect(manifest.start_url).toBe('/inicio');
    expect(manifest.display).toBe('standalone');
    const icons = [...manifest.icons, ...manifest.shortcuts.flatMap((s) => s.icons)].filter(
      (i) => i.type === 'image/png',
    );
    expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const icon of icons) {
      const res = await request.get(icon.src);
      expect(res.headers()['content-type']).toBe('image/png');
      const { width, height } = pngSize(await res.body());
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
    expect(manifest.shortcuts.map((s) => s.url)).toEqual(['/admin/escaner', '/portal/qr']);
  });

  test('iPhone: ícono de inicio y pantallas de arranque del tamaño exacto', async ({
    page,
    request,
  }) => {
    await page.goto('/ingresar');
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect(touch).toBeTruthy();
    expect(pngSize(await (await request.get(touch ?? '')).body())).toEqual({
      width: 180,
      height: 180,
    });
    const splash = await page
      .locator('link[rel="apple-touch-startup-image"]')
      .evaluateAll((links) => links.map((l) => l.getAttribute('href') ?? ''));
    expect(splash.length).toBeGreaterThanOrEqual(10);
    for (const href of splash) {
      const [, w, h] = href.match(/apple-splash-(\d+)x(\d+)\.png$/) ?? [];
      expect(pngSize(await (await request.get(href)).body())).toEqual({
        width: Number(w),
        height: Number(h),
      });
    }
  });
});

/** Waits until the service worker controls the page (precache done). */
async function serviceWorkerReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
        once: true,
      }),
    );
  });
}

test.describe('inicio de la app según el rol', () => {
  test.use({ serviceWorkers: 'allow', storageState: sessionFile('siteAdmin') });

  test('administrador de local: abre el escáner, también sin Internet', async ({
    page,
    context,
  }) => {
    await page.goto('/inicio');
    await expect(page).toHaveURL(/\/admin\/escaner$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Escáner QR' })).toBeVisible();
    await serviceWorkerReady(page);

    await context.setOffline(true);
    await page.goto('/inicio');
    await expect(page).toHaveURL(/\/admin\/escaner$/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Escáner QR' })).toBeVisible();
    await context.setOffline(false);
  });
});

test.describe('inicio de la app de la familia', () => {
  test.use({ storageState: sessionFile('guardian') });

  test('apoderada: abre directo el QR de sus hijos', async ({ page }) => {
    await page.goto('/inicio');
    await expect(page).toHaveURL(/\/portal\/qr$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Código QR de asistencia' }),
    ).toBeVisible();
  });
});
