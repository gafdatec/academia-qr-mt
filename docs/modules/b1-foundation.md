# B1 — Monorepo foundation

**Status: CLOSED (2026-11-06).** Commits `aa31f8d`, `f1baf6e`, `308a396` on `main`. Local `verify-b1.sh` RESULT: PASS (14/14). GitHub Actions CI run 42256080654: success. Accepted risk: moderate `minimatch` advisory, dev-only via `@nestjs/cli` (not in production deps).

**Layout:** pnpm 12 workspaces + Turborepo 2. `apps/web` (Next 16.4.5, React 19.3.1, Tailwind 4.3.4), `apps/api` (NestJS 12.3.3, ESM), `packages/shared` (@alq/shared, tsup ESM+CJS), `packages/database` (@alq/database, Prisma 7.10.1 + adapter-pg, tsc ESM), `packages/config` (tsconfig presets).

**Pinned tooling:** Node 24.22 · pnpm 12.18.0 · TypeScript 6.0.3 · Biome 2.6.5 · Turbo 2.11.10 · Vitest 5.1.0 (+ vite 8.3.6) · unplugin-swc 2.0.0.

**Commands:** `pnpm dev | build | typecheck | test | lint` (root, via Turbo) · `pnpm --filter @alq/api test:e2e` · `pnpm db:up | db:down | db:ps | db:logs` · `pnpm db:generate` · `pnpm --filter @alq/database db:ping` (needs `pnpm build` first).

**Ports (dev):** web 3000 · api 4000 · Postgres 5433 · Redis 6380 (127.0.0.1 only; 5432/6379 are used by other local projects).

**Endpoints:** `GET /api/v1/health` → `{ status, service, timezone, time }`. Web proxies `/api/*` to `API_INTERNAL_URL` (same origin).

**Gotchas**
1. pnpm 12 ignores `onlyBuiltDependencies` → use `allowBuilds:` in the root `pnpm-workspace.yaml`.
2. Only ONE `pnpm-workspace.yaml`/lockfile (root). create-next-app writes a nested one → pnpm 12 treats the app as a separate workspace.
3. Turbo 2 strips undeclared env vars → declare them per task in `turbo.json` (`PRISMA_*` is pass-through).
4. Next 16 `next-env.d.ts` imports `.next/types/routes.d.ts` → web typecheck runs `next typegen` first.
5. Vitest 5 needs `vite` installed explicitly; NestJS decorators in tests need `unplugin-swc`.
6. Prisma client is generated with `moduleFormat=esm` + `importFileExtension=js`; `database` test/typecheck/build run `prisma generate` first.
7. Biome 2.6: `linter.rules.preset` (not `recommended`), `css.parser.tailwindDirectives: true` for Tailwind 4.
8. Verification is done by the human with `scripts/verify-b1.sh`, not by agent reports.
