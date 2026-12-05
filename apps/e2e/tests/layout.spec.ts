import { expect, type Page, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

/**
 * F18 · wide screens. The client's office uses laptops: the reference sizes are a 1366×768
 * laptop, a Full HD laptop at 125 % Windows scaling (1536×730 usable) and a 1920×1080 monitor;
 * the phone keeps the one-column layout. Scrolling is allowed; what is checked is that the
 * width is used, nothing overflows sideways and what matters in a record is on the first screen.
 */
test.use({ storageState: sessionFile('siteAdmin') });

const SCREENS = [
  '/admin',
  '/admin/alumnos',
  '/admin/apoderados',
  '/admin/pagos',
  '/admin/asistencia',
];

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function openRecord(page: Page): Promise<string> {
  const { payStudent } = fixture();
  await page.goto(`/admin/alumnos/ficha?id=${payStudent.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(payStudent.fullName);
  return payStudent.fullName;
}

for (const size of [
  { width: 1366, height: 768 },
  { width: 1536, height: 730 },
  { width: 1920, height: 1080 },
]) {
  test(`${size.width}×${size.height}: no sideways scroll on the F18 screens`, async ({ page }) => {
    await page.setViewportSize(size);
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await noSidewaysScroll(page);
    }
  });
}

test('1366×768 laptop: the record shows name, payment status and "Registrar pago" without scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openRecord(page);
  await expect(page.locator('[data-layout="wide"]')).toBeVisible();
  for (const target of [
    page.getByRole('heading', { level: 1 }),
    page.getByText('Estado', { exact: true }).first(),
    page.getByRole('button', { name: 'Registrar pago' }),
  ]) {
    await expect(target).toBeInViewport();
  }
  await noSidewaysScroll(page);
});

test('1920×1080 monitor: work column + calendar panel (F35) and the content uses the width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openRecord(page);
  const grid = page.locator('[data-layout="xwide"]');
  await expect(grid).toBeVisible();
  await expect(grid.locator(':scope > div')).toHaveCount(1);
  await expect(grid.locator(':scope > aside')).toHaveCount(1);
  const share = await page.evaluate(() => {
    const main = document.getElementById('contenido');
    const aside = document.querySelector('aside');
    if (!main || !aside) return 0;
    return (
      main.getBoundingClientRect().width / (window.innerWidth - aside.getBoundingClientRect().width)
    );
  });
  expect(share).toBeGreaterThanOrEqual(0.85);
});

test('folding the sidebar gives the width back and is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/admin');
  const aside = page.getByRole('complementary', { name: 'Menú principal' });
  const before = (await aside.boundingBox())?.width ?? 0;
  await aside.getByRole('button', { name: 'Contraer menú' }).click();
  await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeLessThan(before);
  await page.reload();
  await expect(aside.getByRole('button', { name: 'Mostrar el menú completo' })).toBeVisible();
  await aside.getByRole('link', { name: 'Alumnos' }).click();
  await expect(page).toHaveURL(/\/admin\/alumnos/);
  await aside.getByRole('button', { name: 'Mostrar el menú completo' }).click();
  await expect(aside.getByRole('button', { name: 'Contraer menú' })).toBeVisible();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the record keeps one column and nothing overflows', async ({ page }) => {
    await openRecord(page);
    await expect(page.locator('[data-layout="narrow"]')).toBeVisible();
    await noSidewaysScroll(page);
  });
});
