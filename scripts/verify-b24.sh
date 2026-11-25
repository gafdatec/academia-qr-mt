#!/usr/bin/env bash
# =============================================================================
# B24 verification (student limit of the free trial = Básico, decision 52), run by the HUMAN
# from the repo root AFTER `bash apply-b24.sh`:
#   bash scripts/verify-b24.sh 2>&1 | tee verify-b24.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), checks that the DEV database has no drift (B24 has no migration),
# rebuilds the TEST database (test:int) and runs the api e2e suite on it.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
MOD=apps/api/src/modules/subscription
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

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base docs(f28) (F28 closed), B24 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(f28)" && [ -f docs/modules/b24-trial-limit.md ] && ! git ls-files --error-unmatch docs/modules/b24-trial-limit.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B24 FILES AND DOCS"
for f in $MOD/trial-limit.spec.ts $API/test/b24-trial-limit.e2e-spec.ts docs/modules/b24-trial-limit.md scripts/verify-b24.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b24(-fix[0-9]+)?\.sh|verify-b24\.log|b24(-fix[0-9]+)?\.patch|security-audit-B24\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(packages/shared/src/subscription(\.spec)?\.ts|apps/api/src/modules/subscription/(subscription\.service|plan-limit\.service|subscription-notices|trial-limit\.spec)\.ts|apps/api/test/(b17-subscription\.e2e-spec|b24-trial-limit\.e2e-spec|support/subscription|support/create-test-app)\.ts|scripts/verify-b24\.sh|docs/(ARQUITECTURA\.md|modules/b24-trial-limit\.md))$' | grep -v '^$' || true)"
pass_if "only the shared rule, the subscription service, limit and notices, tests, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.44 (B24 note, roadmap row, decision 52; v2.43 kept)" 'grep -q "Versión 2.44" docs/ARQUITECTURA.md && grep -q "Cambios v2.44 (B24)" docs/ARQUITECTURA.md && grep -q "Cambios v2.43 (F28)" docs/ARQUITECTURA.md && grep -q "Implementado en B24" docs/ARQUITECTURA.md && grep -q "^52\. \*\*Tope de la prueba gratis" docs/ARQUITECTURA.md'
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
for pair in "@alq/api:226" "@alq/shared:211" "@alq/web:811" "@alq/email:16" "@alq/site:13"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: trial-limit.spec.ts and subscription.spec.ts ran" 'nocolor "$TMP/unit.out" | grep -q "trial-limit.spec.ts" && nocolor "$TMP/unit.out" | grep -q "subscription.spec.ts"'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (no migration in B24: no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy: nothing new to apply (or the earlier ones)" '! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION + API E2E (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 70; then SUMMARY+=("PASS  test:int all passed, >= 70 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 70, all passed)"); fi
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 321; then SUMMARY+=("PASS  api e2e all passed, >= 321 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 321, all passed)"); fi
pass_if "e2e ran b24-trial-limit, b17-subscription and b15-imports" 'nocolor "$TMP/out" | grep -q "b24-trial-limit.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b17-subscription.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b15-imports.e2e-spec.ts"'
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
pass_if "trial limit derived from the catalog (BASIC), no hard-coded 80" 'grep -q "TRIAL_PLAN: SubscriptionPlan = .BASIC." $SHR/src/subscription.ts && grep -q "planEntry(TRIAL_PLAN).studentLimit" $SHR/src/subscription.ts && ! grep -nE "TRIAL_STUDENT_LIMIT[^=]*= *80" $SHR/src/subscription.ts'
pass_if "currentLimit goes through limitFor (license first, then trial)" 'grep -q "return this.limitFor(await this.licenseIn(db))" $MOD/subscription.service.ts && grep -q "const limit = this.limitFor(snap.license)" $MOD/subscription.service.ts'
pass_if "assertRoom keeps the advisory lock before counting" 'grep -q "pg_advisory_xact_lock(hashtext(\${PLAN_LIMIT_LOCK}))" $MOD/plan-limit.service.ts'
pass_if "only the e2e doubles turn the trial limit off" '[ -z "$(grep -rln "trialStudentLimit(): number | null" apps/api/src | grep -v "subscription.service.ts" || true)" ]'
pass_if "no schema, migration, legal text, price or license changes" 'git diff --quiet HEAD -- packages/database packages/shared/src/legal packages/shared/src/license.ts scripts/license && [ "$(git diff HEAD -- $SHR/src/subscription.ts | grep -E "^[-+] " | grep -cE "Price|IGV|ANNUAL|studentLimit: ([0-9]+|null),")" = 0 ]'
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
