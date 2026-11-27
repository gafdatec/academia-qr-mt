#!/usr/bin/env bash
# =============================================================================
# F33 verification (trial notices with the power-off and deletion dates), run by the HUMAN
# from the repo root AFTER applying F33:
#   bash scripts/verify-f33.sh 2>&1 | tee verify-f33.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Needs B29 (unpaidTrialPowerOffDate in @alq/shared).
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
WEB=apps/web

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
add_pass() { SUMMARY+=("PASS  $1"); }
add_fail() { SUMMARY+=("FAIL  $1${2:+ -> $2}"); }
check() { if "$@" >/dev/null 2>&1; then add_pass "$LABEL"; else add_fail "$LABEL"; fi; }
run_cmd() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  set +e; bash -c "$*" >"$TMP/out" 2>&1; local code=$?; set -e
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
}

nocolor() { sed 's/\x1b\[[0-9;]*m//g'; }
vitest_count() { printf '%s\n' "$1" | nocolor | grep -E 'Tests +[0-9]+ passed' | tail -1; }
# ---------------------------------------------------------------------------
if want 1; then
section "1. FILES AND STATIC CHECKS"
L=$WEB/src/lib/subscription/labels.ts
LABEL="exists: docs/modules/f33-trial-power-off-notice.md"; check test -s docs/modules/f33-trial-power-off-notice.md
LABEL="labels: trialTimelineText with the shared dates"; check bash -c "grep -q 'export function trialTimelineText' $L && grep -q 'unpaidTrialPowerOffDate(status.accessUntil)' $L && grep -q 'unpaidTrialDeletionDate(status.accessUntil)' $L"
LABEL="labels: warning in the last TRIAL_WARNING_DAYS (3)"; check bash -c "grep -q 'export const TRIAL_WARNING_DAYS = 3;' $L && grep -q \"tone: soon ? 'warning' : 'info'\" $L"
LABEL="TRIAL_END_TEXT says the system is powered off"; check grep -q 'al día siguiente el sistema se apaga' $L
LABEL="Mi plan renders the timeline"; check grep -q 'trialTimelineText(status) ?? TRIAL_END_TEXT' "$WEB/src/app/(admin)/admin/mi-plan/plan-status-card.tsx"
LABEL="suspended trial: powered off today, no promise about the family portal"; check grep -q 'Hoy se apaga el sistema: ni el personal ni las familias podrán ingresar' $WEB/src/components/subscription/subscription-gate.tsx
LABEL="site FAQ explains the power-off"; check bash -c "grep -q 'al día siguiente apagamos tu sistema' apps/site/src/content/site.ts && ! grep -q 'el acceso del personal se pausa' apps/site/src/content/site.ts"
LABEL="ARQUITECTURA v2.54 + decision 63 + roadmap F33"; check bash -c "grep -q 'Versión 2.54' docs/ARQUITECTURA.md && grep -q 'Cambios v2.54 (F33)' docs/ARQUITECTURA.md && grep -q '^63\. \*\*Avisar el apagado antes' docs/ARQUITECTURA.md && grep -q '^| \*\*F33\*\* |' docs/ARQUITECTURA.md"
LABEL="modules README lists f33"; check grep -q 'f33-trial-power-off-notice.md' docs/modules/README.md
LABEL="no API, shared, database, email, dependency or lockfile changes"; check git diff --quiet HEAD -- apps/api packages functions scripts/deploy package.json pnpm-lock.yaml turbo.json pnpm-workspace.yaml biome.json
allowed='^(apps/web/src/lib/subscription/(labels|subscription\.spec)\.ts|apps/web/src/components/subscription/subscription-gate(\.spec)?\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/(plan-status-card|my-plan-screen\.spec)\.tsx|apps/site/src/content/site(\.spec)?\.ts|docs/ARQUITECTURA\.md|docs/modules/README\.md|docs/modules/f33-trial-power-off-notice\.md|scripts/verify-f33\.sh|f33(-fix[0-9]+)?\.patch|apply-f33(-fix[0-9]+)?\.sh|verify-f33\.log|security-audit-f33\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F33 files changed" || add_fail "only F33 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests of the notices and the site FAQ)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "web: subscription specs" "pnpm --filter web exec vitest run src/lib/subscription src/components/subscription 'src/app/(admin)/admin/mi-plan'"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 44 ] && add_pass "web: 44+ subscription tests ($line)" || add_fail "web: 44+ subscription tests" "$line"
run_cmd "site: content spec" "pnpm --filter @alq/site exec vitest run src/content"
fi

# ---------------------------------------------------------------------------
if want 3; then
section "3. DEFINITION OF DONE (clean state, root)"
run_cmd "clean build artifacts" "rm -rf apps/*/.next apps/*/dist packages/*/dist .turbo apps/*/.turbo packages/*/.turbo && echo cleaned"
run_cmd "pnpm install --frozen-lockfile" "pnpm install --frozen-lockfile"
run_cmd "lint (root)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
set +e; pnpm test >"$TMP/test.out" 2>&1; code=$?; set -e
tail -n 40 "$TMP/test.out"; record "test (root)" "$code"
w="$(nocolor <"$TMP/test.out" | grep -E 'web:test:.*Tests +[0-9]+ passed' | tail -1 || true)"
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 825 ] && add_pass "web: 825+ tests ($w)" || add_fail "web: 825+ tests" "$w"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
