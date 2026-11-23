# B20 — Cleanup before the deploy (`apps/api`, `apps/web` tests, docs)

**Status: implemented, pending verify-b20 + security audit B20-A.** Decision 43 (user, 23-nov-2026). Closes the open items of the audits B17-A (MEDIO-02) and B19-A (MEDIO) and two test leftovers. No schema, dependency or screen changes.

**CRON_SECRET rotation (`common/auth/cron-auth.ts`)**
- New optional env `CRON_SECRET_PREVIOUS` (>= 32 chars, must differ from `CRON_SECRET`, refused without it). While it is set every `POST /cron/*` (billing, email, reminders, maintenance, purge) accepts the old and the new value.
- `assertCronSecret(config, header, job)` always compares both SHA-256 digests with `timingSafeEqual` (the timing never tells which one matched). A match on the old one logs `cron/<job>: authenticated with CRON_SECRET_PREVIOUS (rotation in progress)`: never the secret.
- Runbook: `docs/deploy/railway.md` §8 (copy the old value to `CRON_SECRET_PREVIOUS` → regenerate the shared `CRON_SECRET` on `api` + the 4 cron services → fix any failed deploy first → tick each cron only after a run with `HTTP 200` after the change, and no warning in the `api` log → delete it). Audit B20-A: both MEDIO findings were this checklist.

**Redis errors of `sub:state` (`infra/redis/throttled-warn.ts`)**
- `SubscriptionService` used to swallow read/write errors of the cache. Now `ThrottledWarn` logs `cache sub:state <read|write|clear> failed (Name:CODE): <what happens instead>` at most once a minute per operation, with the number of skipped errors. Never the error message (it may echo cached data). An unreadable cached value is a read error too and gets replaced.
- Behaviour unchanged: Redis is only a cache, every request still falls back to Postgres. `/health` is unchanged.

**Tests**
- `b17-license.e2e-spec.ts` "new profile data → documents pending": the new address is unique per run (`Date.now()`); a fixed one had been accepted by an earlier run on the same database (acceptances are never deleted), so nothing was pending.
- `student-record.spec.tsx` "loads the photo…" (the one that printed the error: it waits 20 ms) and "only offers the account…": the mocks answered the student to every route, so `StudentEnrollments` got a student instead of a page (`items` undefined → TypeError in stderr). Now only `/students/:id` answers the student; the rest goes through `base` (404). Never answer a catch-all with one object in a spec that renders the student record.
- New: `cron-auth.spec.ts`, `env.cron.spec.ts`, `throttled-warn.spec.ts`, `subscription.cache.spec.ts`, e2e `b20-cron-rotation.e2e-spec.ts` (only `purge?dryRun=1` runs for real).

**Gotchas**
1. In Railway `CRON_SECRET` is a shared variable: `CRON_SECRET_PREVIOUS` must be a literal (sealed) copy of the old value, never a reference to the shared one (it would change with it).
2. Leaving `CRON_SECRET_PREVIOUS` set keeps the old secret valid: delete it once the logs are clean.
3. Reuse `ThrottledWarn` for any other cache that swallows Redis errors; never log `error.message`.
