import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { credentials, type E2eFixture, FIXTURE_FILE, type UserKey } from './env';

/** Ids written by the global setup (read lazily: the file exists once the setup ran). */
export function fixture(): E2eFixture {
  return JSON.parse(readFileSync(FIXTURE_FILE, 'utf8')) as E2eFixture;
}

/** Signs in through the real login form (Spanish labels of the web). */
export async function loginWithForm(page: Page, user: UserKey, password?: string): Promise<void> {
  const login = credentials(user);
  await page.goto('/ingresar');
  await page.getByLabel('Usuario').fill(login.username);
  await page.getByLabel('Contraseña', { exact: true }).fill(password ?? login.password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

/** The app shell is on screen (skip link of both shells, F2/F9). */
export async function expectShell(page: Page): Promise<void> {
  await expect(page.getByRole('main')).toBeVisible();
}
