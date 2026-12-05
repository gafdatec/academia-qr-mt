One summary file per task/module (10–20 lines): endpoints, decisions, gotchas. Agents read only the file of the module they work on.

- `f27-acadexy-site.md` — Acadexy public site (`apps/site`), F27.
- `f28-acadexy-brand.md` — Acadexy logo, colors, demo brand and domain, F28.
- `b26-first-install.md` — first Railway installation runbook, `check-install.mjs`, brand branches, B26.
- `b27-branch-guard.md` — branch guard for `main` and `academia/*` (pre-push hook + CI job), B27.
- `f31-login-panel.md` — brand panel with floating GSAP cards on the account screens, F31.
- `b28-signup-intake.md` — signup from the site: Pages Function `/api/registro`, Turnstile, Resend, `<slug>.json` to Gafda, B28.
- `f32-signup-form.md` — signup form `/registro` + privacy notice `/legal/registro` on the site, F32.
- `b29-trial-power-off.md` — power off an unpaid trial on its suspension day (`trial-power.mjs`), B29.
- `f33-trial-power-off-notice.md` — trial notices with the power-off and deletion dates (Mi plan, banner, suspended screen, site FAQ), F33.
- `b30-plan-catalog.md` — signed plan catalog of the Panel Acadexy in the site (`/api/catalogo`) and the installations (daily download, Mi plan, trial limit), B30.
- `b31-signup-inbox.md` — sealed signup inbox for the Panel Acadexy (KV `acadexy-inbox`, `/api/panel/registros`, `acadexy.inbox/1`), B31.
- `b32-license-delivery.md` — automatic ALQL1 license delivery from the Panel Acadexy (KV `acadexy-licenses`, `/api/licencia`, `acadexy.license-delivery/1`, daily maintenance job), B32.
- `b33-receipt-lookup.md` — buyer's web access to Gafda's electronic invoices for one year (`/comprobantes`, `POST /api/comprobantes`, KV `acadexy-receipts`, `acadexy.receipt/1`), B33.
- `b34-demo-reset.md` — local demo database with a year of fictitious data (`pnpm demo:reset`, `pnpm demo:dev`), B34.
- `b35-dashboard-calendar.md` — dashboard API with periods and new series (`GET /dashboard?period`) and the student monthly calendar (`GET /students/:id/calendar`), B35.
- `f34-admin-panel.md` — admin panel with Recharts on the B35 API (period, 5 KPIs with trend, "Ver tabla", empty states) and the smart search in the top bar (Ctrl+K), F34.
- `f35-student-record.md` — student record: guardians, portal and QR as header mini cards; monthly calendar (B35) in a sticky panel with the month's summary and makeup classes, F35.
- `f36-my-plan.md` — "Mi plan": licenses at the top (last 3 + "Ver todas"), billing data summary, accepted documents grouped by type with the version in force and "Historial (n)".
