#!/usr/bin/env bash
# =============================================================================
# B22 verification (plan "Multisede" renamed to "Ilimitado", decision 46), run by the HUMAN from the repo root
# AFTER `bash apply-b22.sh`:
#   bash scripts/verify-b22.sh 2>&1 | tee verify-b22.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile) and runs the api e2e suite on the TEST database.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
EML=packages/email
DBP=packages/database
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5} "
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
pass_if "base docs(b21) (B21 closed), B22 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(b21)" && [ -f docs/modules/b22-plan-rename.md ] && ! git ls-files --error-unmatch docs/modules/b22-plan-rename.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B22 FILES AND DOCS"
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b22(-fix[0-9]+)?\.sh|verify-b22\.log|b22(-fix[0-9]+)?\.patch|security-audit-B22\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(packages/shared/src/(subscription\.ts|plan-names\.spec\.ts)|apps/api/src/modules/subscription/subscription-notices\.ts|apps/api/test/b17-subscription\.e2e-spec\.ts|apps/web/src/app/\(admin\)/admin/mi-plan/my-plan-screen\.spec\.tsx|scripts/verify-b22\.sh|docs/(ARQUITECTURA\.md|modules/b22-plan-rename\.md))$' | grep -v '^$' || true)"
pass_if "only the catalog name, one notice, tests, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "catalog: MULTISITE is named Ilimitado" 'grep -q "name: .Ilimitado." packages/shared/src/subscription.ts && ! grep -q "Multisede" packages/shared/src/subscription.ts'
left="$(grep -rnI "Multisede" apps packages scripts --include='*.ts' --include='*.tsx' --include='*.mjs' --include='*.js' --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next --exclude-dir=generated || true)"
pass_if "no \"Multisede\" left in code or tests" '[ -z "$left" ]' "$left"
pass_if "ARQUITECTURA v2.38 (B22 note, roadmap row, decision 46, 34 points to 46; v2.37 kept)" 'grep -q "Versión 2.38" docs/ARQUITECTURA.md && grep -q "Cambios v2.38 (B22)" docs/ARQUITECTURA.md && grep -q "Cambios v2.37 (B21)" docs/ARQUITECTURA.md && grep -q "Implementado en B22" docs/ARQUITECTURA.md && grep -q "^46\. \*\*Plan Ilimitado" docs/ARQUITECTURA.md && grep -q "desde B22 se llama Ilimitado" docs/ARQUITECTURA.md'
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
for pair in "@alq/api:207" "@alq/shared:203" "@alq/web:786" "@alq/email:16" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: plan-names.spec.ts and my-plan-screen.spec.tsx ran" 'nocolor "$TMP/unit.out" | grep -q "plan-names.spec.ts" && nocolor "$TMP/unit.out" | grep -q "my-plan-screen.spec.tsx"'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. API E2E (docker up, TEST database + Redis)"
step "docker compose up (--wait healthy)" pnpm db:up
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 312; then SUMMARY+=("PASS  api e2e all passed, >= 312 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 312, all passed)"); fi
pass_if "e2e ran b17-subscription and b17-license" 'nocolor "$TMP/out" | grep -q "b17-subscription.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b17-license.e2e-spec.ts"'
fi

if want 5; then
section "5. STATIC SAFETY CHECKS"
pass_if "plan code MULTISITE untouched (schema, migrations, license scripts, legal render)" 'git diff --quiet HEAD -- packages/database/prisma scripts/license packages/shared/src/license.ts packages/shared/src/legal'
pass_if "legal templates unchanged (frozen hashes in versions.spec.ts still valid)" 'git diff --quiet HEAD -- packages/shared/src/legal/terms.ts packages/shared/src/legal/versions.ts packages/shared/src/legal/versions.spec.ts'
pass_if "prices and limits unchanged" '[ "$(git diff HEAD -- packages/shared/src/subscription.ts | grep -E "^[-+] " | grep -cE "Price|studentLimit|IGV|ANNUAL")" = 0 ]'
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
