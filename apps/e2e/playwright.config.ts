import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, QR_VIDEO } from './src/env';

const CI = !!process.env.CI;
/** Optional local browser (e.g. a Chrome already installed); CI uses Playwright's Chromium. */
const executablePath = process.env.E2E_CHROME_PATH || undefined;

/**
 * F13 · end-to-end tests of the real system: production build of the web (`next start`) in front
 * of the real API, PostgreSQL and Redis with the demo seed. Chromium only (decision 21):
 * desktop for the office screens, an emulated phone for the scanner, the family portal and the
 * installed app. One worker: the tests share one database and the login rate limit.
 */
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  globalSetup: './src/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  reporter: CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : [['list']],
  use: {
    baseURL: BASE_URL,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    // The service worker is tested on its own (pwa.spec.ts); elsewhere it would only cache.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  projects: [
    {
      name: 'desktop',
      testMatch:
        /(auth|billing|f15|f16|f34|f35|f39|imports|reports|layout|wide|dialogs|reader|my-plan|legal|retention|onboarding)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'phone',
      testMatch: /(scanner|portal|pwa)\.spec\.ts$/,
      use: {
        ...devices['Pixel 7'],
        permissions: ['camera'],
        launchOptions: {
          executablePath,
          // The scanner's camera plays the QR video written by the global setup.
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${QR_VIDEO}`,
          ],
        },
      },
    },
  ],
});
