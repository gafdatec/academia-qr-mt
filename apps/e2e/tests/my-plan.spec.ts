import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { systemAdminPage } from '../src/system-admin';

/**
 * F22 · "Mi plan" (B17). The e2e database is created for the run, so the installation is in
 * its 7-day trial without a license and without billing data. Nothing is written here (the
 * database is shared by every spec): the test opens the screens and the activation dialog only.
 */
test('administrador del sistema: ve la prueba gratis, los planes y la activación', async ({
  browser,
}) => {
  const page = await systemAdminPage(browser);
  await page.goto('/admin');
  const banner = page.getByTestId('subscription-banner');
  await expect(banner).toContainText('Prueba gratis');
  await banner.getByRole('link', { name: 'Activar licencia' }).click();
  await expect(page).toHaveURL(/\/admin\/mi-plan$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mi plan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Prueba gratis' })).toBeVisible();
  // F29: the trial has the Básico limit (B24) and says what happens if it ends unpaid.
  await expect(page.getByText('Prueba gratis: hasta 80 alumnos')).toBeVisible();
  // F33 (B29): the real dates of the power-off and of the deletion.
  const timeline = page.getByTestId('trial-timeline');
  await expect(timeline).toContainText('el sistema se apaga');
  await expect(timeline).toContainText('se borran todos los datos');
  // B36: prices with IGV included; in the trial every plan can be hired by WhatsApp or email.
  const basic = page.getByRole('listitem', { name: 'Plan Básico' });
  await expect(basic).toContainText('S/ 89.00');
  await expect(basic).toContainText('Anual: S/ 890.00 con IGV');
  await expect(basic).not.toContainText('+ IGV');
  await expect(basic.getByRole('link', { name: 'Contratar Básico por WhatsApp' })).toBeVisible();
  // F36: the activated licenses come right after the status, before the plans.
  const licenses = page.getByRole('heading', { name: 'Licencias activadas' });
  await expect(licenses).toBeVisible();
  await expect(page.getByText('Todavía no se activó ninguna licencia.')).toBeVisible();
  const plans = page.getByRole('heading', { name: 'Planes', exact: true });
  const [licensesBox, plansBox] = [await licenses.boundingBox(), await plans.boundingBox()];
  expect(licensesBox && plansBox && licensesBox.y < plansBox.y).toBe(true);
  await page.getByRole('button', { name: 'Activar licencia' }).click();
  const dialog = page.getByRole('dialog', { name: 'Activar licencia' });
  await expect(dialog.getByRole('button', { name: 'Completar datos' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Completar datos' }).click();
  await expect(page.getByRole('dialog', { name: 'Datos de facturación y contrato' })).toBeVisible();
  await page.context().close();
});

test.describe('administrador de local', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test('ve el estado del plan sin activar ni ver datos de facturación', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByTestId('subscription-banner')).toHaveCount(0);
    await page.goto('/admin/mi-plan');
    await expect(page.getByRole('heading', { level: 1, name: 'Mi plan' })).toBeVisible();
    await expect(page.getByText(/lo gestiona el administrador del sistema/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Activar licencia' })).toHaveCount(0);
  });
});
