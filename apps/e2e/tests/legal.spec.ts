import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';

/**
 * F23 · public legal pages (B18). The e2e database has no academy billing data, so the terms
 * are public and the privacy policy says it is not published yet. Nothing is written here.
 */
test('ingreso: enlaza los términos, que se leen sin sesión con sus versiones', async ({ page }) => {
  await page.goto('/ingresar');
  const legal = page.getByRole('navigation', { name: 'Documentos legales' });
  await expect(legal.getByRole('link', { name: 'Política de privacidad' })).toBeVisible();
  await legal.getByRole('link', { name: 'Términos y condiciones' }).click();
  await expect(page).toHaveURL(/\/legal\/terminos$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Términos y Condiciones del Servicio' }),
  ).toBeVisible();
  await expect(page.getByText(/^Versión \d+\.\d+ · vigente desde el /)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Qué cambió en esta versión' })).toBeVisible();
  const versions = page.getByRole('region', { name: 'Versiones' });
  await expect(versions.getByRole('link', { name: /Vigente/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  // A version that does not exist: a clear message and the way back.
  await page.goto('/legal/terminos?version=99.0');
  await expect(page.getByText('No encontramos la versión 99.0 de este documento.')).toBeVisible();
  await page.getByRole('link', { name: 'Ver la versión vigente' }).click();
  await expect(page.getByText(/^Versión \d+\.\d+ · vigente desde el /)).toBeVisible();
});

test('política de privacidad: aviso mientras la academia no completa sus datos', async ({
  page,
}) => {
  await page.goto('/legal/privacidad');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Política de privacidad' }),
  ).toBeVisible();
  await expect(page.getByText(/todavía no publicó su política de privacidad/)).toBeVisible();
});

test.describe('portal de la familia', () => {
  test.use({ storageState: sessionFile('guardian') });

  test('el pie del portal enlaza la política de privacidad', async ({ page }) => {
    await page.goto('/portal');
    const legal = page.getByRole('navigation', { name: 'Documentos legales' });
    await legal.getByRole('link', { name: 'Política de privacidad' }).click();
    await expect(page).toHaveURL(/\/legal\/privacidad$/);
  });
});
