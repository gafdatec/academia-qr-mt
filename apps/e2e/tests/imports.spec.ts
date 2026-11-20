import { fileURLToPath } from 'node:url';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ApiClient } from '../src/api';
import { credentials, sessionFile } from '../src/env';

/**
 * F17 · bulk load from Excel (B15). The workbook `fixtures/carga-e2e.xlsx` is the official
 * template with fictitious rows for the demo site LIM-01: a new group and fee plan, three
 * guardians (one without the data consent) and three students (one with an invalid DNI, which
 * is skipped with its family). The system admin reviews and loads it; the site admin then sees
 * the dashboard notice of guardians without the data consent.
 */
const WORKBOOK = fileURLToPath(new URL('../fixtures/carga-e2e.xlsx', import.meta.url));

test.describe.configure({ mode: 'serial' });

/**
 * Session of the system admin. `auth.spec.ts` (runs first) replaces the seed's temporary
 * password with `<password>-e2e-Nueva`; if this file runs alone, the change is made here.
 */
async function systemAdminPage(browser: Browser): Promise<Page> {
  const { username, password } = credentials('systemAdmin');
  const changed = `${password}-e2e-Nueva`;
  let api = await ApiClient.signIn({ username, password: changed }).catch(() => null);
  if (!api) {
    const first = await ApiClient.signIn({ username, password });
    await first.post('/auth/password/change', { currentPassword: password, newPassword: changed });
    await first.dispose();
    api = await ApiClient.signIn({ username, password: changed });
  }
  const file = sessionFile('systemAdmin');
  await api.saveSession(file);
  await api.dispose();
  const context = await browser.newContext({ storageState: file });
  return context.newPage();
}

test('administrador del sistema: revisa y carga el Excel de la plantilla', async ({ browser }) => {
  const page = await systemAdminPage(browser);
  await page.goto('/admin');
  await page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('link', { name: 'Carga masiva' })
    .click();
  await expect(page).toHaveURL(/\/admin\/carga-masiva$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Carga masiva' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Descargar plantilla' })).toHaveAttribute(
    'href',
    /\/plantillas\/.+\.xlsx$/,
  );

  // Step 2: the review writes nothing and lists the problems by sheet/row/column.
  await page.getByLabel('Elegir archivo').setInputFiles(WORKBOOK);
  const issues = page.getByRole('table', { name: 'Observaciones' });
  await expect(issues).toBeVisible();
  await expect(issues).toContainText('Documento inválido (DNI = 8 dígitos).');
  await expect(page.getByRole('heading', { name: 'Apoderados' })).toBeVisible();

  // A retry of this test finds the students already loaded (nothing new to load).
  const load = page.getByRole('button', { name: 'Cargar 2 alumnos' });
  if (await load.isVisible()) {
    await load.click();
    const dialog = page.getByRole('dialog', { name: '¿Cargar el archivo?' });
    await expect(dialog).toContainText('Se crearán 2 alumnos con su matrícula');
    await expect(dialog).toContainText('1 apoderado queda pendiente de autorización');
    await dialog.getByRole('button', { name: 'Cargar' }).click();
    await expect(page.getByText(/Carga terminada: 2 alumnos y 2 apoderados nuevos/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('table', { name: 'Filas no cargadas' })).toContainText(
      'Documento inválido',
    );
  }

  // History: the load and its skipped rows.
  const history = page.getByRole('region', { name: 'Cargas anteriores' });
  await history
    .getByRole('button', { name: /carga-e2e\.xlsx/ })
    .first()
    .click();
  const detail = page.getByRole('dialog', { name: 'Detalle de la carga' });
  await expect(detail.getByRole('table', { name: 'Filas no cargadas' })).toBeVisible();
  await page.context().close();
});

test.describe('administrador del local', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test('ve el aviso de apoderados sin autorización y no tiene la carga masiva', async ({
    page,
  }) => {
    await page.goto('/admin');
    const notice = page.getByRole('region', { name: 'Apoderados sin autorización de datos' });
    await expect(notice).toContainText('1 apoderado no tiene registrada la autorización de datos');
    await notice.getByRole('link', { name: 'Revisar en Apoderados' }).click();
    await expect(page).toHaveURL(/\/admin\/apoderados\?autorizacion=pendiente$/);
    const row = page.getByRole('main').getByRole('link').filter({ hasText: 'Jorge' });
    await expect(row).toContainText('Autorización pendiente');
    await expect(row).toContainText('Hijos: Valeria');

    await expect(
      page
        .getByRole('navigation', { name: 'Secciones' })
        .getByRole('link', { name: 'Carga masiva' }),
    ).toHaveCount(0);
    await page.goto('/admin/carga-masiva');
    await expect(page.getByRole('heading', { level: 1, name: 'Sin acceso' })).toBeVisible();
  });
});
