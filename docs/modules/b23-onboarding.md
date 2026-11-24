# B23 — In-app onboarding: progress per user (`apps/api`, `packages/shared`, `packages/database`)

**Status: implemented, pending verify-b23 + security audit B23-A.** Decision 47 (user, 24-nov-2026). Screens: F25.

**Catalog (`packages/shared/src/onboarding.ts`, single source for api + web)**
- `ONBOARDING_TOURS`: one entry per guide (`admin.overview`, `admin.sites`, …, `portal.home`, `portal.qr`, `portal.profile`) with `version` and `roles`, plus two system flags: `welcome` (welcome dialog answered) and `checklist` (DISMISSED = "Primeros pasos" hidden; COMPLETED = shown again). Raise `version` when a screen changes enough to show its guide again: a row saved for an older version counts as PENDING (same idea as `LEGAL_VERSIONS`).
- `ONBOARDING_CHECKLISTS` per role, in the order the software is set up and used (SYSTEM_ADMIN: overview → sites → users → fee-plans → groups → students → attendance → payments; SITE_ADMIN without sites/users; GENERAL_ADMIN and families: guides only). `data` items are ticked from real records, `tour` items when that guide is COMPLETED.

**Table `user_onboarding`** (migration `20261124000000_b23_onboarding`): PK (`user_id`, `tour_key`), `version`, `status` (`OnboardingStatus` PENDING/COMPLETED/DISMISSED), `step`, timestamps; FK to `users` ON DELETE CASCADE. CHECKs: key format `^[a-z]+(\.[a-z-]+)?$`, version 1–1000, step 0–30. RLS on, no grants to Supabase roles. UI state, no personal data: not audited, nothing to anonymize (B19), never deleted by the app.

**Endpoints (`modules/onboarding`, all `@SelfService()`: own rows only, `ctx.userId`)**
- `GET /onboarding/me` → `OnboardingStateDto` (`welcome`, `tours` of the role, `checklist` {dismissed, items}).
- `PUT /onboarding/tours/:key` `{status: COMPLETED|DISMISSED, step 0–30}` → the saved tour (key validated against the catalog: 400; guide of another role: 403 `FORBIDDEN`).
- `POST /onboarding/reset` (everything back to PENDING) · `POST /onboarding/dismiss-all` (welcome, checklist and every guide not completed → DISMISSED). Writes: `@RateLimit` 120 / 15 min per user.

**Decisions / gotchas**
1. Self-service on purpose: the read-only GENERAL_ADMIN, families and a user who must change the password also save their own progress; the subscription guard does not apply (the web only shows guides inside the plan gate).
2. Data items use `exists` queries in the caller's scope: every site for SYSTEM/GENERAL_ADMIN, the assigned sites for a SITE_ADMIN (never the site selector). The answer is one boolean per item, never counts or names. Families get no data items.
3. "Reiniciar" never deletes rows (rule 5): it sets PENDING. Data items stay done.

**Tests:** shared `onboarding.spec.ts` · api `onboarding.service.spec.ts` (8) and e2e `b23-onboarding.e2e-spec.ts` (roles, validation, own rows, site scope, dismiss/reset) · database `b23-checks.int.spec.ts` (RLS, CHECKs, FK).
