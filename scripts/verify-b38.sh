#!/usr/bin/env bash
# =============================================================================
# B38 verification (multitenant base, ADR-0001), run by the HUMAN from the ROOT of
# ~/projects/academia-qr-mt AFTER `bash apply-b38.sh`:
#   bash scripts/verify-b38.sh 2>&1 | tee ~/entregables/academia-qr-mt/verify-b38.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), migrates the DEVELOPMENT database of THIS repo (Compose project
# academia-qr-mt, port 5435: never the academia-qr containers), rebuilds the TEST database
# (test:int) and runs the whole api e2e suite on it. Never calls the network (except
# pnpm install / audit).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7} "
MIG=20261216000000_b38_multitenant_base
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

if want 1; then
section "1. ENVIRONMENT (repo academia-qr-mt)"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git remote -v; echo; git log --oneline -3; echo; git status --short | head -n 80
pass_if "origin = academia-qr-mt" '[ "$(git remote get-url origin)" = "https://github.com/gafdatec/academia-qr-mt.git" ]'
pass_if "upstream = academia-qr with push disabled" '[ "$(git remote get-url upstream)" = "https://github.com/gafdatec/academia-qr.git" ] && [ "$(git remote get-url --push upstream)" = "DISABLED-academia-qr-is-fetch-only" ]'
pass_if "B37 closed in HEAD, B38 applied on top and not committed" 'git cat-file -e HEAD:docs/modules/b37-whatsapp-reminders.md && [ -f docs/modules/b38-multitenant-base.md ] && ! git ls-files --error-unmatch docs/modules/b38-multitenant-base.md >/dev/null 2>&1'
pass_if "local env: Compose project academia-qr-mt, Postgres 5435, Redis 6382" '[ "$(env_value COMPOSE_PROJECT_NAME .env)" = academia-qr-mt ] && [ "$(env_value POSTGRES_PORT .env)" = 5435 ] && [ "$(env_value REDIS_PORT .env)" = 6382 ] && grep -q "@localhost:5435/" $DBP/.env && grep -q "@localhost:5435/" $API/.env && grep -q "@localhost:6382" $API/.env && ! grep -qE "localhost:(5433|6380)" $DBP/.env $API/.env'
fi

if want 2; then
section "2. B38 FILES AND STATIC CHECKS"
for f in docs/adr/0001-multitenant.md docs/modules/b38-multitenant-base.md $DBP/prisma/migrations/$MIG/migration.sql \
         $DBP/src/academy.ts $DBP/test/tenant-schema.int.spec.ts scripts/verify-b38.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
M=$DBP/prisma/migrations/$MIG/migration.sql
pass_if "migration: academies + RLS, alq_current_academy, tenant guard on 35 tables, per-academy rows trigger" 'grep -q "ALTER TABLE public.academies ENABLE ROW LEVEL SECURITY;" $M && grep -q "FUNCTION public.alq_current_academy()" $M && [ "$(grep -c "^CREATE TRIGGER alq_tenant_guard " $M)" = 35 ] && grep -q "CREATE TRIGGER academies_create_rows" $M && [ "$(grep -c "_academy_id_fkey\" FOREIGN KEY" $M)" = 35 ]'
SP="$(grep -cF "SET search_path = ''" "$M")"
pass_if "security definer functions pin search_path" '[ "$(grep -c "^  SECURITY DEFINER$" $M)" = 3 ] && [ "$SP" = 3 ]'
pass_if "no applied migration edited" 'git diff --quiet HEAD -- $DBP/prisma/migrations'
pass_if "schema: no singleton id = 1 left except plan_catalog_state" '[ "$(grep -c "@id @default(1)" $DBP/prisma/schema.prisma)" = 1 ] && [ "$(grep -c "dbgenerated(\"alq_current_academy()\")" $DBP/prisma/schema.prisma)" = 35 ]'
pass_if "api: no where id 1 except the global plan catalog" '[ -z "$(grep -rn "id: 1\b" $API/src --include=*.ts | grep -v "\.spec\.ts" | grep -v "plan-catalog.service.ts")" ]'
pass_if "compose project name comes from the env" 'grep -q "^name: \${COMPOSE_PROJECT_NAME:-academia-qr}$" docker/docker-compose.yml'
pass_if "AGENTS has the multitenant rules" 'grep -q "## Multitenant (repo \`academia-qr-mt\`, ADR-0001)" AGENTS.md'
allowed='^(AGENTS\.md|docker/docker-compose\.yml|docs/adr/0001-multitenant\.md|docs/modules/b38-multitenant-base\.md|scripts/verify-b38\.sh|packages/database/prisma/(schema\.prisma|migrations/20261216000000_b38_multitenant_base/migration\.sql|demo/snapshot\.ts|seed/run\.ts|seed/showcase/catalog\.ts)|packages/database/src/(academy|index)\.ts|packages/database/test/(tenant-schema|b17-checks|b37-checks|demo-reset|seed)\.int\.spec\.ts|apps/api/src/modules/(attendance/(manual-attendance|scan)\.service|billing/payments\.service|imports/imports\.service|offline-sync/sync\.service|subscription/(academy-profile|legal-documents|subscription)\.service|whatsapp-reminders/whatsapp-settings\.service)\.ts|apps/api/test/(b18-legal-versions|b37-whatsapp-reminders)\.e2e-spec\.ts)$'
outside="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
pass_if "only B38 files changed" '[ -z "$outside" ]' "$(echo "$outside" | tr '\n' ' ')"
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
for pair in "@alq/api:266" "@alq/shared:279" "@alq/web:915" "@alq/database:15"; do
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
section "4. DOCKER + DEV DATABASE of academia-qr-mt (B38 migration on existing data)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "containers belong to the Compose project academia-qr-mt" '[ -n "$(docker ps --filter label=com.docker.compose.project=academia-qr-mt --format "{{.Names}}" | head -1)" ]'
before="$(dev_sql "SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM payments)::int AS payments, (SELECT count(*) FROM audit_logs)::int AS audits" 2>&1)"
echo "before: $before"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or already had $MIG" '! grep -qiE "error|failed" "$TMP/out"'
after="$(dev_sql "SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM students)::int AS students, (SELECT count(*) FROM payments)::int AS payments, (SELECT count(*) FROM audit_logs)::int AS audits" 2>&1)"
echo "after:  $after"
pass_if "existing rows kept (users, students, payments, audit_logs)" '[ "$before" = "$after" ] && [[ $after == \[\{* ]]' "before=$before after=$after"
own="$(dev_sql "SELECT (SELECT count(*) FROM academies)::int AS academies, (SELECT count(*) FROM users WHERE academy_id <> alq_current_academy())::int AS foreign_users, (SELECT count(*) FROM subscription_state)::int AS states, (SELECT count(*) FROM whatsapp_settings)::int AS whatsapp" 2>&1)"
echo "academy: $own"
pass_if "one academy owns every row; per-academy rows present" '[ "$own" = "[{\"academies\":1,\"foreign_users\":0,\"states\":1,\"whatsapp\":1}]" ]' "$own"
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database, rebuilt)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 92; then SUMMARY+=("PASS  test:int all passed, >= 92 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 92, all passed)"); fi
pass_if "int ran the schema guard and tenant rules" 'nocolor "$TMP/out" | grep -q "tenant-schema.int.spec.ts"'
fi

if want 6; then
section "6. API E2E (whole suite on the TEST database)"
step "api test:e2e"            env DATABASE_URL="$TEST_DB_URL" DIRECT_URL="$TEST_DB_URL" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 353; then SUMMARY+=("PASS  api e2e all passed, >= 353 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 353, all passed)"); fi
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "no dependency changes (lockfile untouched)" 'git diff --quiet HEAD -- pnpm-lock.yaml pnpm-workspace.yaml package.json apps/*/package.json packages/*/package.json'
pass_if "no eval / new Function / dangerouslySetInnerHTML / secrets in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-b38\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -nE "^\+?.*(eval\(|new Function|dangerouslySetInnerHTML)" && ! { git diff HEAD; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-b38\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|re_[A-Za-z0-9]{20,}"'
pass_if "raw SQL only with Prisma tagged templates (no \$queryRawUnsafe in B38 code)" '! grep -n "queryRawUnsafe\|executeRawUnsafe" $DBP/src/academy.ts'
pass_if "dynamic SQL in the migration only through format(%I/%L)" '! grep -nE "EXECUTE [^f]" $DBP/prisma/migrations/$MIG/migration.sql | grep -v "EXECUTE FUNCTION"'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B38)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
