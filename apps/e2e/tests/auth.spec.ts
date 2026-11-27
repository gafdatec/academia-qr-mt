import { expect, test } from '@playwright/test';
import { credentials, sessionFile } from '../src/env';
import { loginWithForm } from '../src/fixtures';

test.describe('ingreso por rol', () => {
  test('usuario o contraseña incorrectos: mensaje y sigue en el ingreso', async ({ page }) => {
    await page.goto('/ingresar');
    // An unknown user: a wrong password for a real one would count towards its lockout.
    await page.getByLabel('Usuario').fill('nadie.e2e@example.com');
    await page.getByLabel('Contraseña', { exact: true }).fill('no-es-la-clave-123');
    await page.getByRole('button', { name: 'Ingresar' }).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(page).toHaveURL(/\/ingresar/);
  });

  test('administrador de local: formulario de ingreso → panel', async ({ page }) => {
    await loginWithForm(page, 'siteAdmin');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Hola, Ana' })).toBeVisible();
  });

  test('apoderada: formulario de ingreso → portal de la familia', async ({ page }) => {
    await loginWithForm(page, 'guardian');
    await expect(page).toHaveURL(/\/portal$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Hola, Rosa' })).toBeVisible();
  });

  test.describe('con la sesión guardada', () => {
    test.use({ storageState: sessionFile('generalAdmin') });
    test('administradora general: la raíz lleva al panel (solo lectura)', async ({ page }) => {
      await page.goto('/');
      await expect(page).toHaveURL(/\/admin$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Hola, Gabriela' })).toBeVisible();
    });
  });

  test.describe('alumno', () => {
    test.use({ storageState: sessionFile('student') });
    test('el alumno entra a su portal y no al panel', async ({ page }) => {
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/portal/);
      await expect(page.getByRole('heading', { level: 1, name: 'Hola, Mateo' })).toBeVisible();
    });
  });
});

test.describe('primer ingreso del administrador del sistema', () => {
  // Changes the seed password: a retry would sign in with the old one, so it runs once.
  test.describe.configure({ retries: 0 });

  test('debe cambiar la contraseña temporal antes de entrar', async ({ page }) => {
    const { password } = credentials('systemAdmin');
    await loginWithForm(page, 'systemAdmin');
    await expect(page).toHaveURL(/\/cambiar-contrasena/);
    const next = `${password}-e2e-Nueva`;
    await page.getByLabel('Contraseña temporal', { exact: true }).fill(password);
    await page.getByLabel('Nueva contraseña', { exact: true }).fill(next);
    await page.getByLabel('Repite la nueva contraseña', { exact: true }).fill(next);
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hola');
  });
});

test.describe('panel de la marca en el ingreso (F31)', () => {
  test('escritorio: tarjetas flotantes visibles; celular: solo la franja con la marca', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/ingresar');
    const cards = page.getByTestId('auth-panel').locator('[data-float]');
    await expect(cards).toHaveCount(7);
    for (const card of await cards.all()) await expect(card).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cards.first()).toBeHidden();
    await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible();
  });
});
