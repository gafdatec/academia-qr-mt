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

test.describe('botón "Instalar app" (F38)', () => {
  test('aparece con el aviso del navegador y abre su diálogo de instalación', async ({ page }) => {
    await page.goto('/ingresar');
    await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible();
    // Without the browser's event (headless Chromium never fires it) there is no button.
    const card = page.getByRole('region', { name: /funciona incluso sin internet/ });
    await expect(card).toHaveCount(0);

    // The app keeps the event once React is running: fire a stand-in until the card shows.
    await expect(async () => {
      await page.evaluate(() => {
        const w = window as Window & { __installPrompts?: number };
        const event = new Event('beforeinstallprompt', { cancelable: true });
        Object.assign(event, {
          prompt: async () => {
            w.__installPrompts = (w.__installPrompts ?? 0) + 1;
          },
          userChoice: Promise.resolve({ outcome: 'accepted' }),
        });
        window.dispatchEvent(event);
      });
      await expect(card).toBeVisible({ timeout: 1_000 });
    }).toPass();

    await card.getByRole('button', { name: 'Instalar app' }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as Window & { __installPrompts?: number }).__installPrompts),
      )
      .toBe(1);
    await expect(card).toHaveCount(0);
  });
});
