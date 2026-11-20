import { expect, type Page, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

/**
 * F19 · wide screens, part 2: the other office screens, the long dialogs, the lists' page and
 * filters in the URL and the family portal on PC. Same reference sizes as F18 (layout.spec.ts).
 */
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1536, height: 730 },
  { width: 1920, height: 1080 },
];

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function visitAll(page: Page, paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await noSidewaysScroll(page);
  }
}

test.describe('administrador del local', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  for (const size of SIZES) {
    test(`${size.width}×${size.height}: no sideways scroll on the F19 screens`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await visitAll(page, [
        '/admin/grupos',
        '/admin/planes',
        '/admin/clases-canceladas',
        '/admin/dispositivos',
        '/admin/locales',
        '/admin/notificaciones',
        '/admin/reportes',
        '/admin/sincronizacion',
      ]);
      // records of a group and of a guardian, opened from their lists
      await page.goto('/admin/grupos');
      await page.getByRole('main').getByRole('link').filter({ hasText: /Sub-/ }).first().click();
      await expect(page).toHaveURL(/\/admin\/grupos\/ficha\?id=/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await noSidewaysScroll(page);
      await page.goto('/admin/apoderados');
      await page
        .getByRole('main')
        .getByRole('link')
        .filter({ hasText: /Hijos:/ })
        .first()
        .click();
      await expect(page).toHaveURL(/\/admin\/apoderados\/ficha\?id=/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await noSidewaysScroll(page);
    });
  }

  test('reportes: 2 × 2 on a laptop, the four in one row from 1536 px', async ({ page }) => {
    const tops = async () =>
      page
        .locator('main section[aria-labelledby]')
        .evaluateAll((cards) => cards.map((c) => Math.round(c.getBoundingClientRect().top)));
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/admin/reportes');
    await expect(page.getByRole('heading', { name: 'Padrón de alumnos' })).toBeVisible();
    expect(new Set(await tops()).size).toBe(2);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect.poll(async () => new Set(await tops()).size).toBe(1);
  });

  test('alumnos: "Atrás" from a record keeps the filter and the search, never in the URL', async ({
    page,
  }) => {
    const { payStudent } = fixture();
    const surname = payStudent.fullName.split(' ').at(-1) ?? payStudent.fullName;
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/admin/alumnos');
    await page.getByRole('button', { name: 'Todos', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/alumnos\?estado=ALL$/);
    await page.getByLabel('Buscar alumno por nombre o documento').fill(surname);
    const row = page.getByRole('link', { name: new RegExp(payStudent.fullName) });
    await expect(row).toBeVisible();
    expect(page.url()).not.toContain(encodeURIComponent(surname));
    expect(page.url()).not.toContain(surname);

    await row.click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(payStudent.fullName);
    // the record's own back link carries the same filters
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Alumnos', exact: true }),
    ).toHaveAttribute('href', '/admin/alumnos?estado=ALL');
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/alumnos\?estado=ALL$/);
    await expect(page.getByRole('button', { name: 'Todos', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByLabel('Buscar alumno por nombre o documento')).toHaveValue(surname);
  });

  test('1366×768: the "Nuevo alumno" dialog shows its two columns and the buttons without scrolling the page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/admin/alumnos');
    await page.getByRole('button', { name: 'Nuevo alumno' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo alumno' });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.height ?? 0).toBeLessThanOrEqual(768 * 0.85 + 1);
    await expect(dialog.getByRole('button', { name: 'Registrar alumno' })).toBeInViewport();
    const [student, guardian] = await dialog
      .locator('form > fieldset')
      .evaluateAll((sets) => sets.map((s) => s.getBoundingClientRect().top));
    expect(Math.abs((student ?? 0) - (guardian ?? 1000))).toBeLessThan(8);
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
  });
});

// Usuarios and Correos are SYSTEM_ADMIN screens, whose seed password the auth test changes:
// their layout is covered by the unit tests; here the audit trail (GENERAL_ADMIN reads it).
test.describe('administrador general', () => {
  test.use({ storageState: sessionFile('generalAdmin') });

  test('auditoría: no sideways scroll and its filters live in the URL', async ({ page }) => {
    for (const size of [SIZES[0], SIZES[2]]) {
      await page.setViewportSize(size as { width: number; height: number });
      await visitAll(page, ['/admin/auditoria']);
    }
    await page.selectOption('#audit-action', 'CREATE');
    await expect(page).toHaveURL(/\/admin\/auditoria\?accion=CREATE$/);
    await page.reload();
    await expect(page.locator('#audit-action')).toHaveValue('CREATE');
  });
});

test.describe('portal de la apoderada en PC', () => {
  test.use({ storageState: sessionFile('guardian') });

  test('1366×768: hijos en grilla y ficha en dos columnas con el QR, el horario y los pagos', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/portal');
    const mateo = page.getByRole('heading', { level: 2, name: /Mateo/ });
    const valentina = page.getByRole('heading', { level: 2, name: /Valentina/ });
    await expect(mateo).toBeVisible();
    const [a, b] = await Promise.all([mateo.boundingBox(), valentina.boundingBox()]);
    expect(Math.abs((a?.y ?? 0) - (b?.y ?? 1000))).toBeLessThan(4); // side by side
    await noSidewaysScroll(page);

    await page.getByRole('link', { name: /Ver horario, asistencias y pagos de Mateo/ }).click();
    const grid = page.locator('[data-layout="wide"]');
    await expect(grid).toBeVisible();
    await expect(grid.locator(':scope > div')).toHaveCount(2);
    const left = grid.locator(':scope > div').first();
    const right = grid.locator(':scope > div').last();
    await expect(left.getByRole('link', { name: 'Mostrar código QR' })).toBeInViewport();
    await expect(left.getByRole('heading', { name: 'Horario' })).toBeInViewport();
    await expect(right.getByRole('heading', { name: 'Asistencias' })).toBeInViewport();
    await expect(right.getByRole('heading', { name: 'Pagos', exact: true })).toBeVisible();
    await noSidewaysScroll(page);
  });

  test('celular: la ficha del hijo sigue en una columna', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/portal');
    await page.getByRole('link', { name: /Ver horario, asistencias y pagos de Mateo/ }).click();
    await expect(page.locator('[data-layout="narrow"]')).toBeVisible();
    await noSidewaysScroll(page);
  });
});
