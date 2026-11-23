# F24 — USB reader right after opening the scanner + "Datos por anonimizar" (`apps/web`, `apps/api`, `packages/*`)

**Status: CLOSED (2026-11-23).** verify-f24 RESULT: PASS. Audit F24-A: RESULT: PASS (M1, M2 fixed; M3, L1, L2 accepted).

**Reader (pending of F22 gotcha 3):** while the scanner opens it saves the offline copy (device + roster + IndexedDB) and the page can stop handling keys for a moment; a stall > 50 ms cut the reader's burst and the tail answered "No es un QR de la academia". `lib/attendance/keyboard-wedge.ts` now keeps the burst across a pause of up to `WEDGE_STALL_MS` (1 s), at most `WEDGE_MAX_STALLS` (3) per reading, **only while the text so far looks like the start of an academy code** (`looksLikeCodeStart`: `AL`, `ALQR1…`, Caps Lock `alqr1…`). A late Enter (≤ 1 s) after such a code is accepted too. A new code typed after a cut one is read alone (never glued to junk); a person typing (≥ 4 slow gaps) is still never a reading. Same pipeline as before (`read()` → local check → `answer()`).

**List of who will be anonymized (pending of B19):** `GET /api/v1/retention/upcoming?page&pageSize` (`@Permission('retention','read')` = SYSTEM_ADMIN + GENERAL_ADMIN, read only; `x-site-id` narrows to the selected site) → `RetentionUpcomingDto` (`today`, `items`, `page`, `pageSize`, `total`). Rows = not anonymized and `left_at` inside the 30-day window (announced, or announced by the next daily run), in the job's order (`left_at`, `id`). Each item: names, `documentMasked`, site, `state` WITHDRAWN/DELETED, `leftOn`, `noticedOn` (null = not announced yet), `anonymizeOn` = later of 2 years after leaving and 30 days after the notice (`anonymizationDate` in `@alq/shared`; not announced → counted from today), guardians with `goesToo` (no other kept child, same rule as `dueGuardians`). Service `modules/retention/retention-upcoming.service.ts`.

**Screen:** `/admin/datos-por-anonimizar` (nav "Administración › Datos por anonimizar", "Sin acceso" for other roles), link to each student record, hint to reactivate / restore before the day. The B19 in-app notice (`data.retention`) and the `RETENTION_NOTICE` email now open this screen.

**Tests:** web `keyboard-wedge-stall.spec.ts` (+ updated late-Enter case in `scanner-f21.spec.ts`), `retention-screen.spec.tsx`, nav and notification links; shared `retention.spec.ts` (dates, permission); email `retention-notice.spec.ts` (link); api `retention-upcoming.service.spec.ts` and e2e `f24-retention-list.e2e-spec.ts` (roles, order, dates, guardians, paging, other site, reactivation).

**Gotchas**
1. The list shows names of minors: never add it to emails, logs or exports; the email keeps counts only and links to the screen (behind the sign-in).
2. The day is computed for whole Lima days; the job runs at 04:10, so "hoy" means it may already be done.
3. `reader.spec.ts` (e2e) still waits for "Copia para usar sin conexión": the fix is proven by unit tests with synthetic stalls (real stalls in CI are not deterministic).
