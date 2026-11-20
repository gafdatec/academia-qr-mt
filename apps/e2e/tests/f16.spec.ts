import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

/**
 * F16 · client feedback of 16-nov-2026, part 2: debt reminders by email (the three admin roles,
 * GENERAL_ADMIN included), and the coach (dashboard notice, "Sin profesor" filter, "Prof." in
 * the family portal). The red alarm of the scanner is covered by the web component tests and
 * the API e2e `b13-unenrolled-qr`: the fake camera of this suite plays one QR only.
 * Mail runs in `log` mode here: the reminders are queued, nothing leaves the server.
 */
const SENT_ONE = /Se envió el aviso de deuda de|Hoy ya se envió un aviso de deuda/;

test.describe('correos de deuda', () => {
  test.describe('admin general', () => {
    test.use({ storageState: sessionFile('generalAdmin') });

    test('envía el aviso de deuda de un alumno (su única acción de cobros)', async ({ page }) => {
      const { scanStudent } = fixture();
      await page.goto(`/admin/alumnos/ficha?id=${scanStudent.id}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(scanStudent.fullName);
      await expect(page.getByRole('button', { name: 'Registrar pago' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Enviar aviso de deuda' }).click();
      const dialog = page.getByRole('dialog', { name: 'Enviar aviso de deuda' });
      await expect(dialog).toContainText('apoderado principal');
      await dialog.getByRole('button', { name: 'Enviar correo' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(SENT_ONE)).toBeVisible();
    });
  });

  test.describe('admin del local', () => {
    test.use({ storageState: sessionFile('siteAdmin') });

    test('"Enviar avisos a todos los morosos" muestra la vista previa y confirma', async ({
      page,
    }) => {
      await page.goto('/admin/pagos');
      await page.getByRole('button', { name: 'Enviar avisos a todos los morosos' }).click();
      const dialog = page.getByRole('dialog', { name: 'Avisos de deuda por correo' });
      await expect(dialog.getByText(/pagos vencidos\./)).toBeVisible();
      await expect(dialog.getByText(/Modo de prueba/)).toBeVisible();
      const send = dialog.getByRole('button', { name: /^Enviar \d+ correos?$/ });
      if (await send.isVisible()) {
        await send.click();
        await expect(dialog).toBeHidden();
        await expect(
          page.getByText(/Se enviaron \d+ avisos? de deuda|No se enviaron/),
        ).toBeVisible();
      } else {
        // Every overdue family was already reminded today (a re-run on the same database).
        await expect(dialog.getByText('No hay correos nuevos para enviar.')).toBeVisible();
        await dialog.getByRole('button', { name: 'Cancelar' }).click();
      }
    });
  });
});

test.describe('profesor', () => {
  test.describe('admin del local', () => {
    test.use({ storageState: sessionFile('siteAdmin') });

    test('aviso de grupos sin profesor en el inicio y filtro "Sin profesor"', async ({ page }) => {
      const { siteId } = fixture();
      const name = `E2E sin profesor ${randomBytes(3).toString('hex')}`;
      const res = await page.request.post('/api/v1/groups', {
        data: {
          siteId,
          name,
          schedules: [{ weekday: 'SUNDAY', startTime: '07:00', endTime: '08:00' }],
        },
        headers: { 'x-site-id': siteId },
      });
      expect(res.status()).toBe(201);
      const group = (await res.json()) as { id: string };

      await page.goto('/admin');
      const notice = page.getByRole('region', { name: 'Grupos sin profesor' });
      await expect(notice).toContainText(/no tienen? profesor/);
      await notice.getByRole('link', { name: 'Completar en Grupos' }).click();
      await expect(page).toHaveURL(/\/admin\/grupos\?profesor=sin/);
      await expect(page.getByRole('checkbox', { name: 'Sin profesor' })).toBeChecked();
      const row = page.getByRole('link').filter({ hasText: name });
      await expect(row.getByText('Sin profesor', { exact: true })).toBeVisible();

      // Leave the demo data as it was (soft delete).
      const removed = await page.request.delete(`/api/v1/groups/${group.id}`, {
        headers: { 'x-site-id': siteId },
      });
      expect(removed.ok()).toBe(true);
    });
  });

  test.describe('apoderada', () => {
    test.use({ storageState: sessionFile('guardian') });

    test('ve la próxima clase de cada hijo con su profesor', async ({ page }) => {
      await page.goto('/portal');
      await expect(page.getByText('Próxima clase:').first()).toBeVisible();
      await expect(page.getByText(/^Prof\. .+/).first()).toBeVisible();
    });
  });
});
