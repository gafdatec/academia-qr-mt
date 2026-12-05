#!/usr/bin/env bash
# =============================================================================
# F36 verification ("Mi plan": licenses at the top, billing summary, documents grouped by type),
# run by the HUMAN from the repo root AFTER applying F36:
#   bash scripts/verify-f36.sh 2>&1 | tee verify-f36.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Needs F35.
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
PLAN="$WEB/src/app/(admin)/admin/mi-plan"
SUB=$WEB/src/lib/subscription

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
LABEL="exists: legal-card, license-history, legal-groups + spec, module doc"; check bash -c "test -s '$PLAN/legal-card.tsx' && test -s '$PLAN/license-history.tsx' && test -s $SUB/legal-groups.ts && test -s $SUB/legal-groups.spec.ts && test -s docs/modules/f36-my-plan.md"
LABEL="LicenseHistory and LegalCard moved out (not defined twice)"; check bash -c "! grep -q 'export function LicenseHistory' '$PLAN/plan-details.tsx' && ! grep -q 'export function LegalCard' '$PLAN/contract-cards.tsx'"
LABEL="licenses right under the status, before the catalog"; check bash -c "f='$PLAN/my-plan-screen.tsx'; a=\$(grep -n '<LicenseHistory' \"\$f\" | cut -d: -f1); b=\$(grep -n '<PlanCatalog' \"\$f\" | cut -d: -f1); s=\$(grep -n '<PlanStatusCard' \"\$f\" | cut -d: -f1); [ -n \"\$a\" ] && [ \"\$s\" -lt \"\$a\" ] && [ \"\$a\" -lt \"\$b\" ]"
LABEL="licenses: last 3 + 'Ver todas (n)' with aria-expanded/aria-controls"; check bash -c "f='$PLAN/license-history.tsx'; grep -q 'export const RECENT_LICENSES = 3' \"\$f\" && grep -q 'Ver todas (' \"\$f\" && grep -q 'aria-expanded={all}' \"\$f\" && grep -q 'aria-controls={listId}' \"\$f\""
LABEL="billing: summary + hidden rest with aria-expanded/aria-controls"; check bash -c "f='$PLAN/contract-cards.tsx'; grep -q 'hidden={!more}' \"\$f\" && grep -q 'aria-expanded={more}' \"\$f\" && grep -q 'aria-controls={moreId}' \"\$f\" && grep -q 'Ver todos los datos' \"\$f\""
LABEL="documents: grouped with groupAcceptances, version badge, Historial (n)"; check bash -c "f='$PLAN/legal-card.tsx'; grep -q 'groupAcceptances(acceptances)' \"\$f\" && grep -q 'Historial ({history.length})' \"\$f\" && grep -q \"pending ? 'aceptada' : 'vigente'\" \"\$f\" && grep -q 'LEGAL_DOCUMENT_IDS' $SUB/legal-groups.ts"
LABEL="every copy link has its own accessible name"; check bash -c "[ \$(grep -c 'label={\`Ver copia de' '$PLAN/legal-card.tsx') -eq 2 ]"
LABEL="tour anchors plan-licenses, plan-billing, plan-legal exist and are in the guide"; check bash -c "for t in plan-licenses plan-billing plan-legal; do grep -rq \"data-tour=\\\"\$t\\\"\" '$PLAN' && grep -q \"target: '\$t'\" $WEB/src/lib/onboarding/guides-operation.ts || exit 1; done"
LABEL="guide version unchanged (admin.my-plan v1)"; check grep -qF "'admin.my-plan': { version: 1," packages/shared/src/onboarding.ts
LABEL="no hex colors in Mi plan"; check bash -c "! grep -nE '#[0-9a-fA-F]{6}\\b' '$PLAN'/*.tsx $SUB/legal-groups.ts"
LABEL="files under 300 lines"; check bash -c "for f in '$PLAN'/*.tsx $SUB/legal-groups.ts; do case \"\$f\" in *.spec.tsx) continue;; esac; [ \$(wc -l <\"\$f\") -lt 300 ] || exit 1; done"
LABEL="e2e my-plan: licenses before plans"; check grep -q 'Licencias activadas' apps/e2e/tests/my-plan.spec.ts
LABEL="ARQUITECTURA v2.63 + decision 72 + roadmap F36"; check bash -c "grep -q 'Versión 2.63' docs/ARQUITECTURA.md && grep -q 'Cambios v2.63 (F36)' docs/ARQUITECTURA.md && grep -q '^72\. \*\*Mi plan' docs/ARQUITECTURA.md && grep -q '^| \*\*F36\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md rule + modules README lists f36"; check bash -c "grep -q 'My plan (F36)' AGENTS.md && grep -q 'f36-my-plan.md' docs/modules/README.md"
LABEL="no API, shared, database, email, site or dependency changes"; check git diff --quiet HEAD -- apps/api apps/site packages functions scripts/deploy turbo.json pnpm-workspace.yaml biome.json package.json pnpm-lock.yaml apps/web/package.json
allowed='^(AGENTS\.md|apps/web/src/app/\(admin\)/admin/mi-plan/(my-plan-screen(\.spec)?|contract-cards|plan-details|legal-card|license-history)\.tsx|apps/web/src/lib/subscription/legal-groups(\.spec)?\.ts|apps/web/src/lib/onboarding/guides-operation\.ts|apps/e2e/tests/my-plan\.spec\.ts|docs/ARQUITECTURA\.md|docs/modules/README\.md|docs/modules/f36-my-plan\.md|scripts/verify-f36\.sh|f36(-fix[0-9]+)?\.patch|apply-f36(-fix[0-9]+)?\.sh|verify-f36\.log|security-audit-f36\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F36 files changed" || add_fail "only F36 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests of Mi plan)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "web: Mi plan, subscription helpers and onboarding specs" "pnpm --filter @alq/web exec vitest run 'src/app/(admin)/admin/mi-plan' src/lib/subscription src/lib/onboarding"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 55 ] && add_pass "web: 55+ Mi plan tests ($line)" || add_fail "web: 55+ Mi plan tests" "$line"
run_cmd "e2e: specs typecheck" "pnpm --filter @alq/e2e exec tsc --noEmit && echo typecheck ok"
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
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 860 ] && add_pass "web: 860+ tests ($w)" || add_fail "web: 860+ tests" "$w"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
