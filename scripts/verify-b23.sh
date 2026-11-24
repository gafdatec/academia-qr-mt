#!/usr/bin/env bash
# =============================================================================
# B23 verification (in-app onboarding, backend; decision 47), run by the HUMAN from the repo root
# AFTER `bash apply-b23.sh`:
#   bash scripts/verify-b23.sh 2>&1 | tee verify-b23.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), applies the B23 migration to the DEV database, rebuilds the TEST
# database (test:int) and runs the api e2e suite on it.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6} "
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

vitest_ok() {
  local line re='Tests +([0-9]+) passed \(([0-9]+)\)'
  line="$(nocolor "$1" | grep -E '^ *Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
MOD=$API/src/modules/onboarding
MIG=$DBP/prisma/migrations/20261124000000_b23_onboarding/migration.sql

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base docs(b22) (B22 closed), B23 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(b22)" && [ -f docs/modules/b23-onboarding.md ] && ! git ls-files --error-unmatch docs/modules/b23-onboarding.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B23 FILES AND DOCS"
for f in $SHR/src/onboarding.ts $SHR/src/onboarding.spec.ts $MIG $DBP/test/b23-checks.int.spec.ts \
         $MOD/onboarding.controller.ts $MOD/onboarding.service.ts $MOD/onboarding-checklist.ts \
         $MOD/onboarding.module.ts $MOD/onboarding.service.spec.ts $API/test/b23-onboarding.e2e-spec.ts \
         docs/modules/b23-onboarding.md scripts/verify-b23.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b23(-fix[0-9]+)?\.sh|verify-b23\.log|b23(-fix[0-9]+)?\.patch|security-audit-B23\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(packages/shared/src/(index\.ts|onboarding(\.spec)?\.ts)|packages/database/(prisma/schema\.prisma|prisma/migrations/20261124000000_b23_onboarding/migration\.sql|test/b23-checks\.int\.spec\.ts)|apps/api/src/app\.module\.ts|apps/api/src/modules/onboarding/[a-z.-]+\.ts|apps/api/test/b23-onboarding\.e2e-spec\.ts|scripts/verify-b23\.sh|docs/(ARQUITECTURA\.md|modules/b23-onboarding\.md))$' | grep -v '^$' || true)"
pass_if "only the shared catalog, schema + migration, the onboarding module, tests, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.39 (B23 note, roadmap row, decision 47, API line; v2.38 kept)" 'grep -q "Versión 2.39" docs/ARQUITECTURA.md && grep -q "Cambios v2.39 (B23)" docs/ARQUITECTURA.md && grep -q "Cambios v2.38 (B22)" docs/ARQUITECTURA.md && grep -q "Implementado en B23" docs/ARQUITECTURA.md && grep -q "^47\. \*\*Onboarding dentro de la aplicación" docs/ARQUITECTURA.md && grep -q "Onboarding (B23): \`GET /onboarding/me\`" docs/ARQUITECTURA.md'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/landing/out apps/*/dist \
       packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:215" "@alq/shared:209" "@alq/web:786" "@alq/email:16" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in onboarding.spec.ts onboarding.service.spec.ts; do
  pass_if "unit: $f ran" 'nocolor "$TMP/unit.out" | grep -q "$f"'
done
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (B23 migration, then no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied b23_onboarding (or already up to date)" 'grep -qE "20261124000000_b23_onboarding|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
step "db:status"               pnpm --filter @alq/database db:status
fi

if want 5; then
section "5. DATABASE INTEGRATION + API E2E (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 70; then SUMMARY+=("PASS  test:int all passed, >= 70 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 70, all passed)"); fi
pass_if "test:int ran b23-checks and security" 'nocolor "$TMP/out" | grep -q "b23-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "security.int.spec.ts"'
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 317; then SUMMARY+=("PASS  api e2e all passed, >= 317 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 317, all passed)"); fi
pass_if "e2e ran b23-onboarding and rbac" 'nocolor "$TMP/out" | grep -q "b23-onboarding.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "rbac.e2e-spec.ts"'
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
pass_if "every onboarding route is @SelfService and writes are rate limited" '[ "$(grep -c "@SelfService()" $MOD/onboarding.controller.ts)" = 4 ] && [ "$(grep -c "@RateLimit(" $MOD/onboarding.controller.ts)" = 3 ]'
pass_if "the service reads and writes only the caller rows (ctx.userId)" '! grep -nE "userId: *(input|body|key|params)" $MOD/onboarding.service.ts && [ "$(grep -c "userId: ctx.userId" $MOD/onboarding.service.ts)" -ge 4 ]'
pass_if "role check before saving a guide (tourAllowed)" 'grep -q "if (!tourAllowed(ctx.role, key))" $MOD/onboarding.service.ts'
pass_if "key and body validated with the shared schemas" 'grep -q "schema: OnboardingTourParamSchema" $MOD/onboarding.controller.ts && grep -q "schema: OnboardingTourUpdateSchema" $MOD/onboarding.controller.ts && grep -q "\.strict()" $SHR/src/onboarding.ts'
pass_if "checklist: exists queries only (no counts, no names)" '! grep -nE "\.count\(|firstName|lastName|documentNumber" $MOD/onboarding-checklist.ts'
pass_if "migration: RLS on, CHECKs, no DELETE in the module" 'grep -q "ENABLE ROW LEVEL SECURITY" $MIG && grep -q "user_onboarding_tour_key_chk" $MIG && ! grep -nE "\.delete(Many)?\(" $MOD/*.ts'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
