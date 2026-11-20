# F5 — Groups, schedules, fee plans and enrollments screens (`apps/web`)

**Status: CLOSED (2026-11-09).** Commit `4b92b8d` on `main` (55 files). verify-f5.sh RESULT: PASS (83/83). Audit F5-B: RESULT: PASS (4 info, no fix; optional UX: hint when capacity < open enrollments). GitHub Actions CI run 42739659667: success. No new dependencies; API and packages untouched.

**Routes:** `/admin/grupos` · `/admin/grupos/ficha?id=` · `/admin/planes` (static shells; the group record reads `?id=` with `useSearchParams` inside `Suspense`, a non-UUID id never reaches the API) · section "Grupos y cuotas" in `/admin/alumnos/ficha`. Sidebar: "Grupos y horarios" no longer "Pronto"; new "Planes de cuota" (`groups.read`, like the API).

**Layout:** `app/(admin)/admin/grupos/*` (list, row, create dialog with schedule field array, shared fields) · `grupos/ficha/*` (record, edit dialog, schedules + slot dialog, roster) · `app/(admin)/admin/planes/*` (list, plan dialog) · `alumnos/ficha/student-enrollments.tsx` + `enroll-dialog.tsx` · `components/catalog/*` (slot fields, discount fields, enrollment menu + plan/end/pause dialogs, shared by the student record and the group roster) · `lib/catalog/*` (labels, links, groups/fee-plans/enrollments API hooks, group/schedule/fee-plan/enrollment forms, refresh) · `test/catalog-fixtures.ts`.

**Decisions**
1. Lists key by the active site (`x-site-id`). Group record, roster and the student's enrollments go WITHOUT the header (the API scopes by role; 404 → "No encontramos…"). The enroll dialog asks `/groups` and `/fee-plans` with `x-site-id` = the STUDENT's site (B7: student, group and plan of the same site). Creates send `siteId` in the body.
2. Schedules: `HH:MM` Lima wall clock, 15 min–6 h, no overlap inside a group (touching ends allowed) — checked in the form (naming the clashing slot) before the API's `SCHEDULE_OVERLAP`. New rows copy the previous hours two days later (Mon → Wed). Non-submit buttons inside forms are `type="button"`.
3. Money is text end to end: forms accept `120`, `120.5`, `120,50` and send the API string; previews use integer cents (`moneyToCents`, `discountCents`, `centsToMoney`), never floats. New plans offer `ENROLLMENT_CYCLE` (academy rule) or `CALENDAR_MONTH` (+ due day 1–28); `SESSION_PACKAGE` only shows for existing plans. With open enrollments the billing mode is read-only. Plans are archived (`isActive: false`), never deleted.
4. Enroll = group + optional plan + discount (% 1–100 or S/ ≤ plan amount, reason 3–200, needs a plan) + start date (≥ student enrollment date, ≤ today + 60) + optional `billingAnchorDate` ("ya pagó fuera del sistema", ≥ start, ≤ today + 366) + `allowOutOfCategory` (checkbox shown only when the birth year is outside the group range). A discount change sends both kinds (one zero) and the reason. Change of group = end + new enrollment (B7).
5. Enrollment actions follow the API: ENDED is terminal; ACTIVE ↔ PAUSED; end date between start and today. Any catalog change refreshes groups, fee plans, enrollments (+ schedule) and students.
6. GENERAL_ADMIN: read-only everywhere (no write controls). SYSTEM_ADMIN: "Ver eliminados" and restore groups. Deleting a group is disabled while it has open enrollments.
7. Site form: new field `makeupCreditDays` (1–365, B10).

**Gotchas**
1. `Button` has no default `type`: inside a `<form>` it submits. "Agregar clase"/"Quitar" were submitting the create form (caught by a test).
2. `Math.max` on ISO dates gives NaN (Biome suggests it): use `laterDate`.
3. `Checkbox` labels include the hint: query them with a regex in tests.

**Carry-overs:** F6 → QR in the student record (done in F6). F8 → payments, charges, class cancellations and the student billing account (`/students/:id/billing`). Future task → bulk import from the client Excel (enroll with `billingAnchorDate`).
