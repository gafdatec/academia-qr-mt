# F2 — Admin shell, site selector, notifications, dashboard + smart search (`apps/web`)

**Status: CLOSED (2026-11-09).** Commit `da58ccc` on `main` (57 files). verify-f2.sh RESULT: PASS (61/61). Audit F2-B: RESULT: PASS (0 critical/high; triage in `tareas/F2-B-triage.md`, no code change). GitHub Actions CI run 42678003239: success. No new dependencies (Radix `Dialog`, `Popover`, `DropdownMenu` from `radix-ui` 1.8.1). API, packages and workspace config untouched.

**Routes:** `/admin` (dashboard) · `/admin/notificaciones`. The other sidebar entries are shown disabled with "Pronto" until their task (F3 sites/users, F4 students/guardians, F5 groups, F6 scanner/attendance, F7 devices, F8 billing, F11 reports/audit; F10 wired the notifications to B11 and added Correos). Since F11 no entry is "Pronto".

**Layout:** `components/shell/{admin-shell,sidebar-nav,mobile-nav,site-selector,notifications-bell,user-menu}` · `lib/navigation/admin-nav.ts` · `lib/site/{site-selection,site-context}` · `lib/{search,dashboard,notifications}/*` (hooks; types in `@alq/shared` since B11/B12) · ~~`lib/mocks/*`~~ (deleted in B12) · `lib/format.ts` (es-PE money/dates, Lima) · `components/highlight.tsx` (`demo-data-notice.tsx` deleted in B12), `components/ui/badge.tsx`.

**Decisions**
1. Sidebar entries are filtered with `can(role, resource, action)` from `@alq/shared` (same matrix as the API guards): GENERAL_ADMIN gets no scanner (attendance `write`), only SYSTEM_ADMIN sees Usuarios, SYSTEM/GENERAL see Auditoría. Hiding is UX only.
2. Active site = `x-site-id`. One site → fixed label, no selector. Several → native `<select>` with "Todos los locales" (`null` = no header: SYSTEM/GENERAL see all, SITE_ADMIN sees its own via `scopeWhere`). Stored per tab and user in `sessionStorage` (`alq:site:<userId>`, only a site id), re-validated against `/me` on every render (unknown/forged id → "all"), cleared on logout. `403 SITE_FORBIDDEN` invalidates `me`.
3. Every site-scoped query key includes the site (`queryKeys.dashboard/search/notifications`), so switching sites refetches without manual invalidation.
4. Demo data until the API exists: search + dashboard → **B12** (`GET /search?q&kind&status&limit`, `GET /dashboard?date`), notifications → **B11** (`GET /notifications?unread&page&pageSize`, `POST /notifications/:id/read`, `POST /notifications/read-all`, all self-service). Answers carry `source: 'demo'` and the UI shows "Datos de ejemplo". Only `lib/{search,dashboard,notifications}/*-api.ts` import `lib/mocks`; the swap is one `apiFetch` call per hook (written in each file). **Done:** notifications in F10, search and dashboard in B12 (`lib/mocks` deleted).
5. Smart search: ≥ 2 chars, 250 ms debounce, filters kind (todos/alumnos/apoderados) + solo activos, 8 results then "Mostrar…" (API limit 20). Matching mirrors B12 (pg_trgm + unaccent): exact DNI > DNI prefix > phone > word prefix > contains > fuzzy (similarity ≥ 0.3). Matches highlighted with `<mark>` from `highlightSegments` (no HTML injection).
6. Dashboard: stat tiles (asistencias de hoy, activos, morosos, ingresos del mes), 7-day bar chart (one series, today labeled, hover value, sr-only table) and the 5 largest overdue debts (alert only).
7. Bell polls every 60 s (paused in background tabs), badge "9+", popover with the latest 5; `/admin/notificaciones` has Todas/Sin leer, mark one/all, pages of 20.
8. `safeNextPath` rejects every non-ASCII code point (fullwidth/division/fraction slashes, fullwidth dots, NBSP, zero-width, bidi overrides); percent-encoded paths still work.

**Gotchas**
1. Notification rows contain only `<span>`s (they live inside a `<button>` in the popover).
2. `lib/mocks` must be deleted when B11/B12 are wired (verify-f2 checks the import boundary). Deleted in B12: verify-f2 is historical and no longer applies to that check.

**Carry-overs:** B11 → notifications endpoints above (GENERAL_ADMIN must be able to mark its own as read: `@SelfService`), move types from `lib/notifications/types.ts` to `@alq/shared`. B12 → `/search` and `/dashboard` with the contracts in `lib/search/types.ts` and `lib/dashboard/types.ts`, then delete `lib/mocks` (**done in B12**: contracts in `@alq/shared`, `present`/`late` are separate counts, see `b12-search-reports.md`). F4 → open the student/guardian record from a search result.
