import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

/**
 * F39 · debt reminders by WhatsApp (B37, `wa.me`). The WhatsApp page is never reached: the
 * test answers `https://wa.me/*` itself and only checks the address the browser opened (the
 * number and the message written by the API) and that the reminder was counted.
 */
test.describe('recordatorio por WhatsApp', () => {
  test.beforeEach(async ({ context }) => {
    await context.route('https://wa.me/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<p>WhatsApp</p>' }),
    );
  });

  test.describe('admin general', () => {
    test.use({ storageState: sessionFile('generalAdmin') });

    test('abre WhatsApp con el mensaje desde la ficha y cuenta el recordatorio', async ({
      page,
    }) => {
      const { scanStudent } = fixture();
      await page.goto(`/admin/alumnos/ficha?id=${scanStudent.id}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(scanStudent.fullName);
      await page.getByRole('button', { name: 'Recordar por WhatsApp' }).click();
      const dialog = page.getByRole('dialog', { name: 'Recordar por WhatsApp' });
      const message = dialog.getByTestId('whatsapp-message');
      await expect(message).toContainText('tiene un pago pendiente de S/');
      const link = dialog.getByRole('link', { name: 'Abrir WhatsApp' });
      await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\/51\d{9}\?text=/);
      const popup = page.waitForEvent('popup');
      await link.click();
      const opened = await popup;
      expect(decodeURIComponent(new URL(opened.url()).searchParams.get('text') ?? '')).toBe(
        (await message.textContent()) ?? '',
      );
      await opened.close();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(/Se abrió WhatsApp con el recordatorio de/)).toBeVisible();
      await expect(page.getByText(/WhatsApp ×\d+/).first()).toBeVisible();
    });
  });

  test.describe('admin del local', () => {
    test.use({ storageState: sessionFile('siteAdmin') });

    test('"Deudores" lista a quién recordar y muestra la plantilla sin poder cambiarla', async ({
      page,
    }) => {
      const { scanStudent } = fixture();
      await page.goto('/admin/pagos');
      await page.getByRole('button', { name: 'Deudores' }).click();
      await expect(page.getByText(/alumnos? deben? S\/\s?[\d.,]+ vencidos\./)).toBeVisible();
      await expect(page.getByRole('link', { name: scanStudent.fullName })).toBeVisible();
      await expect(page.getByText(/Recordado \d+ (vez|veces) por WhatsApp/).first()).toBeVisible();

      await page.getByRole('button', { name: 'Plantilla de WhatsApp' }).click();
      const dialog = page.getByRole('dialog', { name: 'Plantilla de WhatsApp' });
      await expect(dialog.getByText(/Solo el administrador del sistema/)).toBeVisible();
      await expect(dialog.getByLabel('Mensaje')).toHaveValue(/\{apoderado\}/);
      await expect(dialog.getByRole('button', { name: 'Guardar plantilla' })).toHaveCount(0);
    });
  });
});
