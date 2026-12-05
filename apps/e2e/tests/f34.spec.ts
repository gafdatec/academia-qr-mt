import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

/**
 * F34 · the new admin panel (B35 API): period, KPIs with their trend, "Ver tabla", and the smart
 * search in the top bar (Ctrl+K). Demo seed data, so the numbers are not asserted, only the parts.
 */
test.describe('panel del administrador', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test('periodo, KPI, "Ver tabla" y sin desplazamiento lateral', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: /^Hola,/ })).toBeVisible();
    const kpis = page.locator('[data-tour="kpis"] > li');
    await expect(kpis).toHaveCount(5);
    await expect(page.getByText('vs. los 30 días anteriores').first()).toBeVisible();

    await page.getByText('12 meses', { exact: true }).click();
    await expect(page.getByText('vs. los 12 meses anteriores').first()).toBeVisible();

    await page.getByRole('button', { name: 'Ver tabla: Ingresos de los últimos 12 meses' }).click();
    const table = page.getByRole('table', { name: 'Ingresos por mes' });
    await expect(table.getByRole('row')).toHaveCount(13);
    await page
      .getByRole('button', { name: 'Ver gráfico: Ingresos de los últimos 12 meses' })
      .click();
    await expect(table).toBeHidden();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(kpis.first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('Ctrl+K abre la búsqueda desde cualquier pantalla y Enter abre la ficha', async ({
    page,
  }) => {
    const { payStudent } = fixture();
    const surname = payStudent.fullName.split(' ').at(-1) ?? payStudent.fullName;
    await page.goto('/admin/pagos');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    const box = page.getByRole('combobox', { name: 'Buscar alumno o apoderado' });
    await expect(box).toBeFocused();
    await box.fill(surname);
    const option = page.getByRole('option', { name: new RegExp(payStudent.fullName) }).first();
    await expect(option).toBeVisible();
    await option.hover();
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await box.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/admin/alumnos/ficha\\?id=${payStudent.id}`));
    await expect(box).toBeHidden();
  });
});
