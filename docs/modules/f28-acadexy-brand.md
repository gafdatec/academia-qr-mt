# F28 — Acadexy brand: logo, colors and domain (`apps/site`, `apps/web` demo brand, docs)

**Status: implemented, pending verify-f28 + security audit F28-A.** Decision 51 (user, 25-nov-2026). No API, database or dependency changes.

**Logo:** the user's Acadexy logo (A with a runner + "cadexy", navy `#021648` and blue `#0066fd`), cleaned to a transparent PNG drawn for light backgrounds. Files: `apps/site/public/brand/logo.png` (591×120), `apps/site/src/app/icon.png` + `apple-icon.png` (the A on white), `apps/web/public/brand/logo.png` (887×180).

**Site (`apps/site`):** white top bar with the logo, navy hero (`--ink: #021648`), blue buttons (`.btn-brand`, `--brand: #0066fd`); the yellow stays only for the overdue-fee "yellow card". Footer logo on a white plate. New share image `public/og.png` with the logo. JSON-LD: `Organization.logo` and `SoftwareApplication.image` on the site origin.

**Demo brand (`packages/shared/src/brand.ts`):** the base repo's demo installation is now **Acadexy** (`name`/`shortName` Acadexy, subtitle "Demo", initials AX, `primaryColor #0066fd`, `logo /brand/logo.png`). `globals.css` defaults (scale, light, dark, `theme-light`) regenerated from `brandPalette('#0066fd')` (the palette and contrast specs compare them). A copy for an academy still replaces only `brand.ts` and its logo (docs/BRANDING.md).

**Wordmark (`components/brand/wordmark.tsx`):** a logo drawn for light backgrounds sits on a white plate on brand-colored areas (`inverse`: sidebar, login panel; smaller, `2.2em`) and in the dark theme.

**Domain (`docs/deploy/railway.md` §5, §11):** GafdaTec owns `acadexy.app`: root + `www` = sales site (project `acadexy`, service `site`); `demo.acadexy.app` = demo installation (`INSTANCE_ID=demo`, `SEED_DEMO=true`; then `NEXT_PUBLIC_DEMO_URL` in `site`); each academy = `<INSTANCE_ID>.acadexy.app` (`APP_URL`); mail from `<INSTANCE_ID>@notificaciones.acadexy.app` (B21). Reserved subdomains: www, demo, notificaciones, api, app, admin, mail. An academy with its own web may keep `sistema.<its domain>`.

**Tests:** `seo.spec.ts` (logo and image in the JSON-LD), web `brand-palette.spec.ts` / `contrast.spec.ts` (defaults = Acadexy palette), WhatsApp texts of "Mejorar plan" now say "Acadexy"; api `env.schema.spec.ts` expects `BRAND.name` as the default sender name (`MAIL_FROM_NAME` defaults to the brand), so it no longer breaks when the demo brand changes (fix 1).
