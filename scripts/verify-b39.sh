#!/usr/bin/env bash
# =============================================================================
# B39 verification (tenant isolation: context, Prisma extension, RLS, roles, harness; ADR-0001 §4),
# run by the HUMAN from the ROOT of ~/projects/academia-qr-mt AFTER `bash apply-b39.sh`:
#   bash scripts/verify-b39.sh 2>&1 | tee ~/entregables/academia-qr-mt/verify-b39.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), migrates the DEVELOPMENT database of THIS repo (Compose project
# academia-qr-mt, port 5435: never the academia-qr containers) and runs the production pre-deploy
# (deploy-db.mjs: migrations + roles.sql) on it, rebuilds the TEST database (test:int) and runs
# the whole api e2e suite on it as alq_app. Local role passwords are the test ones (never real).
# Never calls the network (except pnpm install / audit).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7} "
MIG=20261217000000_b39_tenant_rls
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
pass_if "B38 closed in HEAD, B39 applied on top and not committed" 'git cat-file -e HEAD:docs/modules/b38-multitenant-base.md && [ -f docs/modules/b39-tenant-isolation.md ] && ! git ls-files --error-unmatch docs/modules/b39-tenant-isolation.md >/dev/null 2>&1'
pass_if "local env: Compose project academia-qr-mt, Postgres 5435, Redis 6382" '[ "$(env_value COMPOSE_PROJECT_NAME .env)" = academia-qr-mt ] && [ "$(env_value POSTGRES_PORT .env)" = 5435 ] && [ "$(env_value REDIS_PORT .env)" = 6382 ] && grep -q "@localhost:5435/" $DBP/.env && grep -q "@localhost:5435/" $API/.env && grep -q "@localhost:6382" $API/.env && ! grep -qE "localhost:(5433|6380)" $DBP/.env $API/.env'
fi

if want 2; then
section "2. B39 FILES AND STATIC CHECKS"
for f in docs/modules/b39-tenant-isolation.md $DBP/prisma/migrations/$MIG/migration.sql \
         $DBP/src/tenant-context.ts $DBP/src/tenant-pool.ts $DBP/src/tenant-extension.ts $DBP/src/tenant.spec.ts \
         $DBP/test/tenant-rls.int.spec.ts $API/src/infra/prisma/academy-context.middleware.ts \
         $API/src/infra/prisma/deployment-academy.service.ts $API/src/infra/prisma/tenant-sources.spec.ts \
         $API/test/b39-tenant-isolation.e2e-spec.ts $API/test/support/app-role.ts $API/test/support/global-setup.ts \
         scripts/verify-b39.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
M=$DBP/prisma/migrations/$MIG/migration.sql
R=$DBP/prisma/deploy/roles.sql
pass_if "migration: alq_tenant policies for alq_app only, academies SELECT, global catalog, slug lookup" 'grep -q "CREATE POLICY alq_tenant ON public.%I AS PERMISSIVE FOR ALL TO alq_app" $M && grep -q "CREATE POLICY alq_tenant ON public.academies AS PERMISSIVE FOR SELECT TO alq_app" $M && grep -q "CREATE POLICY alq_global ON public.plan_catalog_state" $M && grep -q "FUNCTION public.alq_academy_id(p_slug text)" $M && ! grep -qiE "TO (public|anon|authenticated)" $M'
pass_if "security definer slug lookup pins search_path" '[ "$(grep -c "^  SECURITY DEFINER$" $M)" = 1 ] && [ "$(grep -cF "SET search_path = '"''"'" $M)" = 1 ]'
pass_if "roles.sql: alq_app NOBYPASSRLS, no writes on academies, alq_ops BYPASSRLS (login only with a password)" 'grep -q "NOREPLICATION NOBYPASSRLS INHERIT" $R && grep -q "REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.academies FROM alq_app" $R && grep -q "ALTER ROLE alq_ops NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS" $R && grep -q "ALTER ROLE alq_ops WITH NOLOGIN" $R && ! grep -qiE "GRANT (ALL|TRUNCATE|CREATE)" $R'
pass_if "deploy-db passes OPS_DB_PASSWORD as a bound parameter and validates it" 'grep -q "set_config(.alq.ops_password., \$1, true)" $DBP/scripts/deploy-db.mjs && grep -q "OPS_DB_PASSWORD must have" $DBP/scripts/deploy-db.mjs'
pass_if "no applied migration edited (only the new b39 folder)" 'git diff --quiet HEAD -- $DBP/prisma/migrations'
pass_if "schema.prisma untouched (no drift source)" 'git diff --quiet HEAD -- $DBP/prisma/schema.prisma'
pass_if "api: nothing sets app.academy_id, one tenant client, no currentAcademyId left" '[ -z "$(grep -rn "app\.academy_id" $API/src --include=*.ts | grep -v "\.spec\.ts")" ] && [ -z "$(grep -rn "currentAcademyId" $API/src $DBP/src --include=*.ts)" ] && [ "$(grep -rln "createTenantPrismaClient(" $API/src --include=*.ts | grep -v "\.spec\.ts")" = "$API/src/infra/prisma/prisma.service.ts" ]'
pass_if "AGENTS has the B39 rules" 'grep -q "B39 (docs/modules/b39-tenant-isolation.md)" AGENTS.md'
allowed='^(AGENTS\.md|docs/adr/0001-multitenant\.md|docs/deploy/railway\.md|docs/modules/b39-tenant-isolation\.md|scripts/verify-b(14|39)\.sh|pnpm-lock\.yaml|packages/database/prisma/(migrations/20261217000000_b39_tenant_rls/migration\.sql|deploy/roles\.sql)|packages/database/scripts/deploy-db\.mjs|packages/database/src/(academy|client|index|tenant-context|tenant-extension|tenant-pool|tenant\.spec)\.ts|packages/database/test/(helpers|security\.int\.spec|tenant-schema\.int\.spec|tenant-rls\.int\.spec)\.ts|apps/api/(package\.json|\.env\.example|vitest\.e2e\.config\.ts)|apps/api/src/(common/auth/(access-token\.service|access-token\.service\.spec|auth\.guard)|common/errors/problem\.mapper(\.spec)?|infra/config/env\.schema(\.spec)?|infra/mail/mail-dispatcher\.service|infra/prisma/(academy-context\.middleware|deployment-academy\.service|prisma\.module|prisma\.service|tenant-sources\.spec)|modules/auth/session\.service|modules/subscription/(academy-profile|legal-documents|legal-notices|license-activation|license-delivery|subscription)\.service|modules/subscription/license-delivery\.service\.spec|modules/whatsapp-reminders/whatsapp-settings\.service)\.ts|apps/api/test/(b39-tenant-isolation\.e2e-spec|support/(app-role|create-test-app|global-setup))\.ts)$'
outside="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
pass_if "only B39 files changed" '[ -z "$outside" ]' "$(echo "$outside" | tr '\n' ' ')"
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
for pair in "@alq/api:272" "@alq/shared:279" "@alq/web:915" "@alq/database:21"; do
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
step "deploy-db.mjs (dev: migrate deploy + roles.sql)" env -C "$DBP" DIRECT_URL="$DEV_DB_URL" APP_DB_PASSWORD="$APP_PW" OPS_DB_PASSWORD= SEED_ADMIN_EMAIL= SEED_ADMIN_PASSWORD= NODE_ENV=development node scripts/deploy-db.mjs
pass_if "deploy-db: migrations ok, role alq_app ready, password never printed" 'grep -qE "successfully applied|No pending migrations" "$TMP/out" && grep -q "role alq_app ready" "$TMP/out" && ! grep -qF "$APP_PW" "$TMP/out"'
after="$(dev_sql "$COUNTS" 2>&1)"
echo "after:  $after"
pass_if "existing rows kept (users, students, payments, audit_logs)" '[ "$before" = "$after" ] && [[ $after == \[\{* ]]' "before=$before after=$after"
pol="$(dev_sql "SELECT (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND policyname='alq_tenant')::int AS tenant, (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND NOT ('alq_app' = ANY (roles::text[])))::int AS foreign_roles, (SELECT rolbypassrls FROM pg_roles WHERE rolname='alq_app') AS app_bypass, (SELECT rolbypassrls FROM pg_roles WHERE rolname='alq_ops') AS ops_bypass" 2>&1)"
echo "policies: $pol"
pass_if "36 alq_tenant policies (35 tables + academies), none for other roles; alq_app no BYPASSRLS, alq_ops BYPASSRLS" '[ "$pol" = "[{\"tenant\":36,\"foreign_roles\":0,\"app_bypass\":false,\"ops_bypass\":true}]" ]' "$pol"
asapp="$(app_sql "SELECT (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM academies)::int AS academies" 2>&1)"
owner="$(dev_sql "SELECT (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM academies)::int AS academies" 2>&1)"
echo "as alq_app: $asapp  as owner: $owner"
pass_if "dedicated deployment: alq_app sees every row of its only academy without a setting" '[ -n "$owner" ] && [ "$asapp" = "$owner" ]' "app=$asapp owner=$owner"
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database, rebuilt)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 104; then SUMMARY+=("PASS  test:int all passed, >= 104 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 104, all passed)"); fi
pass_if "int ran RLS as alq_app and the policy guard (no todo left)" 'nocolor "$TMP/out" | grep -q "tenant-rls.int.spec.ts" && ! nocolor "$TMP/out" | grep -qE "^ *Tests .*todo"'
fi

if want 6; then
section "6. API E2E (whole suite on the TEST database, as alq_app)"
step "api test:e2e"            env DATABASE_URL="$TEST_DB_URL" DIRECT_URL="$TEST_DB_URL" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 363; then SUMMARY+=("PASS  api e2e all passed, >= 363 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 363, all passed)"); fi
pass_if "the cross-academy harness ran (10 tests)" 'nocolor "$TMP/out" | grep -qE "b39-tenant-isolation.e2e-spec.ts \(10 tests"'
left="$(DEV_DB_URL="$TEST_DB_URL" dev_sql "SELECT count(*)::int AS n FROM academies" 2>&1)"
pass_if "the harness removed its second academy" '[ "$left" = "[{\"n\":1}]" ]' "$left"
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "dependency change limited to pg + @types/pg (devDependencies of @alq/api, same versions as @alq/database)" 'git diff --quiet HEAD -- pnpm-workspace.yaml package.json packages/*/package.json apps/web/package.json apps/site/package.json apps/e2e/package.json && [ "$(git diff HEAD -- apps/api/package.json | grep -cE "^\+ ")" = 2 ] && git diff HEAD -- apps/api/package.json | grep -q "^+ *\"pg\": \"8.23.1\"" && git diff HEAD -- apps/api/package.json | grep -q "^+ *\"@types/pg\": \"8.23.1\""'
pass_if "no eval / new Function / dangerouslySetInnerHTML / secrets in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-b39\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -nE "^\+?.*(eval\(|new Function|dangerouslySetInnerHTML)" && ! { git diff HEAD; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-b39\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|re_[A-Za-z0-9]{20,}"'
pass_if "no \$queryRawUnsafe in B39 code" '! grep -n "queryRawUnsafe\|executeRawUnsafe" $DBP/src/tenant-*.ts $API/src/infra/prisma/*.ts'
pass_if "dynamic SQL in the migration only through format(%I)" '! grep -nE "EXECUTE [^f]" $DBP/prisma/migrations/$MIG/migration.sql | grep -v "EXECUTE FUNCTION"'
pass_if "test fallback guarded by NODE_ENV=test" 'grep -q "process.env.NODE_ENV !== .test." $DBP/src/tenant-context.ts'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B39)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
