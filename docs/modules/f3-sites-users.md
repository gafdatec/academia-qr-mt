# F3 — Sites (locales) and users screens (`apps/web`)

**Status: CLOSED (2026-11-09).** Commit `8979778` on `main` (51 files). verify-f3.sh RESULT: PASS (75/75). Audit F3-B: RESULT: PASS (0 critical/high, no findings). GitHub Actions CI run 42696155607: success. No new dependencies. API, packages and workspace config untouched. Only `next.config.ts` changes outside `src` (CSP `frame-src`).

**Routes:** `/admin/locales` (every staff role; SITE_ADMIN sees only its sites, filtered by the API) · `/admin/usuarios` (SYSTEM_ADMIN; other roles get "Sin acceso" and no request). Both prerendered static shells; sidebar entries no longer "Pronto".

**Layout:** `app/(admin)/admin/locales/*` (screen, card, details + `site-map`, form dialog + fields) · `app/(admin)/admin/usuarios/*` (screen, row + actions menu, staff form dialog + fields, family status dialog, action dialogs) · `lib/sites/{sites-api,site-form,maps}.ts` · `lib/users/{users-api,user-form}.ts` · `lib/validation/fields.ts` (Spanish form fields mirroring `@alq/shared`) · `lib/forms/api-field-errors.ts` · `components/{confirm-dialog,temporary-password-dialog,pagination,filter-chips}.tsx` · `components/ui/{dialog,select,checkbox}.tsx` · `src/test/{fake-api,fixtures}.ts` (test helpers).

**Decisions**
1. Sites/users are administration data: no `x-site-id`, not keyed by the active site. Any site change invalidates `sites`, `users` and `me` (`/me.sites` feeds the site selector). Own-account edits invalidate `me`.
2. Write actions are shown with `can(role, 'sites'|'users', 'write')` (UX only; the API decides). SITE_ADMIN/GENERAL_ADMIN: read-only cards, no "Ver eliminados".
3. Forms: one schema per entity for create and edit (`code` read-only on edit and never sent; `status` hidden on create and never sent). Optional inputs use `emptyOr()` (transform, not union) so errors stay in Spanish. Tests prove every payload passes the shared API schema.
4. PATCH carries only changed fields; an unchanged edit closes without a request (the API answers 400 to an empty patch). Coordinates always travel together. Users: own account → only name/email/phone; SITE_ADMIN sites sent only when they change (order ignored) or with a role change to SITE_ADMIN; changing away from SITE_ADMIN never sends `siteIds` (the API drops them). LOCKED is never "edited" to ACTIVE: unlock is its own action.
5. API errors: business codes map to fields (`SITE_CODE_TAKEN`→code, `USER_ALREADY_EXISTS`→email, `INVALID_SITE_ASSIGNMENT`→siteIds); `errors[].path` marks the field with a Spanish text (English API text is never shown). New es-PE messages for B5 codes in `lib/api/errors.ts`.
6. Temporary passwords (create, reset): shown once in a dialog ("Listo, ya la entregué"), copy button, never stored; mutations use `gcTime: 0` and are `reset()` on close.
7. Map: links to Google Maps/OSM built from numbers; stored `mapsUrl` rendered as `href` only if `isAllowedMapsUrl` (same rule as the API). OSM embed only after "Mostrar mapa" (no third-party request by default), `sandbox="allow-scripts allow-same-origin"`, `referrerPolicy="no-referrer"`. CSP: `frame-src https://www.openstreetmap.org` only. "Tomar coordenadas" parses long Google/OSM links (`!3d!4d` > `?q=` > `mlat/mlon` > `#map=` > `@lat,lng`); short links return null (never fetched).
8. Row actions follow the API rules (`availableActions`): self → edit only; family accounts → status only + reset/unlock; deleted → restore (staff).

**Gotchas**
1. happy-dom prints "Iframe page loading is disabled" in `sites-screen.spec.tsx`: harmless (iframes never load in tests).
2. `useSiteOptions` reads one page of 100 sites (enough for the academy); revisit if sites ever exceed 100.
3. Radix menus open in tests with `keyDown Enter` on the trigger (pointer events are not simulated).

**Carry-overs:**
- F4 → reuse `Modal`, `ConfirmDialog`, `FilterChips`, `Pagination`, `emptyOr` fields and `applyApiFieldErrors`; guardian/student portal accounts are created there (B6 endpoints). Add the Supabase Storage origin to `img-src`.
- B13 → Permissions-Policy keeps `geolocation=()` (no "use my location" button by design).
