import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';
import { limaNow } from '../src/lima';

const MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function monthTitle(date: string, delta = 0): string {
  const [year, month] = date.split('-').map(Number) as [number, number];
  const index = year * 12 + (month - 1) + delta;
  return `${MONTHS[index % 12]} ${Math.floor(index / 12)}`;
}

/**
 * F35 · the student record: family, portal and QR as mini cards of the header, and the month's
 * calendar (B35) in a panel that stays in view. Demo seed data: the parts, not the numbers.
 */
test.describe('ficha del alumno', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test('cabecera con mini-tarjetas y calendario del mes en el panel fijo', async ({ page }) => {
    const { scanStudent } = fixture();
    const today = limaNow().date;
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`/admin/alumnos/ficha?id=${scanStudent.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(scanStudent.fullName);

    const header = page.getByRole('region', { name: 'Datos del alumno' });
    await expect(header.getByRole('heading', { name: 'Apoderados' })).toBeVisible();
    await expect(header.getByRole('heading', { name: 'Cuenta del portal' })).toBeVisible();
    await expect(header.getByRole('heading', { name: 'Código QR de asistencia' })).toBeVisible();

    const panel = page.getByRole('complementary', { name: 'Calendario del alumno' });
    await expect(panel.getByText(monthTitle(today), { exact: true })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Resumen del mes' })).toBeVisible();
    await expect(panel.locator('button[aria-current="date"]')).toHaveAttribute('data-date', today);
    await expect(
      panel.getByRole('list', { name: 'Leyenda del calendario' }).getByRole('listitem'),
    ).toHaveCount(9);

    await panel.getByRole('button', { name: 'Mes anterior' }).click();
    await expect(panel.getByText(monthTitle(today, -1), { exact: true })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Resumen del mes' })).toBeVisible();
    await panel.getByRole('button', { name: 'Este mes' }).click();
    await expect(panel.getByText(monthTitle(today), { exact: true })).toBeVisible();

    // the panel stays in view at the bottom of the record
    await page.keyboard.press('End');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const box = await panel.boundingBox();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect(box?.y ?? 999).toBeLessThan(120);

    await header.getByRole('button', { name: 'Mostrar QR' }).click();
    const dialog = page.getByRole('dialog', { name: 'Código QR de asistencia' });
    await expect(dialog.getByRole('img', { name: /Código QR de asistencia de/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cerrar' }).click();
    await expect(dialog).toBeHidden();
  });

  test('en el celular: una columna, el calendario se usa con el teclado y sin desplazamiento lateral', async ({
    page,
  }) => {
    const { scanStudent } = fixture();
    const today = limaNow().date;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/alumnos/ficha?id=${scanStudent.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(scanStudent.fullName);
    await expect(page.getByRole('complementary', { name: 'Calendario del alumno' })).toHaveCount(0);

    const todayButton = page.locator(`button[data-date="${today}"]`);
    await todayButton.focus();
    await page.keyboard.press('PageUp');
    await expect(page.getByText(monthTitle(today, -1), { exact: true })).toBeVisible();
    await expect(page.locator('button[data-date]:focus')).toHaveCount(1);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
