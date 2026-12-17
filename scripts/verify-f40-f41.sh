#!/usr/bin/env bash
# =============================================================================
# F40 + F41 verification (web per academy, instant trial, product credit and version; ADR-0001 §6),
# run by the HUMAN from the ROOT of ~/projects/academia-qr-mt AFTER `bash apply-f40-f41.sh`:
#   bash scripts/verify-f40-f41.sh 2>&1 | tee ~/entregables/academia-qr-mt/verify-f40-f41.log
# Paste ONLY the SUMMARY block in the chat. Some sections only: VERIFY_SECTIONS="2 8" bash ...
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), runs the production pre-deploy on the DEVELOPMENT database of THIS
# repo (port 5435; it applies the F41 migration), rebuilds the TEST database (test:int) and runs the whole
# api e2e suite on it as alq_app. Local role passwords are the test ones (never real).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7 8} "
APP_PW=test-only-alq-app-password-0123456789
want() { [[ $SECTIONS == *" $1 "* ]]; }

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
pass_if() { if eval "$2"; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1${3:+ -> $3}"); fi; }
nocolor() { sed 's/\x1b\[[0-9;]*m//g' "$@"; }

step() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched|None of the selected packages has a' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
  return 0
}

env_value() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

# "Tests  92 passed | 1 todo (93)" or "Tests  353 passed (353)": all passed (todos allowed), >= min
vitest_ok() {
  local line re='Tests +([0-9]+) passed( \| ([0-9]+) todo)? \(([0-9]+)\)'
  line="$(nocolor "$1" | grep -E '^ *Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ $(( BASH_REMATCH[1] + ${BASH_REMATCH[3]:-0} )) -eq "${BASH_REMATCH[4]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
DEV_DB_URL="$(env_value DIRECT_URL "$DBP/.env")"

# Runs a SQL query on the DEVELOPMENT database of this repo with the pg package of @alq/database.
dev_sql() {
  (cd "$DBP" && DEV_DB_URL="$DEV_DB_URL" SQL="$1" node --input-type=module -e '
    import pg from "pg";
    const c = new pg.Client({ connectionString: process.env.DEV_DB_URL });
    await c.connect();
    try { const r = await c.query(process.env.SQL); console.log(JSON.stringify(r.rows)); }
    finally { await c.end(); }')
}

# Same, inside a rolled-back transaction as alq_app (RLS applies, no app.academy_id set).
app_sql() {
  (cd "$DBP" && DEV_DB_URL="$DEV_DB_URL" SQL="$1" node --input-type=module -e '
    import pg from "pg";
    const c = new pg.Client({ connectionString: process.env.DEV_DB_URL });
    await c.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL ROLE alq_app");
      const r = await c.query(process.env.SQL);
      console.log(JSON.stringify(r.rows));
    } finally { await c.query("ROLLBACK").catch(() => {}); await c.end(); }')
}

if want 1; then
section "1. ENVIRONMENT (repo academia-qr-mt)"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git remote -v; echo; git log --oneline -3; echo; git status --short | head -n 80
pass_if "origin = academia-qr-mt" '[ "$(git remote get-url origin)" = "https://github.com/gafdatec/academia-qr-mt.git" ]'
pass_if "upstream = academia-qr with push disabled" '[ "$(git remote get-url upstream)" = "https://github.com/gafdatec/academia-qr.git" ] && [ "$(git remote get-url --push upstream)" = "DISABLED-academia-qr-is-fetch-only" ]'
pass_if "B41 closed in HEAD, F40 + F41 applied on top and not committed" 'git cat-file -e HEAD:docs/modules/b41-academy-services.md && [ -f docs/modules/f40-f41-pool-web.md ] && ! git cat-file -e HEAD:docs/modules/f40-f41-pool-web.md 2>/dev/null'
pass_if "local env: Compose project academia-qr-mt, Postgres 5435, Redis 6382" '[ "$(env_value COMPOSE_PROJECT_NAME .env)" = academia-qr-mt ] && [ "$(env_value POSTGRES_PORT .env)" = 5435 ] && [ "$(env_value REDIS_PORT .env)" = 6382 ] && grep -q "@localhost:5435/" $DBP/.env && grep -q "@localhost:5435/" $API/.env && grep -q "@localhost:6382" $API/.env && ! grep -qE "localhost:(5433|6380)" $DBP/.env $API/.env'
fi

if want 2; then
section "2. F40 + F41 FILES AND STATIC CHECKS"
MIG=$DBP/prisma/migrations/20261219000000_f41_brand_trial_signups/migration.sql
for f in docs/modules/f40-f41-pool-web.md $MIG $DBP/test/f41-trial-signups.int.spec.ts $API/test/f41-trial-signups.e2e-spec.ts \
         $API/src/modules/academy-brand/academy-brand.service.ts $API/src/modules/trial-signups/trial-signups.service.ts \
         apps/web/src/proxy.ts apps/web/src/lib/tenancy/host.ts apps/web/src/lib/tenancy/academy-brand.ts \
         apps/web/src/components/brand/product-credit.tsx apps/site/src/server/trial.ts functions/api/registro/confirmar.ts \
         scripts/pool-smoke.mjs; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "one new migration, applied ones untouched" '[ -z "$(git diff --name-only HEAD -- $DBP/prisma/migrations)" ] && [ "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | wc -l)" = 1 ]'
pass_if "dedicated is still the default mode (API and web)" 'grep -q "TENANCY_MODE: z.enum(\[.dedicated., .pool.\]).default(.dedicated.)" $API/src/infra/config/env.schema.ts && grep -qE "^NEXT_PUBLIC_POOL_BASE_HOST=$" apps/web/.env.example && grep -qE "^ARG NEXT_PUBLIC_POOL_BASE_HOST=$" apps/web/Dockerfile'
pass_if "the proxy drops X-Academy before anything else" '[ "$(grep -n "headers.delete(ACADEMY_HEADER)" apps/web/src/proxy.ts | cut -d: -f1)" -lt "$(grep -n "poolBaseHost();" apps/web/src/proxy.ts | cut -d: -f1)" ]'
pass_if "no screen reads BRAND (only its default and the static build)" '[ "$(grep -rlE "\bBRAND\b" apps/web/src --include=*.ts --include=*.tsx | grep -v "\.spec\." | sort | tr "\n" " ")" = "apps/web/src/lib/loading/sport-order.ts apps/web/src/lib/onboarding/tour-steps.ts apps/web/src/lib/pwa/brand-art.tsx apps/web/src/lib/sites/site-form.ts apps/web/src/lib/subscription/upgrade.ts apps/web/src/lib/tenancy/academy-brand.ts apps/web/src/lib/tenancy/brand-context.tsx " ]'
pass_if "trial_signups: RLS on, no policy, revoked in the migration and in roles.sql" 'grep -q "trial_signups ENABLE ROW LEVEL SECURITY" $MIG && ! grep -q "CREATE POLICY" $MIG && grep -q "REVOKE ALL ON public.trial_signups FROM alq_app" $MIG && grep -q "REVOKE ALL ON TABLE public.trial_signups FROM alq_app" $DBP/prisma/deploy/roles.sql'
pass_if "both trial routes check the secret" '[ "$(grep -c "this.authorize(req);" $API/src/modules/trial-signups/trial-signups.controller.ts)" = 2 ]'
pass_if "the API has no alq_ops credential" '[ -z "$(grep -rnE "OPS_DATABASE_URL|OPS_DB_PASSWORD" $API/src)" ]'
pass_if "product credit and version come from @alq/shared" 'grep -qE "APP_VERSION = .[0-9]+\.[0-9]+\.[0-9]+.;" packages/shared/src/product.ts && [ "$(grep -rl "ProductCredit" apps/web/src --include=*.tsx | grep -vcE "product-credit|\.spec\.")" = 4 ]'
pass_if "signup contract and privacy version unchanged (Panel)" 'grep -q "acadexy.signup/1" packages/shared/src/signup.ts && grep -q "registro-1.0" packages/shared/src/signup.ts'
pass_if "AGENTS and CI know about F40/F41" 'grep -q "F40/F41 (docs/modules/f40-f41-pool-web.md)" AGENTS.md && grep -q "node scripts/pool-smoke.mjs" .github/workflows/ci.yml'
allowed='^(\.github/workflows/ci\.yml|AGENTS\.md|apps/api/\.env\.example|apps/api/src/app\.module\.ts|apps/api/src/common/auth/cron-auth\.ts|apps/api/src/common/errors/problem\.mapper\.ts|apps/api/src/infra/config/env\.schema\.ts|apps/api/src/infra/mail/mail-dispatcher\.service\.ts|apps/api/src/infra/prisma/academy-directory\.service\.ts|apps/api/src/infra/prisma/academy-url\.ts|apps/api/src/infra/prisma/tenant-sources\.spec\.ts|apps/api/src/modules/academy-brand/academy-brand\.controller\.ts|apps/api/src/modules/academy-brand/academy-brand\.module\.ts|apps/api/src/modules/academy-brand/academy-brand\.service\.ts|apps/api/src/modules/notifications/notifications\.controller\.ts|apps/api/src/modules/notifications/notifications\.module\.ts|apps/api/src/modules/trial-signups/trial-academy\.writer\.ts|apps/api/src/modules/trial-signups/trial-signups\.controller\.ts|apps/api/src/modules/trial-signups/trial-signups\.module\.ts|apps/api/src/modules/trial-signups/trial-signups\.service\.ts|apps/api/test/b39-tenant-isolation\.e2e-spec\.ts|apps/api/test/f41-trial-signups\.e2e-spec\.ts|apps/site/src/app/registro/confirmar/page\.tsx|apps/site/src/app/signup\.css|apps/site/src/components/signup/ConfirmTrial\.tsx|apps/site/src/components/signup/SignupDone\.tsx|apps/site/src/components/signup/SignupForm\.tsx|apps/site/src/components/signup/SignupSections\.tsx|apps/site/src/server/registro\.ts|apps/site/src/server/trial\.spec\.ts|apps/site/src/server/trial\.ts|apps/web/\.env\.example|apps/web/Dockerfile|apps/web/next\.config\.ts|apps/web/src/app/\(admin\)/admin/locales/site-form-dialog\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/academy-profile-dialog\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/contract-cards\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/legal-card\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/my-plan-screen\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/plan-details\.tsx|apps/web/src/app/\(auth\)/layout\.tsx|apps/web/src/app/layout\.tsx|apps/web/src/app/legal/layout\.tsx|apps/web/src/app/manifest\.ts|apps/web/src/app/marca/\[file\]/route\.tsx|apps/web/src/app/providers\.tsx|apps/web/src/components/brand/academy-not-found\.tsx|apps/web/src/components/brand/auth-showcase\.spec\.tsx|apps/web/src/components/brand/auth-showcase\.tsx|apps/web/src/components/brand/product-credit\.spec\.tsx|apps/web/src/components/brand/product-credit\.tsx|apps/web/src/components/brand/wordmark\.tsx|apps/web/src/components/loading/sport-loader\.tsx|apps/web/src/components/onboarding/onboarding-provider\.tsx|apps/web/src/components/onboarding/welcome-dialog\.tsx|apps/web/src/components/pwa/install-app-card\.spec\.tsx|apps/web/src/components/pwa/install-app-card\.tsx|apps/web/src/components/pwa/install-help-dialog\.tsx|apps/web/src/components/shell/portal-shell\.tsx|apps/web/src/components/shell/sidebar-nav\.tsx|apps/web/src/components/subscription/subscription-gate\.tsx|apps/web/src/lib/attendance/attendance\.spec\.ts|apps/web/src/lib/attendance/keyboard-wedge-stall\.spec\.ts|apps/web/src/lib/attendance/keyboard-wedge\.ts|apps/web/src/lib/attendance/local-check\.ts|apps/web/src/lib/attendance/qr-api\.ts|apps/web/src/lib/attendance/scan-outcome\.ts|apps/web/src/lib/audit/labels\.ts|apps/web/src/lib/onboarding/guides-admin\.ts|apps/web/src/lib/onboarding/guides-operation\.ts|apps/web/src/lib/onboarding/tour-steps\.ts|apps/web/src/lib/pwa/brand-art\.tsx|apps/web/src/lib/pwa/pwa\.spec\.ts|apps/web/src/lib/sites/site-form\.ts|apps/web/src/lib/subscription/labels\.ts|apps/web/src/lib/subscription/upgrade\.ts|apps/web/src/lib/tenancy/academy-brand\.spec\.ts|apps/web/src/lib/tenancy/academy-brand\.ts|apps/web/src/lib/tenancy/brand-context\.tsx|apps/web/src/lib/tenancy/host\.spec\.ts|apps/web/src/lib/tenancy/host\.ts|apps/web/src/lib/tenancy/pool-screens\.spec\.tsx|apps/web/src/proxy\.spec\.ts|apps/web/src/proxy\.ts|apps/web/src/test/attendance-fixtures\.ts|docs/adr/0001-multitenant\.md|docs/deploy/cloudflare-pages\.md|docs/deploy/primera-instalacion\.md|docs/deploy/railway\.md|docs/modules/b41-academy-services\.md|docs/modules/f31-login-panel\.md|docs/modules/f40-f41-pool-web\.md|functions/api/registro/confirmar\.ts|packages/database/prisma/deploy/roles\.sql|packages/database/prisma/migrations/20261219000000_f41_brand_trial_signups/migration\.sql|packages/database/prisma/schema\.prisma|packages/database/test/f41-trial-signups\.int\.spec\.ts|packages/database/test/tenant-schema\.int\.spec\.ts|packages/email/src/index\.ts|packages/email/src/layout\.tsx|packages/email/src/render\.tsx|packages/email/src/templates/attendance\.tsx|packages/email/src/templates/legal-privacy-update\.tsx|packages/email/src/templates/password-reset\.tsx|packages/email/src/templates/trial-confirm\.tsx|packages/email/src/trial-confirm\.spec\.ts|packages/shared/src/academy-brand\.spec\.ts|packages/shared/src/academy-brand\.ts|packages/shared/src/errors\.ts|packages/shared/src/index\.ts|packages/shared/src/product\.ts|packages/shared/src/signup\.ts|packages/shared/src/trial-signup\.ts|scripts/deploy/check-lib\.mjs|scripts/pool-smoke\.mjs|scripts/verify-f40-f41\.sh)$'
outside="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
pass_if "only F40/F41 files changed" '[ -z "$outside" ]' "$(echo "$outside" | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/site/out apps/site/.next \
       apps/*/dist packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:280" "@alq/email:20" "@alq/shared:288" "@alq/web:936" "@alq/database:22" "@alq/site:113"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
step "build (root)"            pnpm build
step "e2e specs typecheck"     bash -c "pnpm --filter @alq/e2e exec tsc --noEmit && echo typecheck ok"
fi

if want 4; then
section "4. DOCKER + DEV DATABASE of academia-qr-mt (production pre-deploy: migrations + roles)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "containers belong to the Compose project academia-qr-mt" '[ -n "$(docker ps --filter label=com.docker.compose.project=academia-qr-mt --format "{{.Names}}" | head -1)" ]'
COUNTS="SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM payments)::int AS payments, (SELECT count(*) FROM audit_logs)::int AS audits"
before="$(dev_sql "$COUNTS" 2>&1)"
echo "before: $before"
step "deploy-db.mjs (dev: migrate deploy + roles.sql)" env -C "$DBP" DIRECT_URL="$DEV_DB_URL" APP_DB_PASSWORD="$APP_PW" OPS_DB_PASSWORD= INSTANCE_ID= TENANCY_MODE= SEED_ADMIN_EMAIL= SEED_ADMIN_PASSWORD= NODE_ENV=development node scripts/deploy-db.mjs
pass_if "deploy-db: migrations ok, role alq_app ready, password never printed" 'grep -qE "successfully applied|No pending migrations" "$TMP/out" && grep -q "role alq_app ready" "$TMP/out" && ! grep -qF "$APP_PW" "$TMP/out"'
after="$(dev_sql "$COUNTS" 2>&1)"
echo "after:  $after"
pass_if "existing rows kept (users, students, payments, audit_logs)" '[ "$before" = "$after" ] && [[ $after == \[\{* ]]' "before=$before after=$after"
pol="$(dev_sql "SELECT (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND policyname='alq_tenant')::int AS tenant, (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND NOT ('alq_app' = ANY (roles::text[])))::int AS foreign_roles, (SELECT rolbypassrls FROM pg_roles WHERE rolname='alq_app') AS app_bypass, (SELECT rolbypassrls FROM pg_roles WHERE rolname='alq_ops') AS ops_bypass" 2>&1)"
echo "policies: $pol"
pass_if "37 alq_tenant policies (36 tables + academies), none for other roles; alq_app no BYPASSRLS, alq_ops BYPASSRLS" '[ "$pol" = "[{\"tenant\":37,\"foreign_roles\":0,\"app_bypass\":false,\"ops_bypass\":true}]" ]' "$pol"
slug="$(dev_sql "SELECT count(*)::int AS n FROM academies WHERE slug = 'academia'" 2>&1)"
pass_if "without INSTANCE_ID deploy-db keeps the slug of the development academy" '[ "$slug" = "[{\"n\":1}]" ]' "$slug"
asapp="$(app_sql "SELECT (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM academies)::int AS academies" 2>&1)"
owner="$(dev_sql "SELECT (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM academies)::int AS academies" 2>&1)"
echo "as alq_app: $asapp  as owner: $owner"
pass_if "dedicated deployment: alq_app sees every row of its only academy without a setting" '[ -n "$owner" ] && [ "$asapp" = "$owner" ]' "app=$asapp owner=$owner"
cli="$(mktemp -d)"
( cd "$DBP" && export DIRECT_URL="$DEV_DB_URL" OPS_DATABASE_URL= QR_SIGNING_PRIVATE_KEY= && node scripts/academy.mjs export --slug academia --file "$cli/a.gz" && node scripts/academy.mjs verify --file "$cli/a.gz" && ! node scripts/academy.mjs import --file "$cli/a.gz" --slug copia-f41 && ! node scripts/academy.mjs delete --slug academia --confirm academia --file "$cli/a.gz" ) >"$TMP/cli" 2>&1; cli_code=$?
tail -n 25 "$TMP/cli"
pass_if "academy.mjs on the dev database: export + verify ok; import over itself and unmarked delete refused" '[ "$cli_code" = 0 ] && grep -q "EXISTS" "$TMP/cli" && grep -q "NOT_MARKED" "$TMP/cli"'
rm -rf "$cli"
pass_if "the dev data is still the same" '[ "$after" = "$(dev_sql "$COUNTS" 2>&1)" ]'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database, rebuilt)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 125; then SUMMARY+=("PASS  test:int all passed, >= 125 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 125, all passed)"); fi
pass_if "the trial functions suite (9 tests) ran" 'nocolor "$TMP/out" | grep -qE "f41-trial-signups.int.spec.ts \(9 tests"'
pass_if "the export/import/delete suite (11 tests) ran" 'nocolor "$TMP/out" | grep -qE "b41-academy-transfer.int.spec.ts \(11 tests"'
pass_if "int ran RLS as alq_app and the policy guard (no todo left)" 'nocolor "$TMP/out" | grep -q "tenant-rls.int.spec.ts" && ! nocolor "$TMP/out" | grep -qE "^ *Tests .*todo"'
fi

if want 6; then
section "6. API E2E (whole suite on the TEST database, as alq_app)"
step "api test:e2e"            env DATABASE_URL="$TEST_DB_URL" DIRECT_URL="$TEST_DB_URL" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 402; then SUMMARY+=("PASS  api e2e all passed, >= 402 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 402, all passed)"); fi
pass_if "the F40/F41 e2e (8) ran" 'nocolor "$TMP/out" | grep -qE "f41-trial-signups.e2e-spec.ts \(8 tests"'
pass_if "the cross-academy harness (11), the subdomain e2e (15) and the B41 e2e (15) ran" 'nocolor "$TMP/out" | grep -qE "b41-academy-services.e2e-spec.ts \(15 tests" && nocolor "$TMP/out" | grep -qE "b39-tenant-isolation.e2e-spec.ts \(11 tests" && nocolor "$TMP/out" | grep -qE "b40-subdomain.e2e-spec.ts \(15 tests"'
left="$(DEV_DB_URL="$TEST_DB_URL" dev_sql "SELECT count(*)::int AS n FROM academies" 2>&1)"
pass_if "the e2e removed their extra academies" '[ "$left" = "[{\"n\":1}]" ]' "$left"
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "no dependency change" 'git diff --quiet HEAD -- pnpm-workspace.yaml pnpm-lock.yaml package.json "packages/*/package.json" "apps/*/package.json"'
pass_if "no eval / new Function / dangerouslySetInnerHTML / secrets in the diff" '! { git diff HEAD -- . ":!apps/web/src/app/layout.tsx"; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-f40-f41\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -nE "^\+?.*(eval\(|new Function|dangerouslySetInnerHTML)" && ! { git diff HEAD -- . ":!apps/web/src/app/layout.tsx"; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-f40-f41\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|re_[A-Za-z0-9]{20,}"'
pass_if "no raw unsafe Prisma SQL in the API and the database package" '! grep -rn "queryRawUnsafe\|executeRawUnsafe" $API/src $DBP/src --include=*.ts --exclude-dir=generated'
pass_if "test fallback guarded by NODE_ENV=test" 'grep -q "process.env.NODE_ENV !== .test." $DBP/src/tenant-context.ts'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not F40/F41)"); fi
fi

if want 8; then
section "8. REAL POOL (smoke: web in pool mode + API + instant trial, on the TEST database)"
step "packages and API built"  pnpm build
step "pool-smoke.mjs"          env DATABASE_URL="$TEST_DB_URL" REDIS_URL="$(env_value REDIS_URL $API/.env)" node scripts/pool-smoke.mjs
pass_if "the 16 checks of the pool passed" '[ "$(grep -c "^ok   " "$TMP/out")" = 16 ] && grep -q "all checks passed" "$TMP/out"'
rm -rf apps/web/.next # it was a pool build: the next build is the dedicated one again
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
