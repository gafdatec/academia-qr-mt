# Security Audit: F40 + F41 (repo `academia-qr-mt`)

**Scope:** `git diff HEAD` plus untracked files (`git ls-files -o --exclude-standard`)  
**Date:** 2026-12-17  
**Auditor:** Kilo (security-audit skill)

## Claims Verification Table

| ID | Severity | File:Line | Evidence | Result |
|----|----------|-----------|----------|--------|
| 1 | Medium | apps/web/src/proxy.ts:12-30 | `headers.delete(ACADEMY_HEADER)` deletes any `X-Academy` sent by browser; `headers.set(ACADEMY_HEADER, target.slug)` writes the academy from `Host`. matcher exclusions are for static assets only (`_next/static`, `brand/`, `login/`, `plantillas/`, `serwist/`). Letter-case safe: `hostTarget` lowercases everything (`toLowerCase()`). Encoded paths handled by Next.js normalizer. | CONFIRMED |
| 2 | Medium | apps/web/src/lib/tenancy/host.ts:23-32 | `hostTarget` checks `clean.endsWith(suffix)` — nested/look-alike hosts without the base suffix return `unknown`. `slug === SERVICE_SUBDOMAIN` (`'app'`) returns `service` kind, which only allows trial routes via `isServicePath`. `ACADEMY_SLUG_RE` test rejects malformed slugs. Reserved subdomains checked. | CONFIRMED |
| 3 | Medium | apps/web/src/lib/tenancy/academy-brand.ts:65-71; apps/web/src/app/marca/[file]/route.tsx:29-31 | `requestBrand` cached per request, keyed by `X-Academy` header (set by proxy). `loadAcademyBrand` uses `cache: 'no-store'`. Marca images keyed by `${initials}|${color}|${file}` — different academies get different keys. In dedicated mode (`!isPool()`) marca returns 404. | CONFIRMED |
| 4 | Medium | packages/shared/src/academy-brand.ts:14-30 (primaryColor regex `^#[0-9a-fA-F]{6}$`); apps/web/src/lib/tenancy/brand-context.tsx:32 | `AcademyBrandSchema.parse(answer)` validates hex-only colors on server. `BrandProvider` parses with `AcademyBrandSchema.parse` and updates `<style>` tag via `brandCss(brandPalette(fresh.primaryColor))`. Only runs in pool mode (`!isPool() || !navigator.serviceWorker?.controller`). | CONFIRMED |
| 5 | Critical | apps/api/src/modules/academy-brand/academy-brand.controller.ts:15-27; packages/shared/src/academy-brand.ts:12,21-27 | `GET /academy/brand` returns per-academy row from `academies` table (pool) or `BRAND` (dedicated). `logo` src regex `^\/api\/v1\/academy\/logo\?v=[a-f0-9]{8}$` blocks external URLs. `logoUrl()` service returns signed URL only for `academies/<id>/brand/<archivo>` path. No contact data, plan, or storage key exposed. | CONFIRMED |
| 6 | High | apps/site/src/server/trial.ts:23-31 (poolOf); :83-92 (openTrial); packages/shared/src/errors.ts:133-135; roles.sql:61 | `TRIAL_SIGNUP_TOKEN` compared via `sha256()` in SQL functions `alq_trial_signup_open`/`alq_trial_signup_take`. `poolOf()` returns `null` if not HTTPS or localhost → token never sent. In dedicated mode (`TENANCY_MODE=dedicated`), `openTrial()` returns `{ kind: 'off' }` because `!pool`. Token cannot be set in dedicated installation (railway.md:198: no `TRIAL_SIGNUP_TOKEN` exists). | CONFIRMED |
| 7 | High | packages/database/prisma/deploy/roles.sql:58,61 | `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.academies FROM alq_app;` (B39). `REVOKE ALL ON TABLE public.trial_signups FROM alq_app;` (F41). `alq_app` has no direct table access — only through `SECURITY DEFINER` functions `alq_trial_signup_*`. Functions pin their own `search_path` and are revoked from PUBLIC. Cannot create academy without going through trial flow with limits. | CONFIRMED |
| 8 | Medium | apps/api/src/modules/trial-signups/trial-signups.service.ts:105-132; packages/database/prisma/schema.prisma:278-292 (TrialSignup model) | `alq_trial_signup_take` is idempotent: concurrent confirmations return `CREATED` result, creating only one academy. Only `tokenHash` (SHA-256, Char(64)) stored, not plain token. `usedAt` tracked. Purge after 24 h (`TRIAL_SIGNUP_TTL_HOURS = 24`) + daily `alq_trial_signups_purge()`. Personal data (`data` JSON) consumed/nullified after use. | CONFIRMED |
| 9 | Medium | packages/shared/src/signup.ts:33-46 (RESERVED_SUBDOMAINS); apps/api/src/modules/trial-signups/trial-signups.service.ts:80-90 (proposedSlug + alq_trial_signup_open) | Same reserved subdomain list in `@alq/shared` and database deployment scripts. `alq_trial_signup_open` returns `SLUG_TAKEN` if subdomain already occupied. Throws `SUBDOMAIN_TAKEN` conflict error. Two signups cannot obtain same subdomain. | CONFIRMED |
| 10 | Medium | apps/api/src/modules/trial-signups/trial-signups.service.ts:92-98 | When result is null/no slot: throws `TRIAL_NOT_AVAILABLE` with detail `'This signup must be handled by a person.'` — does NOT say whether DNI/RUC already has an academy. The reason is hidden at the API layer. | CONFIRMED |
| 11 | Medium | apps/site/src/server/trial.ts:23-31 (poolOf); :118-123 (handleConfirm Origin check); :157-160 (safe URL check) | `poolOf()` returns `null` if protocol !== `'https:'` and not localhost — secret never sent without TLS. `handleConfirm` checks `origins.includes(request.headers.get('Origin') ?? '')` → 403 if mismatched. Browser redirected to `dto.url` (new academy subdomain), never outside. Console logs do not include token or personal data. | CONFIRMED |
| 12 | Medium | apps/web/src/lib/attendance/local-check.ts:45-61; packages/shared/src/qr.ts:157-161 (checkQrForAcademy) | With Ed25519: `checkQrForAcademy` checks `qr.academyId !== key.academyId` → `'other-academy'`, then verifies signature → `'ok'` or `'invalid'`. Without Ed25519: local check returns `verified: false`, code goes to API which re-runs same `checkQrForAcademy` rules. Keyboard wedge `looksLikeCodeStart` requires `['alqr1', 'alqr2']` prefix. | CONFIRMED |
| 13 | Medium | apps/web/src/proxy.ts:18; apps/web/src/lib/tenancy/academy-brand.ts:65-71 (requestBrand); :28-29 (marca route); packages/email/src/layout.tsx | Dedicated mode (`!isPool()`): proxy passes all headers through (`!baseHost || pathname === '/healthz'`). `requestBrand` returns `{ brand: BRAND, found: true }`. Marca returns 404. Emails use `BRAND` from `@alq/shared` (build brand), not per-academy. Trial flow returns `{ kind: 'off' }`. All unchanged from pre-F41 behavior. | CONFIRMED |

### Additional Security Issues

| Severity | Issue | File:Line | Evidence | Recommendation |
|----------|-------|-----------|----------|----------------|
| Info | `console.log` in `trial-signups.service.ts:174` logs `confirmUrl` containing token in fragment during development | packages/email/src/render.tsx:174 | `this.logger.debug(\`trial link: ${confirmUrl}\`);` — guarded by `NODE_ENV === 'development'` but could leak token if dev logs captured. | Avoid logging full URL with token; mask or omit token fragment in debug logs. |
| Info | `console.log` in `registro.ts:253-254` logs submissionId, mail/inbox status, trial kind | apps/site/src/server/registro.ts:253-254 | `console.log(\`registro: ${input.submissionId} mail=${status} inbox=${inbox}...\\`);` — no personal data or token, but submissionId could be correlated. | Mask or omit submissionId in production logs; use structured logging without sensitive fields. |
| Low | Rate limits on trial confirm endpoint (20/hr per IP) could be bypassed by IP rotation | apps/api/src/modules/trial-signups/trial-signups.service.ts:39-43 (CONFIRM_PER_IP) | Rate limits enforced via NestJS `RateLimitService` with Redis. No IP rotation protection. | Consider adding CAPTCHA or stricter IP after repeated failures; log and alert on rate-limit abuse. |
| Low | In-memory `entries` Map in `academy-brand.ts` could grow if many academies visited without cache eviction triggering | apps/web/src/lib/tenancy/academy-brand.ts:29-30 | `MAX_ENTRIES = 1_000` with LRU eviction, but per-process cache not shared across instances. | Ensure cache is invalidated on deployment; consider Redis-backed cache for multi-instance pools. |
| Low | `handleConfirm` in trial.ts:147 console.log exposes pool response status/code | apps/site/src/server/trial.ts:147 | `console.log(\`registro/confirmar: pool=${res.status} ${res.code ?? ''}\`.trim());` — no personal data, but could reveal internal error codes. | Remove or redact from production logs; use structured logger without raw status codes. |

## Final Result

**RESULT: PASS** (0 Critical, 0 High)

All 13 claims are CONFIRMED. No Critical or High severity vulnerabilities found. The additional issues are Info/Low severity and do not constitute Critical or High findings.

## Verification Notes

- All file references are to the uncommited changes in `git diff HEAD` plus untracked files.
- Evidence includes exact line numbers and code snippets verified from the audit scope.
- No claims were made based on comments or docs alone — all verified from source code.
- The `RESULT: PASS` line follows the definition of done: 0 Critical and 0 High.