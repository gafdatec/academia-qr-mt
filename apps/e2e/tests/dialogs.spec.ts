import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';

/**
 * F20 · polished dialogs: titled sections, rows whose controls line up (no margin hacks) and
 * the guardian panel of "Nuevo alumno". The "Nuevo local" layout is a SYSTEM_ADMIN dialog,
 * covered by the unit tests (sites-screen.spec.tsx), like the other SYSTEM_ADMIN screens.
 */
test.describe('administrador del local', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test('1440×900: "Nuevo alumno" — sections, aligned document search and the lookup hint', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin/alumnos');
    await page.getByRole('button', { name: 'Nuevo alumno' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo alumno' });
    await expect(dialog.getByRole('group', { name: 'Alumno' })).toBeVisible();
    const guardian = dialog.getByRole('group', { name: 'Apoderado principal' });
    await expect(guardian).toBeVisible();
    await expect(
      guardian.getByText(/Busca al apoderado por su documento\. Si aún no/),
    ).toBeVisible();

    const rowTops = async () =>
      Promise.all(
        [
          guardian.getByRole('combobox', { name: 'Documento' }),
          guardian.getByLabel('Número de documento del apoderado'),
          guardian.getByRole('button', { name: 'Buscar' }),
        ].map(async (control) => Math.round((await control.boundingBox())?.y ?? -1)),
      );
    const [select, input, button] = await rowTops();
    expect(Math.abs((select ?? 0) - (input ?? 100))).toBeLessThanOrEqual(1);
    expect(Math.abs((input ?? 0) - (button ?? 100))).toBeLessThanOrEqual(1);

    // an invalid document shows its error under the field and the row stays aligned
    await guardian.getByLabel('Número de documento del apoderado').fill('123');
    await guardian.getByRole('button', { name: 'Buscar' }).click();
    await expect(guardian.getByText('El DNI tiene 8 dígitos.')).toBeVisible();
    const [, inputAfter, buttonAfter] = await rowTops();
    expect(Math.abs((inputAfter ?? 0) - (buttonAfter ?? 100))).toBeLessThanOrEqual(1);

    // "Opcional" tag instead of "(opcional)" in the label, same accessible name
    await expect(dialog.getByLabel('Observaciones (opcional)')).toBeVisible();
    await expect(dialog.getByText('Opcional', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
  });
});
