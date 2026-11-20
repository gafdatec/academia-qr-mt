# B5 — Sites (locales) and staff users (`apps/api`, `packages/shared`)

**Status: implemented (B5.2), pending verify-b5 + security audit.**

**Sites (`/api/v1/sites`):** `GET /sites` (staff; SITE_ADMIN only its assigned non-deleted sites; `q` on name/code/district, `status`, `includeDeleted` honoured for SYSTEM_ADMIN only) · `GET /sites/:id` (out of scope or deleted → 404, never 403) · `POST /sites` (SYSTEM, 201; creates the `receipt` sequence in the same tx) · `PATCH /sites/:id` (SYSTEM; `code` immutable; coordinates travel together; no-op patch → 200 without audit) · `DELETE /sites/:id` (SYSTEM, 204 soft delete; 409 `SITE_HAS_ACTIVE_STUDENTS`) · `POST /sites/:id/restore` (SYSTEM, back as INACTIVE).

**Users (`/api/v1/users`, SYSTEM_ADMIN only):** `GET /users` (filters `q`, `role`, `status`, `siteId`, `includeDeleted`) · `GET /users/:id` · `POST /users` (staff roles only; 201 `{user, temporaryPassword}`, `Cache-Control: no-store`) · `PATCH /users/:id` · `DELETE /users/:id` (soft; revokes sessions + devices) · `POST /users/:id/restore` (ACTIVE + mustChangePassword) · `POST /users/:id/reset-password` (any role; 200 `{temporaryPassword}`, no-store, 10/15 min per admin) · `POST /users/:id/unlock` (204).

**Decisions:** temporary password (16 chars, CSPRNG, no look-alikes) shown ONCE, never stored in clear, logged or audited; the email invite flow arrives with B11. `username = email` for staff. SITE_ADMIN needs ≥1 non-deleted site; other staff roles take none. Role/deactivation/site changes revoke the user's sessions in the same tx. GUARDIAN/STUDENT accounts: only `status`, reset-password and unlock here (their profile lives in B6) → else 409 `USER_ROLE_NOT_MANAGED`. Self role/status/sites/delete/reset → 409 `CANNOT_MODIFY_SELF`. Removing the last active SYSTEM_ADMIN → 409 `LAST_SYSTEM_ADMIN`, checked under `pg_advisory_xact_lock(5020501)`. The email of a soft-deleted user stays taken (restore it). Audit rows hold changed fields only.

**DB:** migration `20261108000000_b5_site_checks` (code format, coordinate pair/range, setting ranges). No schema.prisma change.

**Gotchas**
1. Bodies/queries are validated ONCE by the global Standard Schema pipe (`@Body({ schema })`, `@Query({ schema })`); services receive the parsed type and never re-parse.
2. Query booleans use `BooleanQuerySchema` (`'true'|'false'` only; repeated params → 400). Never `z.coerce.boolean()` (`"false"` → true).
3. Prisma `where`: combine an id with a scope filter using `AND: [{ id }, scope]` — spreading `{ id, ...scope }` lets the scope's `id: { in }` silently replace the id (IDOR; caught by sites e2e).
4. Row locks (`SELECT … FOR UPDATE`) only work inside the interactive `$transaction` and with the same `tx`.
5. e2e DB is never reset: use `uniqueSiteCode()` / `uniqueEmail()`, filter lists with `q`, give each mutating test its own user/site.
