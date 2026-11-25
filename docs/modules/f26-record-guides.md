# F26 — Guides of the record screens (`apps/web`, `packages/shared` catalog only)

**Status: implemented, pending verify-f26 + security audit F26-A.** Decision 49 (user, 24-nov-2026). Builds on B23/F25.

**What:** three guides in `apps/web/src/lib/onboarding/guides-records.ts`, registered in `guides.ts`, with three new keys in `@alq/shared` ONBOARDING_TOURS (roles: staff):
- `admin.student-record` (`/admin/alumnos/ficha`): header, photo, guardians, groups and fees, payments, makeup classes and uniform, attendance, portal account, QR.
- `admin.guardian-record` (`/admin/apoderados/ficha`): header, edit/delete, children, consents, portal account.
- `admin.group-record` (`/admin/grupos/ficha`): header, actions (roll call, cancel class, edit), weekly schedule, enrolled students.

**Once per kind of record:** the route is the same for every record (the id is in the query string) and progress is saved per user and guide, so the hint appears the first time the user opens any record of that kind (in practice the first one created) and never again on the others; the guide stays in the "?" menu.

**Anchors:** `record-header`, `record-actions`, `record-account` (shared `AccountPanel`), `student-photo`, `student-guardians`, `student-enrollments`, `student-billing`, `student-extras`, `student-attendance`, `student-qr`, `guardian-children`, `guardian-consents`, `group-schedules`, `group-roster`. Buttons a role does not have (read-only GENERAL_ADMIN) are skipped.

**Scroll fix (all guides):** Driver.js only scrolls when the target is outside the viewport, so a section under the sticky top bar stayed half hidden. `tour-runner.ts` `revealTarget()` centers it first on `onHighlightStarted` (never for elements inside a fixed or sticky box: top bar, sidebar); `globals.css` adds `scroll-margin-top` to `[data-tour]` for tall targets.

**No API code, no migration, no dependencies:** the API validates keys and roles from the shared catalog. **Tests:** `guides.spec.ts` (routes, anchors), shared `onboarding.spec.ts`, Playwright `onboarding.spec.ts` › "fichas (F26)" (first record offers the guide, the second does not).
