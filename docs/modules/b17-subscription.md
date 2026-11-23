# B17 — Plans and subscription (`apps/api`, `packages/shared`, `packages/database`, `scripts/license`)

**Status: CLOSED (2026-11-22).** Versions of the legal documents, public version routes, the 14-day rule from the first day served and the privacy notice to families: B18 (`docs/modules/b18-legal-versions.md`). Decisions 33–38 in `docs/ARQUITECTURA.md`. Web = F22. Multi-academy stays out of scope (one installation per academy). Screens: F22 (`docs/modules/f22-subscription-screens.md`).

## Implementation summary (B17)
- Code: `apps/api/src/modules/subscription/` — `SubscriptionCoreModule` (global: `SubscriptionService` state + Redis `sub:state` 60 s with Postgres fallback, `PlanLimitService`, `LegalDocumentsService`, `SubscriptionNotices`) and `SubscriptionModule` (controllers, `LicenseActivationService` incl. `LICENSE_TOKEN` at boot, `AcademyProfileService`, `LegalService`, `LegalAcceptancesWriter`). `SubscriptionGuard` is registered in `AuthCoreModule` right after `AuthGuard`; open routes declare `@AllowWhenSuspended()` (plus `@Public` / `@SelfService`).
- Shared: `license.ts` (ALQL1 format, WebCrypto verify), `subscription.ts` (catalog, `computeSubscriptionState`, DTOs, schemas), `academy-profile.ts` (RUC módulo 11, DNI check character — digit or letter —, CE), `legal/` (templates `terms` / `dpa` / `privacy` v1.0 from the "Documentos legales" draft, `renderLegal`, `legalMarkdownToHtml`, `LEGAL_PARAMS`). New resources `subscription`, `academy`, `legal`; 11 new error codes; email template `LEGAL_ACCEPTANCE` (on by default).
- Migration `20261122000000_b17_subscription`: 4 tables with RLS, CHECKs per customer type, singletons, `legal_acceptances` append-only trigger, trial row = deploy time.
- Extra endpoints (not in the plan): `GET /legal/preview` (the three filled documents + SHA-256 + `accepted`, for the activation screen) and `POST /legal/acceptances` (accept a new version / new profile data without a new license). `GET /academy-profile` answers `{ profile: … | null }`.
- **DPA is not public** (`GET /legal/dpa` → 404): it carries the owner's DNI/CE and address for person customers. Public: `/legal/terms`, `/legal/privacy` (404 until the profile exists).
- Legal pending: required docs (terms, DPA) whose current rendered text was never accepted (profile changes in their data count, e.g. address; phone/email only appear in the privacy policy). Deadline = newest of (effectiveFrom, first license activation, profile update) + 14 days, then SUSPENDED with `reason: LEGAL_ACCEPTANCE`. If a Gafda value in `LEGAL_PARAMS` were ever null, nothing could be pending (nobody could accept).
- `LICENSE_TOKEN` at boot: verified, instance, anti-rollback, customer document checked only if the profile exists; never stops the boot; acceptance stays pending for the SYSTEM_ADMIN.
- Accepted copies keep IP as SHA-256(`INSTANCE_ID|ip`) and user agent as SHA-256; profile snapshot in JSON. Proof email: one outbox row to the academy contact and one to `SALES_CONTACT_EMAIL`.
- Notices use type `SYSTEM` (no enum change); dedupe keys `sub-expiring:<licenseId>:<5|1>`, `sub-grace:<licenseId>:<date>`, `sub-limit-90|100:<licenseId>` + `:<userId>`.
- Gotcha (e2e): `createTestApp` replaces `SubscriptionService.stateNow` with an always-ACTIVE stub (`AlwaysActiveSubscription`) because many suites move their clock weeks or months ahead; only `{ realSubscription: true }` (the two B17 files) uses the real state and resets the trial start. The database is shared, so the B17 e2e only activate licenses without limit and far in the future; limit and suspension tests spy on their own app (`currentLimit`, `Clock` → 2100).

## Datos legales de Gafda (22-nov-2026)
`LEGAL_PARAMS` (`packages/shared/src/legal/params.ts`) is complete: domicilio fiscal Calle Santo Toribio N.º 175, Huancayo, Junín; support Monday to Saturday 9:00–18:00; courts of Huancayo; **prices do not include IGV** (18 % added on the receipt; `PRICES_INCLUDE_IGV = false`, `GET /subscription` → `pricesIncludeIgv`); Railway US East (Virginia); Mailtrap = Railsware Products Studio LLC (United States); privacy retention after leaving = 2 years, payment records for the period the tax rules require. The 7 / 60 days of the draft are kept as proposed. Changing any value changes the documents: every academy has 14 days to accept them again. Still for the lawyer: the whole text (the draft is not reviewed), the electronic acceptance replacing the DPA signature table, and the retention period. The system does not purge withdrawn students automatically: the "2 years" is the academy's duty (deletion by hand) until a purge exists.
## Goal
Each installation knows which plan the academy pays for, until when, and how many students it may have. Late payment suspends the staff (not the families); the student limit blocks new students.

## License (signed by GafdaTec)
- Format `ALQL1.<payloadB64url>.<ed25519SigB64url>` (same helpers style as `packages/shared/qr`). Payload (Zod, `@alq/shared/license`):
  `{ v: 1, licenseId: uuid, instanceId: string, academyName, plan: 'BASIC'|'STANDARD'|'MULTISITE', studentLimit: int|null, period: 'MONTHLY'|'ANNUAL', startsAt: date, paidUntil: date, graceDays: int (7), issuedAt: datetime }`.
- Private key: only on GafdaTec's PC (file outside the repo). `scripts/license/issue-license.mjs --instance <id> --plan … --paid-until … --key <path>` prints the token. `scripts/license/keygen.mjs` creates the key pair once.
- Env (API): `INSTANCE_ID` (required in production), `LICENSE_PUBLIC_KEY` (base64url, required in production), `LICENSE_TOKEN` (optional: activated at boot if newer), `SALES_CONTACT_WHATSAPP` / `SALES_CONTACT_EMAIL` (for "Mejorar plan": opens `https://wa.me/<number>` with a prefilled text or a `mailto:`; production values `51916501927` and `gafdatec@gmail.com`, user 22-nov-2026). Legal entity shown in "Mi plan" and the legal pages (B18): **Gafda E.I.R.L., RUC 20612538086**.
- Activation rules: signature valid, `instanceId === INSTANCE_ID` (else `LICENSE_INSTANCE_MISMATCH`), `issuedAt` not older than the current license (`LICENSE_OUTDATED`, anti-rollback), same `licenseId` twice = idempotent. A lower limit than current usage is accepted (no new students until below).
- Catalog in `@alq/shared` `PLAN_CATALOG` (name, default limit, monthly price PEN, annual = 10 months) — display only; the license is the source of truth.

## States (computed, business date in America/Lima)
| State | Condition |
|---|---|
| `TRIAL` | no license and today ≤ `trial_started_at` + 7 days |
| `ACTIVE` | today ≤ `paidUntil` |
| `GRACE` | `paidUntil` < today ≤ `paidUntil` + `graceDays` |
| `SUSPENDED` | after grace, or trial over without license |

## Enforcement
- `SubscriptionGuard` (global, after `AuthGuard`, before `PermissionGuard`): SUSPENDED + staff role → 402 `SUBSCRIPTION_SUSPENDED` except auth (`/auth/*`, own profile), `GET /subscription*`, `POST /subscription/license`, health, legal (B18). Families (GUARDIAN/STUDENT) are never blocked. `@Public()` and cron routes are not affected (billing emission keeps running so data is consistent on reactivation).
- State cached in Redis 60 s (`sub:state`) with Postgres fallback; activating a license clears it.
- Offline: `/offline/sync` is staff → blocked while suspended; the device keeps its queue (decision 13) and syncs after reactivation. No special case.
- Student limit: count = `students` with `deleted_at IS NULL AND status IN ('ACTIVE','SUSPENDED')`. At ≥ limit → 409 `PLAN_STUDENT_LIMIT` (with `limit`, `used`) on create student, restore, status change WITHDRAWN→ACTIVE/SUSPENDED, and import confirm when `used + new > limit` (whole confirm rejected, preview shows free slots). Checked inside the write transaction with an advisory lock (`pg_advisory_xact_lock(hashtext('plan-limit'))`) so two parallel creates cannot both pass.
- ≥ 90 % of the limit: `nearLimit: true` in the status endpoint (F22 shows the upgrade option; creation still allowed until 100 % — confirmed by the user 22-nov-2026).

## Academy legal profile and automatic legal documents (decision 37)
- Goal: no legal document is written by hand per academy. The lawyer reviews **one template per document**; each academy's copy is filled with its own data at activation.
- Templates: `packages/shared/src/legal/` — `terms`, `dpa` (encargo de tratamiento), `privacy` (families), each `{ id, version: '1.0', effectiveFrom, body }` in Markdown with variables `{{academy.legalName}}`, `{{academy.documentType}}`, `{{academy.documentNumber}}`, `{{academy.address}}`, `{{academy.representativeName}}`, `{{academy.representativeDocument}}`, `{{academy.email}}`, `{{academy.phone}}`, `{{academy.brandName}}`, `{{provider.*}}` (Gafda E.I.R.L., RUC 20612538086, address, contacts), `{{plan.*}}` (catalog). Party clause by type: company = "{{legalName}}, con RUC …, representada por {{representativeName}}, identificado con {{representativeDocument}}"; person = "{{legalName}}, identificado con DNI/CE …" (`{{#if company}}` blocks, the only logic allowed in templates). `renderLegal(doc, data)` fails on any unfilled variable (no "[ ]" ever reaches a customer).
- Profile `academy_profile` (singleton, RLS): `customerType`, legal name, document type + number, fiscal address, legal representative (companies only), contact email and phone, `updated_at/by`. Edited by SYSTEM_ADMIN in "Mi plan" → "Datos de facturación y contrato"; audited. Three customer types (decision 38):
  | `customerType` | Document | Representative | Receipt Gafda issues |
  |---|---|---|---|
  | `PERSON` (dueño sin RUC) | DNI (8 digits) or CE (9–12 alphanumeric) | the same person | boleta |
  | `PERSON_WITH_RUC` | RUC starting with 10 | the same person | factura or boleta |
  | `COMPANY` | RUC starting with 20 | name + DNI/CE required | factura |
  Zod: RUC 11 digits with SUNAT check digit (módulo 11); DNI 8 digits plus the **check digit printed on the card** (1 char, compared with the computed one) to catch typos; CE format only. This validates the format, not the identity: identity is checked by Gafda against the payment (same name/document on the transfer or receipt). RENIEC/SUNAT lookups need a paid third-party API (later).
- The license payload gains `customerDocument: { type: 'DNI'|'CE'|'RUC', number }` (who pays). Activation requires it to equal the profile document (`LICENSE_CUSTOMER_MISMATCH`), so the contract is always accepted by whoever pays. A customer who later gets a RUC: Gafda issues a new license with the RUC, the admin updates the profile and accepts the documents again (new acceptance rows; old ones stay).
- Activation flow (first license, and every new version of a document): profile complete → the three documents shown already filled → checkbox "He leído y acepto…" per document (terms + DPA required; privacy policy is published as the academy's) → `POST /subscription/license` `{ token, acceptances: [{ documentId, version, contentHash }] }`. The server re-renders, compares SHA-256 (`LEGAL_DOCUMENT_CHANGED` if the screen was stale) and stores everything in one transaction.
- `legal_acceptances` (append-only by trigger, like `audit_logs`): document id, version, content SHA-256, **rendered text snapshot**, profile snapshot (JSON), user id, accepted_at, IP and user agent hashed. Reproducible exactly years later.
- Proof: after commit an email (outbox template `LEGAL_ACCEPTANCE`) to the academy contact email with a copy to `SALES_CONTACT_EMAIL`, listing documents, versions, hashes and a link to download each accepted copy (`GET /legal/acceptances/:id/document`, SYSTEM_ADMIN, printable HTML → PDF from the browser).
- New document version: the staff keep working; SYSTEM_ADMIN sees a blocking dialog to accept the new version on next login (14 days, then the same as SUSPENDED for staff until accepted).
- Families: the portal and the login link to `/legal/privacidad` rendered with the academy profile (public, no auth); no per-family acceptance in B17 (consent of guardians is already recorded per guardian, B6/B15).
- Out of scope: automatic RUC lookup at SUNAT (needs a paid third-party API; possible later), digital signature (Ley 27269) — the lawyer decides if click acceptance + email proof is enough.

## Endpoints
- `GET /subscription/status` — any staff: `{ state, plan, paidUntil, daysLeft, studentLimit, studentsUsed, nearLimit, atLimit }`.
- `GET /subscription` — SYSTEM_ADMIN (GENERAL_ADMIN read): status + license history (no token), catalog, sales contact.
- `GET /academy-profile`, `PUT /academy-profile` — SYSTEM_ADMIN (GENERAL_ADMIN read, document numbers masked since audit F22-A). `GET /legal/preview` — SYSTEM_ADMIN only (`legal.read`, since audit F22-A). `GET /legal/:doc` (public, rendered, current version). `GET /legal/acceptances` and `/:id/document` — SYSTEM_ADMIN.
- `POST /subscription/license` `{ token, acceptances }` — SYSTEM_ADMIN, rate limit `rl:license` 10/15 min, audited (CREATE `subscription_license`, token never stored in the audit).

## Notices (in-app, `notifications.dedupe_key`)
- SYSTEM_ADMIN: "Tu suscripción vence en N días" at 5 and 1 days before `paidUntil`; daily during GRACE ("se suspenderá el …"); once at 90 % and once at 100 % of the limit. Run from `/cron/reminders`.

## Schema (migration `b17_subscription`, RLS on all; `legal_acceptances` append-only trigger)
- `subscription_licenses` (id uuid7, license_id unique, instance_id, plan, student_limit int null, period, starts_at date, paid_until date, grace_days smallint, issued_at timestamptz, token text, activated_by uuid null, activated_at timestamptz). CHECKs: grace 0–30, limit > 0 or null.
- `academy_profile` (singleton `id = 1`) and `legal_acceptances` — see decision 37 section.
- `subscription_state` (singleton `id = 1` CHECK, `trial_started_at timestamptz`), created by the migration with `now()`.

## Tests / verify
Unit: license encode/verify (bad sig, wrong instance, rollback), state machine by dates, limit counting. e2e: suspended staff → 402 on `/students`, allowed on `/subscription*`; guardian portal still 200; limit 409 on create/restore/import; license activation audited. `scripts/verify-b17.sh`.
