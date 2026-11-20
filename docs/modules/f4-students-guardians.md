# F4 — Students and guardians screens (`apps/web`)

**Status: CLOSED (2026-11-09).** Commit `cc9fadb` on `main` (58 files). verify-f4.sh RESULT: PASS (96/96). Audit F4-B: RESULT: PASS (0 findings; lookup enumeration risk rated LOW). GitHub Actions CI run 42704864101: success. No new dependencies. API and packages untouched. Outside `src`: `next.config.ts` (CSP `img-src` + `agentRules: false`), `.env.example` and `turbo.json` (`PHOTO_STORAGE_ORIGIN`).

**Routes:** `/admin/alumnos` · `/admin/alumnos/ficha?id=` · `/admin/apoderados` · `/admin/apoderados/ficha?id=` (all prerendered static shells; the record reads `?id=` with `useSearchParams` inside `Suspense`; a non-UUID id never reaches the API). Sidebar entries no longer "Pronto".

**Layout:** `app/(admin)/admin/alumnos/*` (list, row, create dialog, shared student fields) · `alumnos/ficha/*` (record, photo, edit dialog, guardians + link dialogs) · `app/(admin)/admin/apoderados/*` (list) · `apoderados/ficha/*` (record, edit dialog, consents) · `components/people/*` (guardian entry with document lookup, account panel, avatar, not-found) · `lib/people/*` (labels, person fields, student/guardian/link forms, guardian entry, students/guardians/accounts API hooks, photo, record links, refresh) · `test/render-admin.tsx`.

**Decisions**
1. Lists key by the active site (`x-site-id`). Records and every change on them go WITHOUT the header (the API scopes by role; out of scope = 404 → "No encontramos…"). Create sends `siteId` in the body (the API checks it against the scope).
2. Guardians are created only with a student (B6). Before linking, staff look the document up (`GET /guardians/lookup`, a mutation: never cached, rate-limited by the API): found → `mode: existing` **by document**; not found → `mode: new` with the full data and the mandatory data consent. Changing the document resets the lookup. `foundName` is display-only and never sent.
3. Create = student + primary guardian; more guardians (max 4), promote (never demote) and remove (not the last one) from the record. GENERAL_ADMIN: read-only (no write controls). SYSTEM_ADMIN: "Ver eliminados" and restore.
4. Edit forms send changed fields only (unchanged = no request). Document pair and birth/enrollment dates travel together. Consents are their own actions: data consent can only be recorded; withdrawing image consent warns that photos without another consent are deleted.
5. Photo: the browser resizes to ≤ 640 px and re-encodes JPEG ≤ 1 MB (strips EXIF/GPS), uploaded as raw bytes (`apiFetch` now sends a `Blob` with its own content type). Shown via the signed URL (refetched every 4 min, `gcTime` 1 min), only if https or same origin, `referrerPolicy="no-referrer"`. Upload disabled without any guardian image consent. Lists never load photos (initials).
6. Portal accounts (student login = document, guardian login = email): create/reset show the temporary password once (`gcTime: 0` + `reset()`), status on/off; student needs ACTIVE, guardian needs the data consent. Any change refreshes students, guardians and users.
7. CSP `img-src` adds `PHOTO_STORAGE_ORIGIN` (https origin, validated at build; required when `VERCEL_ENV=production`). Local driver photos are same-origin (`/api/v1/storage/local/...`).
8. Smart search opens records only when `source === 'api'` (demo ids would 404).

**Gotchas**
1. Zod 4 skips object refinements while a field has errors: the relationship is checked inside the entry's `superRefine` so its error shows with the others; the birth/enrollment order shows after field errors are fixed.
2. Tests mock `next/navigation` (`useSearchParams`, `useRouter`); `<mark>` splits accessible names in happy-dom (search tests use a query that does not highlight).
3. `next dev` 16 writes `apps/web/AGENTS.md` unless `agentRules: false`.

**Carry-overs:** F5 → student schedule/enrollments section in the record (done in F5). F6 → QR in the record. F9 → guardian self-service (`/guardians/me`). B13 → set `PHOTO_STORAGE_ORIGIN` on Vercel. Future task (client Excel, `notas/excel-academia-analisis.md` in the project) → bulk import.
