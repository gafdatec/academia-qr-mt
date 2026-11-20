import { randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

/**
 * F15 · screens of the client feedback of 16-nov-2026 (B13): pago a cuenta, uniform delivery
 * and leave (descanso). Runs on the demo student that pays in billing.spec.ts; every flow uses
 * its own new charge (unique description) and the leave is cancelled at the end, so nothing
 * here changes what the other tests expect.
 */
test.use({ storageState: sessionFile('siteAdmin') });

const tag = () => randomBytes(3).toString('hex');

async function openRecord(page: Page): Promise<void> {
  const { payStudent } = fixture();
  await page.goto(`/admin/alumnos/ficha?id=${payStudent.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(payStudent.fullName);
}

/** "Nuevo cargo" in the record; returns the row of the new charge. */
async function newCharge(page: Page, concept: string, description: string, amount: string) {
  await page.getByRole('button', { name: 'Nuevo cargo' }).click();
  const dialog = page.getByRole('dialog', { name: /Nuevo cargo/ });
  await dialog.getByLabel('Concepto').selectOption({ label: concept });
  await dialog.getByLabel('Detalle').fill(description);
  await dialog.getByLabel('Monto (S/)').first().fill(amount);
  return dialog;
}

test('pago a cuenta: un pago menor al saldo pide cuándo paga el resto', async ({ page }) => {
  await openRecord(page);
  const description = `Torneo e2e ${tag()}`;
  const create = await newCharge(page, 'Torneo', description, '80');
  await create.getByRole('button', { name: 'Crear cargo' }).click();
  await expect(create).toBeHidden();

  const row = page.getByRole('listitem').filter({ hasText: description });
  await row.getByRole('button', { name: 'Cobrar' }).click();
  const pay = page.getByRole('dialog', { name: /Registrar pago/ });
  await pay.getByLabel('Monto recibido (S/)').fill('30');
  await pay.getByRole('button', { name: 'Registrar pago' }).click();

  const plan = page.getByRole('dialog', { name: 'Pago a cuenta: ¿cuándo paga el resto?' });
  await expect(plan).toBeVisible();
  await plan.getByRole('button', { name: 'El resto en 15 días' }).click();
  await plan.getByRole('button', { name: 'Guardar cronograma' }).click();
  await expect(plan).toBeHidden();
  await expect(page.getByText(/Cronograma guardado para/)).toBeVisible();

  await expect(row.getByText('Pago a cuenta · cronograma')).toBeVisible();
  await expect(row.getByText('Pagada')).toBeVisible();
  await expect(row.getByText('Por pagar')).toBeVisible();
  await expect(row.getByText(/Próxima fecha/)).toBeVisible();
});

test('cargo nuevo en partes y entrega de uniforme', async ({ page }) => {
  await openRecord(page);
  const description = `Uniforme e2e ${tag()}`;
  const create = await newCharge(page, 'Uniforme', description, '60');
  await create.getByRole('checkbox', { name: /Pagar en partes/ }).check();
  await create.getByRole('button', { name: '50 % ahora y 50 % en 15 días' }).click();
  await create.getByRole('button', { name: 'Crear cargo' }).click();
  await expect(create).toBeHidden();

  const row = page.getByRole('listitem').filter({ hasText: description });
  await expect(row.getByText('Pago a cuenta · cronograma')).toBeVisible();
  await expect(row.getByText('Uniforme sin entregar')).toBeVisible();

  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Uniforme' }) });
  const pending = card.getByRole('listitem').filter({ hasText: description });
  await pending.getByRole('button', { name: 'Registrar entrega' }).click();
  const deliver = page.getByRole('dialog', { name: 'Registrar entrega de uniforme' });
  await deliver.getByLabel('Qué se entregó').fill('Camiseta, short y medias · talla 8');
  await deliver.getByLabel('Quién lo recibió (opcional)').fill('Mamá');
  await deliver.getByRole('button', { name: 'Registrar entrega' }).click();
  await expect(deliver).toBeHidden();
  await expect(page.getByText(/Se registró la entrega de uniforme/)).toBeVisible();
  await expect(card.getByText(/Camiseta, short y medias · talla 8/).first()).toBeVisible();
  await expect(row.getByText(/Entregado el/)).toBeVisible();
});

test('descanso: vista previa de vencimientos, etiqueta en la ficha y anulación', async ({
  page,
}) => {
  await openRecord(page);
  const menu = page.getByRole('button', { name: /^Acciones para la matrícula en / }).first();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Registrar descanso' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar descanso' });
  await expect(dialog.getByRole('status')).toContainText('14 días');
  await dialog.getByLabel('Motivo').fill('Esguince de tobillo (e2e)');
  await dialog.getByRole('button', { name: 'Registrar descanso' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/^Descanso de .* \(14 días\)/)).toBeVisible();
  await expect(page.getByText(/En descanso hasta el/).first()).toBeVisible();

  // Cleanup through the UI as well: "Anular" gives every day back.
  const history = page.getByRole('listitem').filter({ hasText: 'Esguince de tobillo (e2e)' });
  await history.getByRole('button', { name: 'Anular' }).click();
  const cancel = page.getByRole('dialog', { name: 'Anular descanso' });
  await cancel.getByLabel('Motivo').fill('Prueba automática');
  await cancel.getByRole('button', { name: 'Anular descanso' }).click();
  await expect(cancel).toBeHidden();
  await expect(page.getByText(/Se anuló el descanso/)).toBeVisible();
  await expect(history.getByText('Anulado')).toBeVisible();
});
