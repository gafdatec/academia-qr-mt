# B24 — Student limit of the free trial

**Status: implemented, pending verify-b24 + security audit B24-A.** Decision 52 (user, 25-nov-2026). Backend only; the screens come in F29. No schema, dependency or legal-text changes.

**Rule**
- Without a license the installation is in its 7-day trial, and the trial now has the student limit of the **Básico** plan: `TRIAL_STUDENT_LIMIT` = 80, derived from `PLAN_CATALOG` (`TRIAL_PLAN = 'BASIC'`), whatever plan the academy means to hire. Before B24 the trial had no limit (`currentLimit()` returned `null`).
- With a license nothing changes: the license is the only source of the limit (`null` = Ilimitado), even when it is smaller than the trial's.
- `studentLimitOf(license, trialLimit)` in `@alq/shared` is the single rule; the API calls it through `SubscriptionService.limitFor()`.

**What changes**
- `packages/shared/src/subscription.ts`: `TRIAL_PLAN`, `TRIAL_STUDENT_LIMIT`, `studentLimitOf()`; doc of `SubscriptionStatusDto.studentLimit`.
- `apps/api/src/modules/subscription/subscription.service.ts`: `trialStudentLimit()`, `limitFor()`, `licenseIn(db)`; `currentLimit(db)` = license limit or trial limit (still read inside the caller's transaction); `status()` reports `studentLimit: 80` with `plan: null` during the trial, so `nearLimit` / `atLimit` work in the trial too.
- `plan-limit.service.ts`: same advisory lock and count, so create, restore, `WITHDRAWN → ACTIVE/SUSPENDED` and the bulk load (preview slots and apply) all respect the trial limit. The 409 `PLAN_STUDENT_LIMIT` carries `trial: true|false` (read only when rejecting) and the detail says "free trial" in the trial.
- `subscription-notices.ts` (`/cron/reminders`): without a license, the 90 % and 100 % notices use the trial limit, keys `sub-limit-90:trial` / `sub-limit-100:trial` (once per trial), only while the trial lasts (a suspended trial gets nothing: "Mi plan" already says what to do). They suggest Estándar or Ilimitado, because Básico has the same 80. License notices are unchanged.

**Tests**
- Unit: `packages/shared/src/subscription.spec.ts` (2 new), `apps/api/src/modules/subscription/trial-limit.spec.ts` (new, 11: limit, status, `assertRoom`, slots, notices).
- e2e: `apps/api/test/b24-trial-limit.e2e-spec.ts` (new, 4). The e2e database is shared by every suite, so the test doubles turn the trial limit off (`NoTrialLimitSubscription`, also the base of `AlwaysActiveSubscription`; `createTestApp({ realSubscription: true })` uses it). The B24 suite spies `licenseIn` / `trialStudentLimit` / `snapshot`; the real 80 is covered by the unit tests.

**Effects to know**
- An installation in trial with more than 80 counted students keeps them all (nothing is deleted or blocked), but no student can be added, restored, reactivated or imported until a license is activated; the staff see the 100 % notice.
- The demo seed (`SEED_DEMO=true`) and the Playwright database have far fewer than 80 students.
- The web already shows `studentLimit` (usage bar and banners); its trial texts are adjusted in F29.

**Pending (outside B24)**
- F29: "Mi plan" shows "Prueba gratis: hasta 80 alumnos", the site says "7 días gratis con hasta 80 alumnos" and the plan buttons become "Elegir el plan X"; then `NEXT_PUBLIC_SITE_INDEXING=on`.
- Terms: add the trial limit and the deletion of unpaid trials after 30 days in the next legal version (B18), reviewed by the lawyer.
