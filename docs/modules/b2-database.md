# B2 — Database (`@alq/database`)

**Status: CLOSED (2026-11-06).** Commit `cfc1536` on `main`. Security audit: RESULT: PASS. GitHub Actions CI run 42261701570: success (native `migrate deploy`, drift = empty, 22 integration tests, e2e, build). Fix B2.1: typecheck race between parallel `prisma generate` runs.

**Migrations** (`prisma/migrations/`, apply with `db:deploy`): `…000000_extensions` (pg_trgm + unaccent in schema `extensions`, `public.f_unaccent`) → `…000100_init` (generated from `schema.prisma` v1.3) → `…000200_search_integrity_security` (expression/partial indexes, CHECKs, append-only audit trigger, RLS + revokes). Details: ARQUITECTURA §6.

**Commands** (`pnpm --filter @alq/database …`): `db:deploy` · `db:status` · `db:drift` (must exit 0) · `db:seed` · `db:migrate` (new migration, dev only) · `db:reset` (asks for confirmation) · `test` (unit) · `test:int` (integration, real DB).

**Seed** (`prisma/seed.ts` → `prisma/seed/run.ts`, one transaction, idempotent):
- Always: SYSTEM_ADMIN from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (≥ 12 chars, `mustChangePassword=true`, existing password never overwritten).
- Demo (default ON outside production, **refused with NODE_ENV=production**; skipped if `LIM-01` exists): sites LIM-01 San Borja / LIM-02 Miraflores; users `general@example.com` (GENERAL_ADMIN), `admin.sanborja@example.com`, `admin.miraflores@example.com` (SITE_ADMIN), `rosa.quispe@example.com` (GUARDIAN), `70000001` (STUDENT), all with `SEED_DEMO_PASSWORD`; 4 guardians, 5 students (siblings across sites), groups + schedules, 2 fee plans per site, enrollments, charges (paid / due soon / overdue / partial), payments with allocations and receipts `LIM-0X-000001`, 3 weeks of attendances (`had_overdue_debt` flagged), 1 notification.
- Passwords: argon2id m=19456 t=2 p=1 (`ARGON2_OPTIONS`) — B4 auth must use the same.

**Integration tests** (`test/*.int.spec.ts`): `TEST_DATABASE_URL` must end with `_test`; global setup drops and rebuilds it from the migration files. Cover RLS on every table, no policies, extensions schema, pinned `search_path`, append-only audit log, CHECKs, partial unique index, seed idempotency and money invariants, accent/ñ-insensitive search.

**Gotchas**
1. Never `npx prisma` (installs v8 RC) — use the package scripts.
2. Business dates are `date` in America/Lima (UTC-5); `@db.Time` values are `1970-01-01T HH:mm Z`.
3. Prisma 7 `migrate reset` does not run the seed — run `db:seed` explicitly.
4. A new table needs RLS in its migration, or `test:int` fails.
5. `prisma generate` runs ONCE per Turbo run as task `db:generate` (`build`/`typecheck`/`test`/`dev` depend on it). Never add `prisma generate` to those package scripts: parallel generates into `src/generated` race and fail (B2.1). Only `test:int` (run outside Turbo) generates by itself.
6. Use `OPERATOR(extensions.%)` / `extensions.similarity()` in raw search SQL (do not rely on `search_path`).
