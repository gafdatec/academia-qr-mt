# B4 — Auth, RBAC, site scope, audit, rate limit, devices (`apps/api`)

**Status: IN REVIEW.** Verify: `bash scripts/verify-b4.sh 2>&1 | tee verify-b4.log`.

**Guard chain (global, `common/auth/auth-core.module.ts`):** `OriginGuard` (unsafe methods with a foreign `Origin` or `Sec-Fetch-Site: cross-site` → 403 `ORIGIN_MISMATCH`) → `AuthGuard` (cookie `alq_at`, JWT HS256 `jose`; session + user re-read from Postgres on EVERY request → logout/revocation/role/site changes apply at once) → `RateLimitGuard` → `ReadOnlyGuard` (GENERAL_ADMIN: only GET/HEAD/OPTIONS → 403 `READ_ONLY_ROLE`) → `PermissionGuard` (shared matrix, **default deny**) → `SiteScopeGuard` (`x-site-id` validated; SITE_ADMIN with 1 site gets it automatically).

**Decorators (`common/auth/decorators.ts`):** `@Public()` · `@SelfService()` (own account: allowed for read-only roles and with `mustChangePassword`) · `@Permission(resource, action)` (REQUIRED on every other route) · `@RequireSite()` · `@Ctx() ctx: AccessContext` · `@RateLimit({ name, limit, windowSeconds, by: 'ip'|'user' })`.

**Scoping (rule 1):** staff queries spread `scopeWhere(ctx)` (`{siteId}` | `{siteId:{in}}` | `{}`); body site ids → `assertSiteAccess(ctx, siteId)`; writes needing one site → `requireActiveSite(ctx)` or `@RequireSite()`. `scopeWhere` throws 403 for GUARDIAN/STUDENT: filter them by `ctx.guardianId` / `ctx.studentId`.

**Endpoints (`/api/v1`):** `POST auth/login` (200 MeResponse + cookies) · `POST auth/refresh` (204, rotation) · `POST auth/logout` (204, always) · `GET me` · `POST auth/password/change` (204, revokes other sessions) · `POST auth/password/forgot` (202 always) · `POST auth/password/reset` (204, revokes all sessions, unlocks) · `GET audit-logs` (SYSTEM/GENERAL, filters + page) · `POST devices` (register, idempotent, 200) · `GET devices` (SITE_ADMIN: own) · `POST devices/:id/revoke` (SYSTEM only) · `GET health/ready` now 60/min per IP.

**Cookies:** `alq_at` (Path=/api, 15 min) · `alq_rt` (Path=/api/v1/auth, 7 days, opaque 256-bit, only SHA-256 stored). httpOnly, SameSite=Lax, Secure when `APP_URL` is https. Refresh reuse after a 15 s grace → whole family revoked + audit `LOGOUT {reason: REFRESH_TOKEN_REUSE}`; inside the grace (two tabs) → 401 without clearing cookies. Max 10 live sessions per user.

**Login policy:** generic 401 `INVALID_CREDENTIALS` for unknown/inactive/locked/bad password (dummy argon2 verify for equal timing); 5 consecutive failures → `lockedUntil` +15 min (atomic SQL). Limits: login 20/15 min per IP, refresh/logout 60, forgot 5 per IP + 3/h per email (silent), reset 10, password change 5/user. Redis down → per-instance memory counters (never unlimited).

**Password reset:** token 30 min, single use; email queued in `email_outbox` (`PASSWORD_RESET`, payload `resetUrl` = `APP_URL/restablecer-contrasena?token=…`) — delivered by B11. Policy: 10–128 chars, ≥4 distinct chars, no edge spaces.

**Audit:** `AuditService.record(tx, actor, entry, meta)` inside business transactions; `recordSafe` outside (never fails the request). Snapshots drop keys like password/token/hash/secret. Logged: LOGIN, LOGIN_FAILED (actor null, `entityId` = user), LOGOUT, UPDATE (password change), PASSWORD_RESET, device CREATE, DEVICE_REVOKED.

**Env:** `JWT_ACCESS_SECRET` (≥32; prod ≥48 and no placeholder), `JWT_ACCESS_TTL_SECONDS` (900), `REFRESH_TOKEN_TTL_DAYS` (7).

**Gotchas**
1. `@prisma/adapter-pg` drops the UTC offset of `timestamptz`: DB sessions MUST be UTC → migration `20261107000000_database_timezone_utc` (`ALTER DATABASE … SET timezone 'UTC'`) + `test/timezone.int.spec.ts`.
2. e2e fixtures create uniquely named users/sites and soft-delete them (audit_logs are append-only, users with audits can't be hard-deleted). `verify-b4.sh`/CI run e2e on the TEST database. Each test app uses its own Redis key prefix (isolated rate-limit buckets).
3. A new route without `@Permission`/`@SelfService`/`@Public` answers 403 and logs `route without @Permission/@SelfService`.
4. Expired sessions/reset tokens are not purged yet (cron in B11); B11 should also blank `payload.resetUrl` of sent PASSWORD_RESET emails.
5. Rate limits and audit IPs use `req.ip`: on Vercel `TRUST_PROXY` MUST be set (B13), otherwise every client shares the proxy IP and the login limit (20/15 min) becomes global.
