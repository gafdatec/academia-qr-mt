import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

test.use({ storageState: sessionFile('siteAdmin') });

test('cobro en la ficha del alumno: registra el pago y abre su recibo', async ({ page }) => {
  const { payStudent } = fixture();
  await page.goto(`/admin/alumnos/ficha?id=${payStudent.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(payStudent.fullName);

  await page.getByRole('button', { name: 'Registrar pago' }).first().click();
  const dialog = page.getByRole('dialog', { name: `Registrar pago · ${payStudent.fullName}` });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Monto recibido (S/)').fill('20.00');
  await dialog.getByRole('button', { name: 'Registrar pago' }).click();
  await expect(dialog).toBeHidden();

  // F15: S/ 20 leaves the oldest charge partly paid, so the app asks when the rest is paid.
  const plan = page.getByRole('dialog', { name: 'Pago a cuenta: ¿cuándo paga el resto?' });
  await plan.getByRole('button', { name: 'Ahora no' }).click();
  await expect(plan).toBeHidden();

  const notice = page.getByText(/Se registró el pago de S\/\s?20\.00/);
  await expect(notice).toContainText(payStudent.fullName);
  await page.getByRole('link', { name: 'Ver e imprimir recibo' }).click();
  await expect(page).toHaveURL(/\/admin\/pagos\/recibo/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Recibo de pago N.º');
  await expect(page.getByText(payStudent.fullName).first()).toBeVisible();
});
