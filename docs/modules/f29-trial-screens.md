# F29 — Free-trial screens (limit and deletion of unpaid trials)

**Status: implemented, pending verify-f29 + security audit F29-A.** Builds on B24 (trial limit = Básico, decision 52). Decision 53 (user, 25-nov-2026): unpaid trials are deleted 15 days after the staff are suspended. Web, site and one shared constant; no API, schema or dependency changes.

**Shared (`packages/shared/src/subscription.ts`)**
- `UNPAID_TRIAL_DELETE_DAYS = 15` and `unpaidTrialDeletionDate(accessUntil)` = last day of the trial + 1 + 15 (day 22 of a 7-day trial). Display only: GafdaTec deletes the Railway project by hand for now; the Panel GafdaTec will automate it. A paid plan that expires is never deleted (decision 35).

**Web ("Mi plan" and banners)**
- `labels.ts`: `trialLimit()`, `trialLimitText()` ("Prueba gratis: hasta 80 alumnos", from `status.studentLimit` when `plan` is null), `trialDeletionText()` (only `SUSPENDED` + `TRIAL_ENDED`), `TRIAL_END_TEXT`; `expiryText()` adds the deletion date to a suspended trial.
- `subscriptionNotice()`: a full trial says "de la prueba gratis" (action "Ver planes" for the owner); the trial notice adds "Usas N de 80 alumnos de la prueba." near the limit.
- `plan-status-card.tsx`: trial limit line, what happens when the trial ends, meter "Alumnos usados de la prueba", 90 % / 100 % texts pointing to Estándar or Ilimitado.
- `subscription-gate.tsx` (`SuspendedNotice`): the deletion date in red for an ended trial.
- `errors.ts`: `PLAN_STUDENT_LIMIT` with `trial: true` (B24) → "La prueba gratis permite 80 alumnos…, elige el plan Estándar o Ilimitado…".

**Site (`apps/site`)**
- `PRICING.trialStudents`, `PRICING.trialText` ("7 días gratis con hasta 80 alumnos"), `PRICING.trialDeleteDays`; `choosePlanMessage(plan)`.
- Pricing lead and hero note say the trial limit; plan buttons "Probar el plan X" → **"Elegir el plan X"** (WhatsApp: the chosen plan + the 80-student trial); step "Úsalo gratis" says "Carga hasta 80 alumnos"; FAQ: new "¿Cuántos alumnos puedo cargar en la prueba?", and "¿Qué pasa cuando termina la prueba?" now says the data are kept 15 more days and then deleted (it used to say they were never deleted). The FAQ JSON-LD follows `FAQS`.

**Tests**
- shared +1 (`subscription.spec.ts`), web +7 (`subscription.spec.ts` 5, `my-plan-screen.spec.tsx` 2), site +3 (`plans.spec.ts` 2, `site.spec.ts` 1), Playwright `my-plan.spec.ts` +2 assertions (same test count).

**After closing F29 (user)**
- Publish the site with `NEXT_PUBLIC_SITE_INDEXING=on` (it already says the trial limit).
- Terms: add the 80-student limit and the 15-day deletion in the next legal version (B18), reviewed by the lawyer.
- Delete unpaid trial installations in Railway on the date shown in "Mi plan".
