# AGENTS.md — Academia QR (white-label) · QR Attendance System

Read this file first. Read `docs/ARQUITECTURA.md` only for the section you need, and `docs/modules/<module>.md` only for the module you are working on. Do not scan the whole repo.

## Product
**White-label product**: one installation per academy (own database, bucket and QR keys). The academy identity (name, initials, color, logo) lives ONLY in `packages/shared/src/brand.ts`; never hard-code an academy name, color or logo anywhere else (see `docs/BRANDING.md`).
Web app (no native mobile app) for a multi-site sports academy: students, guardians, schedules (groups), QR attendance scanned from the site admin's phone (PWA, **works offline and syncs later**), fees/payments with overdue alerts (alert only, never blocks attendance), smart search, in-app + email notifications (Resend since B25, decision 55; one attendance email per student and day to the primary guardian, B11).

## Stack (pinned — never upgrade majors without being asked)
- Node 24 LTS · **pnpm 12** workspaces · Turborepo 2 · TypeScript 6.x strict (NOT 7.x) · Biome 2 (no ESLint/Prettier/oxlint) · **Vitest everywhere** (no Jest; api uses `unplugin-swc` for decorator metadata)
- `apps/web`: Next.js 16 (App Router, `src/proxy.ts`), React 19, Tailwind 4, shadcn/ui, TanStack Query, React Hook Form + Zod, Serwist (`@serwist/turbopack`) + Dexie (IndexedDB) for offline
- `apps/api`: **NestJS 12, ESM project** (`"type": "module"`, NodeNext, relative imports end in `.js`), Express 5, long-running Node server in Docker on Railway (`src/main.ts`). Validation: Nest 12 Standard Schema (`@Body({ schema })`) with Zod 4 schemas from `@alq/shared`.
- `packages/database`: **Prisma 7** with `@prisma/adapter-pg`. ALWAYS run `pnpm prisma ...` from the package (pinned `prisma@^7`). NEVER `npx prisma` (installs Prisma 8 RC, incompatible).
- PostgreSQL 18 (Railway prod / Docker dev / CI) · Redis 8 (8.2 on Railway) · private S3 bucket for photos (prod: Railway Buckets, `STORAGE_DRIVER=s3`) · scheduled jobs = `POST /cron/*` with `CRON_SECRET`, called by the Railway cron services (`docker/ops`) · production settings: `docs/deploy/railway.md` (B14) · new academy install: `docs/deploy/primera-instalacion.md` + `scripts/deploy/check-install.mjs` (B26; branch `academia/<INSTANCE_ID>` = brand only, never merged into `main`) · unpaid trial powered off on its suspension day with `scripts/deploy/trial-power.mjs` (B29; never Postgres)
- `packages/shared`: Zod schemas, DTO types, enums, permission matrix — single source for api + web
- `packages/email`: React Email templates (`renderEmail`), sent through Resend by `apps/api/src/infra/mail` (B11; Mailtrap until B25)

## Hard rules
1. **Authorization lives in the API.** Every query on operational data must be scoped with the request `AccessContext` (role + siteIds, or guardian ownership). Never trust `siteId`/`studentId` from the client without checking scope. GENERAL_ADMIN is read-only. Every route declares `@Public()`, `@SelfService()` or `@Permission(resource, action)` (default deny). Staff queries spread `scopeWhere(ctx)`; body site ids go through `assertSiteAccess(ctx, id)`; guardians/students filter by `ctx.guardianId`/`ctx.studentId`. See `docs/modules/b4-auth.md`.
2. Validate all input with Zod schemas from `packages/shared`. No `any`. No disabled lint rules without a comment explaining why.
3. Money: `Prisma.Decimal` / `numeric(10,2)`, never JS floats for arithmetic (integer cents via `moneyToCents`). Currency PEN. Every money write of a student takes `lockBilling(tx, studentId)` first (B10, `modules/billing/billing.db.ts`).
4. Dates: store UTC `timestamptz`; business dates (`sessionDate`, `dueDate`, `periodStart`) computed in `America/Lima` via the shared date util.
5. Never hard-delete: master data uses `deletedAt`; payments are VOIDED; charges WAIVED (with reason). Write an `AuditLog` for create/update/delete, voids, attendance overrides, exports.
6. Emails are never sent inline in business logic: insert into `email_outbox` inside the same transaction only when `MailService.isEnabled(template)`, then call `MailService.kick()` after the commit (cron sweeper retries). Use a unique `idempotencyKey`.
7. Secrets only from validated env config. Never log secrets or personal data (mask DNI/email).
8. QR payload: `ALQR1.<studentIdB64url>.<qrVersion>.<ed25519SigB64url>`. Private key only in the API env; the web verifies offline with the public key. Format/encode/verify helpers live in `packages/shared/qr`.
9. Schema changes: edit `schema.prisma`, then `pnpm --filter @alq/database db:migrate --name <name>` (use `--create-only` when you must append raw SQL). Never edit applied migrations. Every new table MUST get `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` in its migration. Raw-SQL-only objects (expression/partial indexes, CHECKs, triggers) go in SQL; plain-column GIN indexes MUST be declared in `schema.prisma` or Prisma drops them. Done = `db:drift` exits 0 and `test:int` passes. Never run `npx prisma` (installs v8 RC).
10. Keep files small (< 300 lines). One NestJS module per domain under `apps/api/src/modules/<domain>` with `controller`, `service`, `dto` (re-exporting shared Zod), `*.spec.ts`.
11. Offline: every attendance/payment write from the web goes through the client command queue with a client-generated UUID v7 `clientRef`. The server is idempotent on `clientRef`, recomputes business rules itself (never trusts client-computed status) and returns `applied | duplicate | conflict | rejected` per command.
12. Package scope is `@alq/*`. All packages are ESM (`"type": "module"`): `@alq/shared` built with tsup (ESM + CJS + d.ts), `@alq/database` built with `tsc` (ESM + d.ts). Apps import built output, never `../../packages/*/src`.
13. Never edit third-party files: `.agents/skills/**`, `.kilo/skills/**`, `node_modules/**`, generated code. Only the human updates skills.
14. Reports must paste the RAW output (last 40 lines) of any failing command. Never paraphrase an error or attribute it to a tool "quirk" without proof.
15. Monorepo hygiene: exactly ONE `pnpm-workspace.yaml` (root) and ONE `pnpm-lock.yaml` (root). Scaffolders (create-next-app, nest new) create nested ones and a `packageManager` field in the app — delete them. Build scripts are allowed only via `allowBuilds:` in the root `pnpm-workspace.yaml` (pnpm 12 ignores `onlyBuiltDependencies`).
16. Any env var read by a task (build, typecheck, dev, test) MUST be declared in that task's `env` in `turbo.json` — Turbo 2 strips undeclared variables.
17. API errors: throw `AppException(status, code, …)` with a code from `@alq/shared` `ERROR_CODES` (add new codes there, never rename). Never build error bodies by hand. Use `PrismaService.client` / `RedisService.client` (never new clients); Redis errors must be caught with a Postgres fallback. New env vars go in `apps/api/src/infra/config/env.schema.ts` + `.env.example`.
18. Prisma Client generation is the Turbo task `db:generate` (dependency of build/typecheck/test/dev). NEVER put `prisma generate` inside those package scripts — parallel runs corrupt `src/generated`.
19. Files (student photos) go to the PRIVATE bucket through `PHOTO_STORAGE` (`apps/api/src/infra/storage`): check the real bytes, store only the object key, read through short-lived signed URLs. Never store or return public URLs. Personal data of minors: audit snapshots mask document numbers (`maskDocument`).

## Conventions
- Code, identifiers, commits, comments: English. **UI text: Spanish (Peru).**
- UI colors (F12): only the semantic tokens of `apps/web/src/app/globals.css` (`bg-surface`, `text-heading`, `border-field`, `bg-primary`…), which have light and dark values; never `bg-white` / `text-brand-*` on screens. Brand tokens are generated from `BRAND.primaryColor` (`brand-palette.ts`); a new brand token needs a lightness in that file and a case in `lib/theme/brand-palette.spec.ts`. A new color needs a contrast pair in `lib/theme/contrast.spec.ts`. Touch targets >= 44 px on touch screens.
- Forms and dialogs (F20): titles with `FormSection` (`components/ui/form-section.tsx`), optional fields with `FormField optional` (never "(opcional)" in the label), units inside the field with `Input suffix`, one-line labels and no `mt-*`/`pt-*` alignment hacks. Two-column dialogs: columns of similar height (the second one may be a `panel`).
- Scanner (F21): every reading path (camera, USB/Bluetooth reader) goes through `read()` in `escaner/scanner.tsx` and answers with `answer()` of `use-scan-answers.ts` (flash + sound + counter + repeat guard). Never add a second pipeline or skip the local QR check. Reader timing lives only in `lib/attendance/keyboard-wedge.ts` (F24: page stalls up to 1 s are tolerated only inside a text that starts like `ALQR1`).
- Plan (F22): the admin shell's `SubscriptionGate` already covers every staff screen (suspended notice, plan banner); never call `/subscription*` from other screens. Only "Mi plan" (`/admin/mi-plan`) stays open while suspended. A new API error code needs its Spanish text in `lib/api/errors.ts`.
- Legal (B18): never edit a published legal template (body, `changes`, date): add a new version at the end of `LEGAL_VERSIONS` (`packages/shared/src/legal/versions.ts`) and pin its hash in `versions.spec.ts`. Render through `LegalDocumentsService` (version in force by the Lima date), never `LEGAL_TEMPLATES` directly. Emails to families pass `privacyUrl` to `Layout`.
- Legal pages (F23): public pages live in `app/legal/*` (`PublicLegalScreen`, version from `?version=` read with `readSearchParam`, never `useSearchParams`); link them with `LegalLinks` (`LEGAL_PAGE_PATHS`), never the DPA. The mandatory acceptance dialog is `LegalUpdateDialog`, rendered only by `SubscriptionGate` (SYSTEM_ADMIN, `legalPending`); never add a second one.
- Retention (B19): personal data is anonymized, never deleted (`modules/retention`). A new column or table with personal data or free text of a student/guardian MUST be handled in `StudentAnonymizer`/`GuardianAnonymizer` (and its audit key added to `FREE_TEXT_KEYS`). Never write `students.left_at` (DB trigger) and never restore an anonymized person (`PERSON_ANONYMIZED`). `audit_logs` changes only through `redactAudit`/`scrubStudentAudit`. Who will be anonymized: `GET /retention/upcoming` + `/admin/datos-por-anonimizar` (F24); the notice email keeps counts only.
- Onboarding (B23/F25): guides live in `apps/web/src/lib/onboarding/guides-*.ts` (keys and versions in `@alq/shared` ONBOARDING_TOURS) and point at `data-tour="…"` attributes, never CSS classes. Keep an anchor when you move or rename its element and update the guide text when a button label changes (`guides.spec.ts` checks anchors and routes). Raise the guide's `version` to show it again. Animations only through `lib/onboarding/gsap.ts` (`useGSAP` with `scope`, `gsap.matchMedia()` for reduced motion). Never mount a second `OnboardingLayer` (admin: inside `SubscriptionGate`; portal: `PortalShell`).
- Acadexy site (F27): `apps/site` is GafdaTec's sales site, not an academy brand (never `brand.ts`). Plans, prices, IGV and trial days come only from `@alq/shared`; copy lives in `apps/site/src/content/site.ts`. GSAP plugins are registered only in `apps/site/src/lib/gsap.ts`; animations inside `useGSAP` with `scope` and `gsap.matchMedia()`.
- Signup (B28): the site's `POST /api/registro` is a Cloudflare Pages Function (`functions/api/registro.ts` only re-exports `apps/site/src/server/registro.ts`). Validate with `SignupInputSchema` (`@alq/shared` `signup.ts`; `profile` is `AcademyProfileInputSchema`), never echo values in errors, never log personal data. A breaking change of the JSON = new `SIGNUP_SCHEMA_VERSION`.
- API: REST `/api/v1`, errors RFC 9457 problem+json with stable `code`.
- Web calls the API through same-origin `/api/*` rewrite; auth via httpOnly cookies (no tokens in localStorage).
- Commits: Conventional Commits (`feat(attendance): ...`).

## Git (strict)
- **NEVER run `git commit`, `git push`, `git reset`, `git rebase` or `git tag`** unless the prompt has an explicit "Close" step that tells you to. Close steps are only sent after the security audit passed.
- Never push with `--force`, never `--amend` or rewrite commits that are already on `origin`. Remote: `origin` = `https://github.com/gafdatec/academia-qr.git`, branch `main`.
- If a message contains several prompts (e.g. "Prompt A / B / C"), execute ONLY the first one and STOP. Each prompt needs explicit human approval.
- A Close step must STOP (no commit, no push) if ANY safety check fails. Never reclassify a failing check as a "known limitation" to continue.
- Branch guard (B27, decision 58): `main` and `academia/*` are never deleted or rewritten, `main` never takes commits of an `academia/*` branch, and an academy branch only changes `packages/shared/src/brand.ts`, `apps/web/public/brand/**` and `apps/web/src/app/globals.css`. Enforced by the lefthook `pre-push` hook and the CI job `branch-guard` (`scripts/git/branch-guard.mjs`). Never use `--no-verify` to get past it.

## Definition of done (every task)
From the ROOT and from a clean state (no `.next`, `dist`, `.turbo`): `pnpm lint && pnpm typecheck && pnpm test && pnpm build` pass (per-package passes do NOT count) → GitHub Actions CI green → no TODOs left untracked → update `docs/modules/<module>.md` (10–20 line summary: endpoints, decisions, gotchas) → report changed files and how to verify.

## Commands
- `pnpm dev` (all) · `pnpm --filter web dev` · `pnpm --filter api dev`
- `pnpm db:up` (Docker Postgres 5433 + Redis 6380) · `pnpm db:generate`
- `pnpm --filter @alq/database db:deploy | db:status | db:drift | db:seed | db:studio | test:int`
- e2e (F13): `pnpm --filter @alq/e2e e2e` against a running production build (`next start` on :3000 + API on :4000, fresh database with the demo seed; `SEED_*` env vars as in the seed). CI job `e2e`. Not part of `pnpm test`. New user-facing flows add a spec in `apps/e2e/tests` (Spanish UI text, roles, no fixed waits).

## Do not read / index (enforced by `.kilocodeignore`)
`node_modules`, `.next`, `dist`, `.turbo`, `coverage`, `apps/e2e/{.e2e,test-results,playwright-report}`, `packages/database/src/generated`, `pnpm-lock.yaml`, `*.map`, `.env*` (except `.env.example`)
