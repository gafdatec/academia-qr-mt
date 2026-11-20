import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';

test.describe('portal de la apoderada', () => {
  test.use({ storageState: sessionFile('guardian') });

  test('ve a sus dos hijos (de locales distintos) y nada más', async ({ page }) => {
    await page.goto('/portal');
    await expect(page.getByRole('heading', { level: 1, name: 'Hola, Rosa' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /Mateo/ })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /Valentina/ })).toBeVisible();
    await expect(page.getByText(/Diego|Thiago|Sofía/)).toHaveCount(0);
  });

  test('muestra el código QR de asistencia de su hijo', async ({ page }) => {
    await page.goto('/portal/qr');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Código QR de asistencia' }),
    ).toBeVisible();
    await expect(
      page.getByRole('img', { name: /Código QR de asistencia de/ }).first(),
    ).toBeVisible();
  });

  test('no puede abrir el panel del personal', async ({ page }) => {
    await page.goto('/admin/alumnos');
    await expect(page).toHaveURL(/\/portal/);
  });
});

test.describe('portal del alumno', () => {
  test.use({ storageState: sessionFile('student') });

  test('el alumno ve su propio código QR', async ({ page }) => {
    await page.goto('/portal/qr');
    await expect(
      page.getByRole('img', { name: 'Código QR de asistencia de Mateo Quispe Huamán' }),
    ).toBeVisible();
  });
});
