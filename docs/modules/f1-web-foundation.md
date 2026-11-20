# F1 — Web foundation (`apps/web`)

**Status: CLOSED (2026-11-09).** Commit `d599b0c` on `main`. verify-f1.sh RESULT: PASS (52/52). Audit F1-B: RESULT: PASS (0 critical/high; F1-01 `'unsafe-inline'` accepted → B13 hardening; F1-03 false positive). GitHub Actions CI: success. Next 16.4.5 (App Router, Turbopack), React 19.3, Tailwind 4.3. New deps: `@tanstack/react-query` 5.107.1, `react-hook-form` 7.91.0, `@hookform/resolvers` 7.0.3, `zod` 4.6.7, `radix-ui` 1.8.1, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`; tests: `happy-dom`, `@testing-library/react`.

**Routes (Spanish):** `/` (sends to the role home or `/ingresar`) · `/ingresar` · `/olvide-contrasena` · `/restablecer-contrasena?token=` (fixed by the API reset email) · `/cambiar-contrasena?next=` (forced when `mustChangePassword`) · `/admin` (SYSTEM/GENERAL/SITE_ADMIN) · `/portal` (GUARDIAN/STUDENT). All prerendered static shells.

**Layout:** `src/lib/api/{client,errors}.ts` (only way to call the API) · `src/lib/auth/{routes,session,auth-gate,session-context}` · `src/lib/validation/auth-forms.ts` · `src/lib/query-{client,keys}.ts` · `src/components/ui/*` (shadcn-style, hand-written on `radix-ui`) · `src/components/{brand,shell}` · route groups `(auth)`, `(admin)/admin`, `(portal)/portal`.

**Decisions**
1. No `proxy.ts`: session cookies are `Path=/api` (B4) so pages never see them. `AuthGate` (client) reads `GET /me`; pages hold no data, the API authorizes every request.
2. `apiFetch`: same-origin `/api/v1`, `credentials: same-origin`, `no-store`; on `401 UNAUTHORIZED` one shared `POST /auth/refresh` per tab, then one retry (also after a lost multi-tab race). Never refreshes for `/auth/*` business endpoints. Errors → `ApiError {status, code, fieldErrors, requestId, retryAfterSeconds}`; `errorMessage()` maps codes to es-PE (never shows API English text).
3. Query client: no retries on 4xx; any final 401 or 403 `PASSWORD_CHANGE_REQUIRED` invalidates `me` → the gate redirects. Logout clears the cache and does a full page load.
4. `?next=` only accepts same-origin paths inside the role's own area (`safeNextPath`, tested against `//`, `/\`, schemes, control chars, dot segments).
5. Forms use Spanish schemas mirroring `@alq/shared` (`auth-forms.spec.ts` proves form ⊆ API). `useSearchParams` is avoided on login/change (it blanks the static HTML); read at event time with `readSearchParam`.
6. Static CSP (no nonce: F7 precaches pages): `script-src 'self' 'unsafe-inline'` (+`unsafe-eval` only in dev), `frame-ancestors 'none'`, `img-src 'self' data: blob:` (F4 must add the Supabase Storage origin for photos).

**Gotchas**
1. `API_INTERNAL_URL` is baked into the build (rewrites): set it in Vercel before building; `next start` ignores a new value.
2. pnpm 12 `minimumReleaseAge` rejects packages published < 1 day ago: pin a slightly older version instead of adding `minimumReleaseAgeExclude`.
3. A component that receives a render-prop child must be a client component end to end (server pages render `ChangePasswordScreen`, not `AuthGate` with a function).
4. The official crest is not drawn in code: put the client's file in `public/brand/` and render it in `components/brand/wordmark.tsx`.

**Carry-overs:** B13 → HSTS, `upgrade-insecure-requests`, CSP `report-to`, evaluate script hashes, `API_INTERNAL_URL` before the Vercel build. F4 → Supabase Storage origin in `img-src`. ~~F2 → test for homoglyphs in `?next=`~~ done in F2 (`safeNextPath` rejects every non-ASCII code point).
