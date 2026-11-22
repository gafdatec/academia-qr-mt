import type { Browser, Page } from '@playwright/test';
import { ApiClient } from './api';
import { credentials, sessionFile } from './env';

/**
 * Session of the system admin. `auth.spec.ts` (runs first) replaces the seed's temporary
 * password with `<password>-e2e-Nueva`; if this file runs alone, the change is made here.
 */
export async function systemAdminPage(browser: Browser): Promise<Page> {
  const { username, password } = credentials('systemAdmin');
  const changed = `${password}-e2e-Nueva`;
  let api = await ApiClient.signIn({ username, password: changed }).catch(() => null);
  if (!api) {
    const first = await ApiClient.signIn({ username, password });
    await first.post('/auth/password/change', { currentPassword: password, newPassword: changed });
    await first.dispose();
    api = await ApiClient.signIn({ username, password: changed });
  }
  const file = sessionFile('systemAdmin');
  await api.saveSession(file);
  await api.dispose();
  const context = await browser.newContext({ storageState: file });
  return context.newPage();
}
