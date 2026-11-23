import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { systemAdminPage } from '../src/system-admin';

/**
 * F24 · "Datos por anonimizar" (B19). The e2e database is created for the run, so nobody
 * left the academy 2 years ago: the screen opens from the menu and shows its empty state.
 * Nothing is written here (the database is shared by every spec).
 */
test('administrador del sistema: abre la lista desde el menú', async ({ browser }) => {
  const page = await systemAdminPage(browser);
  await page.goto('/admin');
  await page.getByRole('link', { name: 'Datos por anonimizar' }).first().click();
  await expect(page).toHaveURL(/\/admin\/datos-por-anonimizar$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Datos por anonimizar' })).toBeVisible();
  await expect(
    page.getByText(/No hay alumnos por anonimizar en los próximos 30 días/),
  ).toBeVisible();
});

test.describe('administrador de local', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test('no la ve en el menú ni puede abrirla', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Datos por anonimizar' })).toHaveCount(0);
    await page.goto('/admin/datos-por-anonimizar');
    await expect(page.getByRole('heading', { name: 'Sin acceso' })).toBeVisible();
  });
});
