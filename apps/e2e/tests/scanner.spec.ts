import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

test.use({ storageState: sessionFile('siteAdmin') });

test('escáner con la cámara del celular: registra la asistencia y avisa la cuota vencida', async ({
  page,
}) => {
  const { scanStudent, scanGroupName } = fixture();
  await page.goto('/admin/escaner');
  // F21: the camera opens with a touch (it also unlocks the sound).
  await page.getByRole('button', { name: 'Empezar a escanear' }).click();

  // The fake camera plays the student's real signed QR (global setup); jsQR reads it.
  // Result card title = status label (`ATTENDANCE_STATUS_LABELS`): "Presente" or "Tardanza".
  const answer = page.getByRole('heading', { level: 2, name: /^(Presente|Tardanza) · / });
  const already = page.getByRole('heading', { level: 2, name: 'Ya estaba registrado' });
  await expect(answer.or(already)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(scanStudent.fullName, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(scanGroupName).first()).toBeVisible();
  // Requirement 4: an overdue fee is an alert on the scanner, never a block. (F21: the flash over
  // the camera also says "Cuota vencida"; this is the result card below it.)
  await expect(
    page.getByRole('status').filter({ hasText: 'La asistencia quedó registrada' }),
  ).toContainText('Cuota vencida');
});

test('la asistencia escaneada aparece en la lista de asistencia del local', async ({ page }) => {
  const { scanStudent, scanGroupName } = fixture();
  await page.goto('/admin/asistencia');
  // The e2e group only exists for this run: its row can only come from the scan above.
  const row = page.getByRole('listitem').filter({ hasText: scanGroupName });
  await expect(row.first()).toContainText(scanStudent.fullName);
});

test('F21 · la respuesta se ve sobre la cámara y una repetición no se envía otra vez', async ({
  page,
}) => {
  const { scanStudent } = fixture();
  let scans = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/attendance/scan')) scans += 1;
  });
  await page.goto('/admin/escaner');
  await page.getByRole('button', { name: 'Empezar a escanear' }).click();

  // Diego was scanned before (overdue fee): recorded with the fee alert, or already recorded.
  const flash = page.getByTestId('scan-flash');
  await expect(flash).toContainText(
    /Asistencia registrada|Tardanza registrada|Ya tenía asistencia/,
    {
      timeout: 25_000,
    },
  );
  await expect(flash).toContainText(scanStudent.fullName);
  await expect(flash).toContainText('Cuota vencida');
  // Pixel 7 (412×915): the answer and the counter are on screen without scrolling.
  await expect(flash).toBeInViewport();
  await expect(page.getByText(/^\d+ registrados?$/)).toBeInViewport();
  const ok = page.getByRole('button', { name: 'Entendido' });
  if (await ok.isVisible()) await ok.click();

  // The camera keeps seeing the same QR: one local notice, no second request.
  await expect(flash).toContainText(/Ya leído hace \d+ s/, { timeout: 15_000 });
  expect(scans).toBe(1);
});
