import { expect, type Page, test } from '@playwright/test';
import { sessionFile } from '../src/env';

/**
 * F25 · in-app onboarding (B23 + Driver.js + GSAP). The global setup dismissed the guides of
 * every demo user; this file restarts them for the site admin (desktop) and the guardian
 * (phone), and dismisses them again at the end so the next run starts the same way.
 */
const onboarding = (page: Page, action: 'reset' | 'dismiss-all') =>
  page.request.post(`/api/v1/onboarding/${action}`).then((res) => expect(res.ok()).toBe(true));

/** The card of the running guide (Driver.js popover with our class). */
const card = (page: Page) => page.locator('.driver-popover.alq-tour');

/** Goes through the guide with "Siguiente" until "Listo" (the count says how many steps). */
async function finishGuide(page: Page): Promise<void> {
  const count = await card(page).locator('.alq-tour-count').textContent();
  const total = Number(count?.split(' de ')[1] ?? '0');
  expect(total).toBeGreaterThan(0);
  for (let step = 1; step < total; step += 1) {
    await expect(card(page).locator('.alq-tour-count')).toHaveText(`${step} de ${total}`);
    await card(page).getByRole('button', { name: 'Siguiente' }).click();
  }
  await expect(card(page).locator('.alq-tour-count')).toHaveText(`${total} de ${total}`);
  await card(page).getByRole('button', { name: 'Listo' }).click();
  await expect(card(page)).toBeHidden();
}

test.describe('personal del local', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test.beforeEach(async ({ page }) => {
    await page.goto('/admin');
    await onboarding(page, 'reset');
  });
  test.afterEach(async ({ page }) => {
    await onboarding(page, 'dismiss-all');
  });

  test('bienvenida, recorrido general y primeros pasos', async ({ page }) => {
    await page.reload();
    const welcome = page.getByTestId('onboarding-welcome');
    await expect(welcome.getByRole('heading', { name: /Te damos la bienvenida/ })).toBeVisible();
    await welcome.getByRole('button', { name: 'Empezar recorrido' }).click();
    await expect(welcome).toBeHidden();

    await expect(card(page)).toContainText('Guía · Recorrido general');
    await expect(card(page).getByRole('button', { name: 'Anterior' })).toBeHidden();
    await card(page).getByRole('button', { name: 'Siguiente' }).click();
    await expect(card(page)).toContainText('Menú principal');
    await card(page).getByRole('button', { name: 'Anterior' }).click();
    await finishGuide(page);

    // The overview counts as the first step of "Primeros pasos" (the API ticks it).
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/onboarding/me');
        const state = (await res.json()) as {
          checklist: { items: { id: string; done: boolean }[] };
        };
        return state.checklist.items.find((item) => item.id === 'overview')?.done;
      })
      .toBe(true);
    const steps = page.locator('#primeros-pasos');
    await expect(steps).toBeVisible();
    await steps.getByRole('button', { name: 'Ocultar primeros pasos' }).click();
    await expect(steps).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Hola,/ })).toBeVisible();
    await expect(steps).toBeHidden();
  });

  test('sugerencia por pantalla, guía con Esc y menú de ayuda', async ({ page }) => {
    await page.reload();
    await page.getByTestId('onboarding-welcome').getByRole('button', { name: 'Ahora no' }).click();

    await page.goto('/admin/alumnos');
    const hint = page.getByTestId('onboarding-hint');
    await expect(hint).toContainText('¿Primera vez en Alumnos?');
    await hint.getByRole('button', { name: 'Ver guía' }).click();
    await expect(card(page)).toContainText('Guía · Alumnos');
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    // Closed = dismissed: no hint again, the guide stays in the help menu.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Alumnos', level: 1 })).toBeVisible();
    await expect(hint).toBeHidden();

    await page.getByRole('button', { name: 'Ayuda y guías' }).click();
    await page.getByRole('menuitem', { name: 'Guía de esta pantalla' }).click();
    await finishGuide(page);

    await page.getByRole('button', { name: 'Ayuda y guías' }).click();
    await page.getByRole('menuitem', { name: 'Todas las guías' }).click();
    const list = page.getByRole('dialog', { name: 'Guías del sistema' });
    await expect(list.getByRole('button', { name: /Alumnos.*Vista/ })).toBeVisible();
    await list.getByRole('button', { name: /Cuotas y pagos/ }).click();
    await expect(page).toHaveURL(/\/admin\/pagos$/);
    await expect(card(page)).toContainText('Guía · Cuotas y pagos');
    await card(page).getByRole('button', { name: 'Saltar guía' }).click();
    await expect(card(page)).toBeHidden();
  });
});

test.describe('fichas (F26)', () => {
  test.use({ storageState: sessionFile('siteAdmin') });

  test.beforeEach(async ({ page }) => {
    await page.goto('/admin');
    await onboarding(page, 'reset');
    await page.reload();
    await page.getByTestId('onboarding-welcome').getByRole('button', { name: 'Ahora no' }).click();
  });
  test.afterEach(async ({ page }) => {
    await onboarding(page, 'dismiss-all');
  });

  for (const { list, guide } of [
    { list: '/admin/alumnos', guide: 'Ficha del alumno' },
    { list: '/admin/apoderados', guide: 'Ficha del apoderado' },
    { list: '/admin/grupos', guide: 'Ficha del grupo' },
  ]) {
    test(`${guide}: guía en la primera ficha, no en las siguientes`, async ({ page }) => {
      await page.goto(list);
      const records = page.locator('[data-tour="page-list"] a[href*="/ficha"]');
      await expect(records.nth(1)).toBeVisible();
      const second = await records.nth(1).getAttribute('href');
      await records.first().click();
      await expect(page).toHaveURL(/\/ficha\?/);

      const hint = page.getByTestId('onboarding-hint');
      await expect(hint).toContainText(`¿Primera vez en ${guide}?`);
      await hint.getByRole('button', { name: 'Ver guía' }).click();
      await expect(card(page)).toContainText(`Guía · ${guide}`);
      await finishGuide(page);

      // Another record of the same kind: the guide was seen, no hint (still in the "?" menu).
      await page.goto(second ?? list);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForTimeout(2_000);
      await expect(hint).toBeHidden();
      await page.getByRole('button', { name: 'Ayuda y guías' }).click();
      await expect(page.getByRole('menuitem', { name: 'Guía de esta pantalla' })).toBeVisible();
    });
  }
});

test.describe('portal de la familia', () => {
  test.use({ storageState: sessionFile('guardian') });

  test.afterEach(async ({ page }) => {
    await onboarding(page, 'dismiss-all');
  });

  test('el apoderado recorre su portal y la guía del código QR', async ({ page }) => {
    await page.goto('/portal');
    await onboarding(page, 'reset');
    await page.reload();
    const welcome = page.getByTestId('onboarding-welcome');
    await welcome.getByRole('button', { name: 'Empezar recorrido' }).click();
    await expect(card(page)).toContainText('Guía · Tu portal');
    await finishGuide(page);

    await page.goto('/portal/qr');
    const hint = page.getByTestId('onboarding-hint');
    await hint.getByRole('button', { name: 'Ver guía' }).click();
    await expect(card(page)).toContainText('Guía · Código QR');
    await finishGuide(page);
    await expect(hint).toBeHidden();
  });
});
