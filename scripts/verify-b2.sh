#!/usr/bin/env bash
# =============================================================================
# B2 verification (database: migrations, seed, integration tests), run by the HUMAN from the repo root:
#   bash scripts/verify-b2.sh 2>&1 | tee verify-b2.log
# Read-only for source code. It deletes build artifacts and node_modules, RESETS the test
# database (academia_qr_test) and applies migrations + seed to the dev database (academia_qr).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
DB=packages/database

section() { printf '\n==================== %s ====================\n' "$*"; }

record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }

# step <label> <command...> : runs, shows last 30 lines, records PASS/FAIL
step() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  # turbo exits 0 when no task ran; pnpm --filter exits 0 when nothing matched -> treat both as failures
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched|None of the selected packages has a' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  # Prisma CLI exits 0 when it cannot parse the engine response -> treat as failure
  if [ "$code" -eq 0 ] && grep -qE 'Could not parse Schema engine response|Schema engine error' "$TMP/out"; then
    echo "!! prisma engine error"; code=97
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
  return 0
}

# step_must_fail <label> <expected text> <command...> : PASS only if the command FAILS with that message
step_must_fail() {
  local label="$1" expected="$2"; shift 2
  printf '\n$ %s   (must fail)\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  tail -n 10 "$TMP/out"; printf '[exit %s]\n' "$code"
  if [ "$code" -ne 0 ] && grep -q "$expected" "$TMP/out"; then record "$label" 0; else record "$label" 1; fi
  return 0
}

# step_grep <label> <expected regex> <command...> : PASS if exit 0 AND output matches
step_grep() {
  local label="$1" expected="$2"; shift 2
  printf '\n$ %s\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  tail -n 15 "$TMP/out"; printf '[exit %s]\n' "$code"
  if [ "$code" -eq 0 ] && grep -qE "$expected" "$TMP/out" && ! grep -qE 'Could not parse Schema engine response|Schema engine error' "$TMP/out"; then
    record "$label" 0; else record "$label" 1; fi
  return 0
}

env_value() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'; }

section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -5; echo; git status --short

section "2. B2 FILES"
ls -1 "$DB/prisma/migrations"
for d in "$DB"/prisma/migrations/*/; do
  [ -f "$d/migration.sql" ] && echo "ok  $d" || { echo "MISSING migration.sql in $d"; SUMMARY+=("FAIL  migration.sql missing in $d"); }
done
for f in "$DB/prisma/seed.ts" "$DB/prisma/seed/run.ts" "$DB/vitest.int.config.ts" "$DB/test/global-setup.ts" docs/modules/b2-database.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
TEST_URL="$(env_value TEST_DATABASE_URL "$DB/.env")"
echo "TEST_DATABASE_URL: ${TEST_URL:-(missing in $DB/.env)}"
for k in TEST_DATABASE_URL SEED_ADMIN_EMAIL SEED_ADMIN_PASSWORD SEED_DEMO_PASSWORD; do
  if [ -n "$(env_value "$k" "$DB/.env")" ]; then echo "ok  $k set"; else SUMMARY+=("FAIL  $k missing in $DB/.env"); fi
done

section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/*/dist packages/*/dist \
       .turbo "$DB/src/generated"
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "db:validate"             pnpm --filter @alq/database --fail-if-no-match db:validate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
step "api test:e2e"            pnpm --filter @alq/api --fail-if-no-match test:e2e
step "build (root)"            pnpm build
# B2.1 regression: build + typecheck + test in ONE turbo run, from an empty generated client, 3 times.
for i in 1 2 3; do
  rm -rf "$DB/src/generated" packages/*/dist apps/*/dist .turbo
  step "race check $i (turbo build+typecheck+test)" pnpm turbo run build typecheck test
  if [ "$(grep -c 'Generated Prisma Client' "$TMP/out")" != "1" ]; then SUMMARY+=("FAIL  race check $i: prisma generate must run exactly once"); fi
done

section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
pnpm db:ps

section "5. NATIVE PRISMA ENGINE ON THE TEST DATABASE (academia_qr_test)"
case "$TEST_URL" in
  *_test) ;;
  *) echo "!! TEST_DATABASE_URL must point to a *_test database"; TEST_URL="" ;;
esac
if [ -n "$TEST_URL" ]; then
  step_grep "migrate reset (test db, all migrations)" "reset successful|have been applied" env DIRECT_URL="$TEST_URL" pnpm --filter @alq/database exec prisma migrate reset --force
  step_grep "migrate status (test db) up to date" "up to date" env DIRECT_URL="$TEST_URL" pnpm --filter @alq/database db:status
  step_grep "drift: schema.prisma == migrated test db (empty)" "This is an empty migration" env DIRECT_URL="$TEST_URL" pnpm --filter @alq/database db:drift
else
  SUMMARY+=("FAIL  TEST_DATABASE_URL invalid")
fi

section "6. INTEGRATION TESTS (rebuild test db from migrations, seed, RLS, constraints, search)"
step "test:int"                pnpm --filter @alq/database --fail-if-no-match test:int

section "7. DEV DATABASE (academia_qr): deploy + seed"
step_grep "migrate deploy (dev db)" "successfully applied|No pending migrations" pnpm --filter @alq/database db:deploy
step_grep "migrate status (dev db) up to date" "up to date" pnpm --filter @alq/database db:status
step_grep "drift (dev db, empty)" "This is an empty migration" pnpm --filter @alq/database db:drift
step_grep "seed (1st run)"     "seed: OK" pnpm --filter @alq/database db:seed
step_grep "seed (2nd run, idempotent)" "already present.*skipped" pnpm --filter @alq/database db:seed
step_must_fail "seed refuses demo data in production" "not allowed when NODE_ENV=production" \
  env NODE_ENV=production SEED_DEMO=true pnpm --filter @alq/database exec tsx prisma/seed.ts

section "8. DEV DATABASE CONTENT + SECURITY (psql inside the container)"
PGU="$(env_value POSTGRES_USER .env)"; PGD="$(env_value POSTGRES_DB .env)"
psql_dev() { docker compose --env-file .env -f docker/docker-compose.yml exec -T postgres psql -U "$PGU" -d "$PGD" -tA -c "$1"; }
psql_dev "SELECT code, name, district FROM sites ORDER BY code" | tee "$TMP/sites"
psql_dev "SELECT role, count(*) FROM users GROUP BY role ORDER BY role"
psql_dev "SELECT 'students', count(*) FROM students UNION ALL SELECT 'guardians', count(*) FROM guardians UNION ALL SELECT 'charges', count(*) FROM charges UNION ALL SELECT 'payments', count(*) FROM payments UNION ALL SELECT 'attendances', count(*) FROM attendances"
no_rls="$(psql_dev "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND NOT rowsecurity")"
echo "tables without RLS: $no_rls"
if [ "$no_rls" = "0" ]; then SUMMARY+=("PASS  RLS on every table (dev db)"); else SUMMARY+=("FAIL  tables without RLS: $no_rls"); fi
ext="$(psql_dev "SELECT string_agg(e.extname||'@'||n.nspname, ',' ORDER BY e.extname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname IN ('pg_trgm','unaccent')")"
echo "extensions: $ext"
if [ "$ext" = "pg_trgm@extensions,unaccent@extensions" ]; then SUMMARY+=("PASS  extensions in schema extensions"); else SUMMARY+=("FAIL  extensions: $ext"); fi
if grep -q "LIM-01" "$TMP/sites" && grep -q "LIM-02" "$TMP/sites"; then SUMMARY+=("PASS  demo sites seeded"); else SUMMARY+=("FAIL  demo sites missing"); fi

section "9. SAFETY"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
if [ -z "$tracked_env" ]; then SUMMARY+=("PASS  no .env tracked"); else SUMMARY+=("FAIL  .env tracked: $tracked_env"); fi
if git ls-files | grep -q 'src/generated'; then SUMMARY+=("FAIL  generated Prisma client is tracked"); else SUMMARY+=("PASS  generated client not tracked"); fi
grep -n 'workflow_dispatch\|test:int\|db:drift' .github/workflows/ci.yml
if grep -q 'test:int' .github/workflows/ci.yml && grep -q 'workflow_dispatch' .github/workflows/ci.yml; then
  SUMMARY+=("PASS  CI runs DB checks"); else SUMMARY+=("FAIL  CI missing DB checks or workflow_dispatch"); fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
