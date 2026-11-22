import { expect, type Page, test } from '@playwright/test';
import { sessionFile } from '../src/env';
import { fixture } from '../src/fixtures';

test.use({ storageState: sessionFile('siteAdmin') });

/**
 * The reader is a burst of keys at most 50 ms apart. While the screen is still saving the offline
 * copy of the students (device + roster requests, IndexedDB), the page can stall longer than that
 * and the burst arrives cut (verify-f22, 22-nov-2026: "No es un QR de la academia"). A real reader
 * on a loaded screen does not have that race, so the test waits for the copy first.
 */
async function rosterReady(page: Page): Promise<void> {
  await expect(page.getByText(/^Copia para usar sin conexión: \d+ alumnos?/)).toBeVisible();
}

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
  await rosterReady(page);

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
  await rosterReady(page);
  await page.keyboard.type(scanQr.slice(0, 30), { delay: 80 });
  await page.keyboard.press('Enter');
  await expect(page.getByText('Apunta la cámara al QR del alumno o usa el lector.')).toBeVisible();
  await expect(page.getByTestId('scan-flash')).toHaveCount(0);
  expect(scans).toBe(0);
});
