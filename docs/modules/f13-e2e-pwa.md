# F13 — e2e with Playwright + PWA polish (`apps/e2e`, `apps/web`)

**Status: CLOSED (2026-11-12).** verify-f13 RESULT: PASS (61/61, 18/18 e2e on a fresh database). Audit F13-B: RESULT: PASS (0 findings).

**Scope (ARQUITECTURA §15, decisions 21–22):** end-to-end tests of the real system on every push (own CI job, in parallel with `ci`) and the installed app (PNG icons, iPhone launch images, start by role, new-version notice, precache review). No API, database or env change.

**Layout:** `apps/e2e` (`@alq/e2e`: `playwright.config.ts`, `src/global-setup.ts`, `src/api.ts`, `src/env.ts`, `src/fixtures.ts`, `src/lima.ts`, `src/qr-video.ts`, `tests/*.spec.ts`) · web: `lib/pwa/{brand-art.tsx,assets.ts,start.ts}`, `app/pwa/[asset]/route.tsx`, `app/apple-icon.tsx`, `app/inicio/page.tsx`, `components/pwa/update-notice.tsx`, `app/manifest.ts`, `app/layout.tsx` (iPhone metadata), `app/serwist/[path]/route.ts` (+ `/inicio`).

**e2e rules**
1. The system under test is a production build: `pnpm build`, API `node apps/api/dist/main.js` (`NODE_ENV=test`, `MAIL_PROVIDER=log`, `STORAGE_DRIVER=local`, random `JWT_ACCESS_SECRET` / `QR_SIGNING_PRIVATE_KEY`), web `next start` on :3000, a **fresh** database migrated and seeded with the demo data (`SEED_ADMIN_*`, `SEED_DEMO_PASSWORD` must be set for the tests too).
2. Global setup: waits for `/api/v1/health/ready`, signs in once per role through the API and saves the cookies (`.e2e/session-*.json`, gitignored), creates a group `E2E <date> <random>` with a slot open now (Lima) and enrolls Diego (overdue in the seed), writes his real signed QR as a fake camera video (`.e2e/qr.y4m`).
3. Projects: `desktop` (auth, billing, reports) and `phone` (Pixel 7: scanner, portal, pwa; camera permission + `--use-file-for-fake-video-capture`). One worker, retries 1 in CI. Service workers blocked except in `pwa.spec.ts`.
4. Locators use roles and the Spanish UI text; no fixed waits. The system-admin password-change test runs once (no retries: it changes the seed password).
5. Logins: 4 in the setup + 3 through the form + 1 password change per run (login rate limit 20 / 15 min per IP).

**PWA rules**
1. Every PNG is generated at build time by `next/og` from `brand-art.tsx` (same 32-unit striped mark as `icon.svg`); `assets.ts` is the only list of file names (manifest, iPhone `<link>`s and tests read it). `/pwa/<unknown>` is 404 (`dynamicParams = false`).
2. Manifest: `id: "/"` (installed apps survive a later `start_url` change), `start_url: /inicio`, navy background/theme, icons 192/512 (`any`), 512 `maskable` (mark at 70 %), shortcuts Escáner / Mi QR.
3. `/inicio` routes with `appStartPath`: SYSTEM_ADMIN and SITE_ADMIN (take attendance) → `/admin/escaner`; GENERAL_ADMIN → `/admin`; GUARDIAN/STUDENT → `/portal/qr`; no session → `/ingresar`; network error without a session copy → `/~offline`. Precached, so it works offline with the F7/F9 session copy. `/` is unchanged.
4. New version: the worker still never skips waiting by itself. `UpdateNotice` shows "Hay una versión nueva del sistema" on `waiting`; "Actualizar" posts SKIP_WAITING and reloads on `controlling`; "Más tarde" hides it. Checks `serwist.update()` every hour and when the app becomes visible (online only).
5. iPhone: `appleWebApp` (capable, title "Asistencia AL", launch images with exact device media queries, portrait), `apple-mobile-web-app-capable` for older iOS, `format-detection: telephone=no` (DNIs are not phone links).
6. Precache review: 69 entries, ~2.2 MB uncompressed (all of `/_next/static` + `/inicio`, scanner, sync tray, portal, portal QR, offline page). Kept as is: the scanner must open offline right after install.

**Gotchas**
1. A second run on the same database can answer "Ya estaba registrado" for an older e2e group (earliest open slot wins): always run on a fresh database (CI and `verify-f13.sh` do).
2. `next/og` route handlers must stay static (no `request` data); `Cache-Control` is set by Next for static routes.
3. Locally, `pnpm --filter @alq/e2e e2e:install` downloads Chromium; on Ubuntu versions Playwright does not list, `--with-deps` may fail: set `E2E_CHROME_PATH` to an installed Chrome instead.
