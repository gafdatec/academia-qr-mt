#!/usr/bin/env bash
# =============================================================================
# B29 verification (power off unpaid trials: scripts/deploy/trial-power.mjs + Terms 1.1 §4.5),
# run by the HUMAN from the repo root AFTER applying B29:
#   bash scripts/verify-b29.sh 2>&1 | tee verify-b29.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Never calls Railway: the script runs with an empty PATH (no `railway` binary) or --dry-run.
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
TP=scripts/deploy/trial-power.mjs
TL=scripts/deploy/trial-power-lib.mjs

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
for f in $TP $TL scripts/deploy/trial-power.test.mjs apps/api/src/infra/config/trial-power.spec.ts docs/modules/b29-trial-power-off.md; do
  LABEL="exists: $f"; check test -s "$f"
done
for f in $TP $TL; do
  n=$(wc -l <"$f"); [ "$n" -lt 300 ] && add_pass "$f < 300 lines ($n)" || add_fail "$f < 300 lines" "$n"
done
LABEL="shared: unpaidTrialPowerOffDate"; check grep -q 'export function unpaidTrialPowerOffDate' packages/shared/src/subscription.ts
LABEL="terms 1.1 §4.5 says the platform is powered off and restored"; check bash -c "grep -q 'apaga la Plataforma de la Academia, de modo que ni el personal ni las familias pueden ingresar' packages/shared/src/legal/v1-1.ts && grep -q 'Gafda vuelve a encender la Plataforma' packages/shared/src/legal/v1-1.ts"
LABEL="only terms@1.1 hash changed (1.0 frozen, dpa/privacy untouched)"; check bash -c "[ \"\$(git diff HEAD -- packages/shared/src/legal/versions.spec.ts | grep -cE '^[-+] +.(terms|dpa|privacy)@')\" = 2 ] && git diff HEAD -- packages/shared/src/legal/versions.spec.ts | grep -qE '^\+ +.terms@1\.1'"
LABEL="legal 1.0 templates untouched"; check git diff --quiet HEAD -- packages/shared/src/legal/terms.ts packages/shared/src/legal/dpa.ts packages/shared/src/legal/privacy.ts packages/shared/src/legal/versions.ts
LABEL="runbook §14 + agenda + railway costs"; check bash -c "grep -q '^## 14. Apagar una prueba no pagada' docs/deploy/primera-instalacion.md && grep -q 'día 8 apagar si no pagó' docs/deploy/primera-instalacion.md && grep -q 'trial-power.mjs off' docs/deploy/railway.md"
LABEL="ARQUITECTURA v2.53 + decision 62 + roadmap B29"; check bash -c "grep -q 'Versión 2.53' docs/ARQUITECTURA.md && grep -q 'Cambios v2.53 (B29)' docs/ARQUITECTURA.md && grep -q '^62\. \*\*Apagar las pruebas no pagadas' docs/ARQUITECTURA.md && grep -q '^| \*\*B29\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md + modules README mention B29"; check bash -c "grep -q 'trial-power.mjs' AGENTS.md && grep -q 'b29-trial-power-off.md' docs/modules/README.md"
LABEL="no web, site, database, email, dependency or lockfile changes"; check git diff --quiet HEAD -- apps/web apps/site apps/e2e functions packages/database packages/email package.json pnpm-lock.yaml turbo.json pnpm-workspace.yaml biome.json
allowed='^(scripts/deploy/trial-power(-lib)?\.mjs|scripts/deploy/trial-power\.test\.mjs|apps/api/src/infra/config/trial-power\.spec\.ts|packages/shared/src/subscription(\.spec)?\.ts|packages/shared/src/legal/(v1-1|legal\.spec|versions\.spec)\.ts|AGENTS\.md|docs/ARQUITECTURA\.md|docs/deploy/(primera-instalacion|railway)\.md|docs/modules/README\.md|docs/modules/b29-trial-power-off\.md|scripts/verify-b29\.sh|b29(-fix[0-9]+)?\.patch|apply-b29(-fix[0-9]+)?\.sh|verify-b29\.log|security-audit-b29\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only B29 files changed" || add_fail "only B29 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (script tests, dry run, shared and legal tests)"
run_cmd "trial-power.test.mjs (node --test)" "node --test scripts/deploy/trial-power.test.mjs"
grep -qE '^(# |ℹ )pass 7$' "$TMP/out" && add_pass "7 scenarios passed" || add_fail "7 scenarios passed" "$(grep -E '^(# |ℹ )(pass|fail)' "$TMP/out" | tr '\n' ' ')"
run_cmd "dry run (no railway in PATH)" "env PATH=/nonexistent $(command -v node) $TP off demo-x --trial-start 2020-01-01 --unpaid --dry-run"
LABEL="dry run: crons first, Postgres kept, deletion date"; check bash -c "grep -q 'railway down --service cron-billing --yes' '$TMP/out' && grep -q 'sin tocar: Postgres' '$TMP/out' && grep -q 'borrado el 2020-01-24' '$TMP/out'"
set +e; env PATH=/nonexistent "$(command -v node)" $TP off demo-x --trial-start 2999-01-01 --unpaid >"$TMP/early" 2>&1; c=$?; set -e
[ "$c" = 1 ] && grep -q 'la prueba sigue vigente' "$TMP/early" && add_pass "off refused during the trial (exit 1)" || add_fail "off refused during the trial" "exit $c"
set +e; env PATH=/nonexistent "$(command -v node)" $TP off demo-x --trial-start 2020-01-01 >"$TMP/nounpaid" 2>&1; c=$?; set -e
[ "$c" = 1 ] && grep -q -- '--unpaid' "$TMP/nounpaid" && add_pass "off refused without --unpaid (exit 1)" || add_fail "off refused without --unpaid" "exit $c"
run_cmd "build @alq/shared + @alq/email" "pnpm --filter @alq/shared build && pnpm --filter @alq/email build"
run_cmd "shared: subscription + legal specs" "pnpm --filter @alq/shared exec vitest run src/subscription.spec.ts src/legal"
run_cmd "api: trial-power.spec.ts + install-check.spec.ts" "pnpm --filter @alq/api exec vitest run src/infra/config/trial-power.spec.ts src/infra/config/install-check.spec.ts"
fi

# ---------------------------------------------------------------------------
if want 3; then
section "3. DEFINITION OF DONE (clean state, root)"
run_cmd "clean build artifacts" "rm -rf apps/*/.next apps/*/dist packages/*/dist .turbo apps/*/.turbo packages/*/.turbo && echo cleaned"
run_cmd "pnpm install --frozen-lockfile" "pnpm install --frozen-lockfile"
run_cmd "lint (root, includes scripts/deploy)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
set +e; pnpm test >"$TMP/test.out" 2>&1; code=$?; set -e
tail -n 40 "$TMP/test.out"; record "test (root)" "$code"
run_cmd "build (root)" "pnpm build"
fi

# ---------------------------------------------------------------------------
if want 4; then
section "4. SECURITY STATIC CHECKS"
LABEL="railway runs without a shell (execFile only)"; check bash -c "! grep -nE 'execSync\(|exec\(|spawn\(|shell: *true' $TP $TL"
LABEL="no command ever names Postgres or a volume/delete"; check bash -c "! grep -vE '^\s*(//|\*)' $TP $TL | grep -nE \"'(postgres|Postgres)'.*(down|redeploy)|volume|'delete'\""
LABEL="off requires --trial-start + --unpaid and the suspension day"; check bash -c "grep -q 'refuseOff' $TP && grep -q 'unpaidConfirmed' $TL && grep -q 'today < t.powerOffOn' $TL"
LABEL="CLI output never printed in full (first line, 160 chars)"; check bash -c "grep -qF '.split(' $TP && grep -qF '[0]' $TP && grep -qF '.slice(0, 160)' $TP"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
