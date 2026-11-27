# B26 — First installation on Railway (runbook + checks)

**Status: implemented, pending verify-b26 + security audit B26-A.** Decision 57 (user, 26-nov-2026). No API, database, dependency or legal-text changes.

**Runbook:** `docs/deploy/primera-instalacion.md` (Spanish): one-time setup (Railway workspace **Acadexy** on Pro from the first sale, one Resend key with *Sending access* limited to `notificaciones.acadexy.app`, GafdaTec license key, Railway CLI) → academy data → `INSTANCE_ID` → brand branch `academia/<INSTANCE_ID>` → project `acq-<INSTANCE_ID>` (services, copy-paste variables, sealed secrets) → first deploy (starts the 7-day trial) → subdomain (CNAME "DNS only") → mail → first login → license or trial → crons → troubleshooting, updating a branch, deleting an unpaid trial on day 22.

**`scripts/deploy/check-install.mjs`** (Node 24, no dependencies, read-only, never prints a value; exit 0 = no FAIL):
- `preflight <id> [--license-key]`: id rule and reserved names, subdomain free, Resend DKIM/MX/SPF + DMARC, site up, Node/Railway CLI, key file outside any git repo, branch on origin. A DNS canary (`one.one.one.one`) turns "no record" into a single WARN when there is no DNS.
- `vars <id> [--after-login] [--from-dir]`: reads each service with `railway variable list --json` (fallback `railway variables`); checks keys and non-secret shapes (APP_URL, INSTANCE_ID, MAIL_FROM local part = id, `alq_app` in DATABASE_URL, private Redis, secret lengths, cron secrets equal to api's by SHA-256), forbidden leftovers (SEED_DEMO, SWAGGER_ENABLED, MAILTRAP_*, CRON_SECRET_PREVIOUS). Sealed variables are not returned by the CLI → WARN, never FAIL.
- `verify <id> [--url]`: CNAME → `*.railway.app`, TLS certificate (days left), `/healthz`, `/ingresar`, security headers (CSP, XFO, nosniff, Permissions-Policy camera, X-Robots-Tag), `cf-ray` = FAIL (orange cloud), CSP `img-src` with the bucket origin, robots, `/api/v1/health` + `/ready` (degraded = WARN), `/api/v1/legal`, `POST /cron/maintenance` without auth = 401 (503 = CRON_SECRET missing), `/qr/public-key` = 401, `/api/docs` = 404. `--url http://localhost:3000` skips DNS/TLS/edge (rehearsal).
- `mail <id> [--to]`: key read hidden from the TTY or stdin (never argv/env); `GET /domains` must answer 401 `restricted_api_key` (Full access = FAIL); one test email from `<id>@notificaciones.<domain>` (default `delivered@resend.dev`).
- Files: `check-lib.mjs` (pure rules), `check-net.mjs` (fetch, public resolvers, TLS, hidden input), `check-vars.mjs`, `check-preflight.mjs`, `check-verify.mjs`.

**Brand branches:** `scripts/brand/sync-brand-css.mjs [--check]` rewrites the default brand tokens of `apps/web/src/app/globals.css` (`@theme`, dark block, `@utility theme-light`) from `brandPalette(BRAND.primaryColor)` (needs `@alq/shared` built). CI now runs on `push` to `academia/**` (Railway *Wait for CI* needs a workflow run on the deployed branch). `subscription.spec.ts` and `my-plan-screen.spec.tsx` build the WhatsApp text with `BRAND.name` (they hard-coded "Acadexy"): with another brand + sync, web 818/818 pass.

**Drift guard:** `apps/api/src/infra/config/install-check.spec.ts` (4): same INSTANCE_ID regex as `@alq/shared`, reserved ids present in `railway.md`, every required key exists in `envSchema.in.shape`, and a production env built only from `API_REQUIRED_KEYS` passes `loadConfig` (a new production-required key fails this test until the script lists it).

**Docs:** `railway.md` (workspace/project per academy, branch, no `landing` service, Resend in São Paulo, costs on Pro), `BRANDING.md` (branch + sync script; the QR public key is fetched by the scanner, not configured), ARQUITECTURA v2.48 (§12, roadmap, decisions 56–57).

**Gotchas:** the first `api` deploy starts the trial; never *Run now* `cron-purge`; `web` variables are build args (rebuild after a change); never merge an academy branch into `main`.
