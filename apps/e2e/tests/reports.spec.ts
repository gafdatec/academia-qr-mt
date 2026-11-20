import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { sessionFile } from '../src/env';

test.use({ storageState: sessionFile('siteAdmin') });

test('reportes: el padrón de alumnos se descarga en Excel y en CSV', async ({ page }) => {
  await page.goto('/admin/reportes');
  const card = page.getByRole('region', { name: 'Padrón de alumnos' });
  await expect(card).toBeVisible();

  const [excel] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: /Descargar Excel/ }).click(),
  ]);
  expect(excel.suggestedFilename()).toMatch(/\.xlsx$/);
  const xlsx = await readFile(await excel.path());
  expect(xlsx.subarray(0, 2).toString('latin1')).toBe('PK'); // a real .xlsx is a zip

  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: /CSV/ }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const text = (await readFile(await csv.path())).toString('utf8');
  // Demo students of the site (San Borja) and never the other site's.
  expect(text).toContain('Ramos Paredes');
  expect(text).not.toContain('Ñahui Córdova');
});
