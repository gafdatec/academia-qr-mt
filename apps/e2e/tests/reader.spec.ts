import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

test.use({ storageState: sessionFile('siteAdmin') });

/**
 * F21 · a USB / Bluetooth QR reader in keyboard mode: it types the code very fast and presses
 * Enter. Playwright's keyboard plays the reader (5 ms between keys) on the office computer.
 */
test('lector USB: registra con el QR tecleado por el lector y no repite la lectura', async ({
  page,
}) => {
  const { scanQr, scanStudent } = fixture();
  let scans = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/attendance/scan')) scans += 1;
  });
  await page.goto('/admin/escaner');
  await expect(page.getByText('Lector USB listo')).toBeVisible();

  await page.keyboard.type(scanQr, { delay: 5 });
  await page.keyboard.press('Enter');
  const flash = page.getByTestId('scan-flash');
  await expect(flash).toContainText(
    /Asistencia registrada|Tardanza registrada|Ya tenía asistencia/,
  );
  await expect(flash).toContainText(scanStudent.fullName);
  // Requirement 4: the overdue fee is on the answer itself.
  await expect(flash).toContainText('Cuota vencida');
  const ok = page.getByRole('button', { name: 'Entendido' });
  if (await ok.isVisible()) await ok.click();

  // The same code again (right away it is ignored; a moment later, one local notice).
  await expect(async () => {
    await page.keyboard.type(scanQr, { delay: 5 });
    await page.keyboard.press('Enter');
    await expect(flash).toContainText(/Ya leído hace \d+ s/, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  expect(scans).toBe(1);
});

test('lector USB: lo tecleado despacio por una persona no es una lectura', async ({ page }) => {
  const { scanQr } = fixture();
  let scans = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/attendance/scan')) scans += 1;
  });
  await page.goto('/admin/escaner');
  await expect(page.getByText('Lector USB listo')).toBeVisible();
  await page.keyboard.type(scanQr.slice(0, 30), { delay: 80 });
  await page.keyboard.press('Enter');
  await expect(page.getByText('Apunta la cámara al QR del alumno o usa el lector.')).toBeVisible();
  await expect(page.getByTestId('scan-flash')).toHaveCount(0);
  expect(scans).toBe(0);
});
