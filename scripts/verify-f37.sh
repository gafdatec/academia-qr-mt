#!/usr/bin/env bash
# =============================================================================
# F37 verification (site and "Mi plan" with prices WITH IGV; decision 73), run by the HUMAN from
# the repo root AFTER applying F37:
#   bash scripts/verify-f37.sh 2>&1 | tee verify-f37.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Needs B36.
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
SITE=apps/site/src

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
LABEL="B36 closed in HEAD (PRICES_INCLUDE_IGV = true)"; check bash -c "git show HEAD:packages/shared/src/subscription.ts | grep -q '^export const PRICES_INCLUDE_IGV = true;'"
LABEL="exists: module doc"; check test -s docs/modules/f37-prices-with-igv.md
LABEL="site: tax line under the plans"; check bash -c "grep -q 'PRICING.taxLead' $SITE/components/Pricing.tsx && grep -q 'Precios finales con IGV incluido' $SITE/lib/plans.ts && grep -q '.pricing-tax' $SITE/app/closing.css"
LABEL="registro: plan options through planOptionLabel"; check bash -c "grep -q 'planOptionLabel(p, ' $SITE/components/signup/StartSection.tsx"
LABEL="founders: from the signed offer only, real counter, GSAP with reduced motion"; check bash -c "grep -q 'const offer = live.offer;' $SITE/components/Pricing.tsx && grep -q 'foundersSlotsText(offer)' $SITE/components/Pricing.tsx && grep -q 'mm.add(MOTION_OK' $SITE/components/Pricing.tsx && grep -q 'founderPriceOf(live.offer, p)' $SITE/components/signup/StartSection.tsx && ! grep -nE 'Quedan [0-9]|slots: *[0-9]|remaining: *[0-9]' $SITE/components/*.tsx"
LABEL="FAQ about IGV"; check grep -q '¿Los precios incluyen IGV?' $SITE/content/site.ts
LABEL="Mi plan note"; check grep -q 'Precios finales con IGV incluido; la boleta o factura de Gafda' "$PLAN/plan-details.tsx"
LABEL="no price written in the screens (amounts from the catalog)"; check bash -c "! grep -nE 'S/ ?(69|89|119|149|179|229|690|890|1 ?190|1 ?490|1 ?790|2 ?290)\\b' $SITE/components/*.tsx $SITE/components/signup/*.tsx '$PLAN'/*.tsx $SITE/content/site.ts | grep -v spec"
LABEL="no hex colors added to Mi plan"; check bash -c "! grep -nE '#[0-9a-fA-F]{6}\\b' '$PLAN'/plan-details.tsx"
LABEL="ARQUITECTURA v2.65 + roadmap F37; README lists f37"; check bash -c "grep -q 'Versión 2.65' docs/ARQUITECTURA.md && grep -q 'Cambios v2.65 (F37)' docs/ARQUITECTURA.md && grep -q '^| \\*\\*F37\\*\\* |' docs/ARQUITECTURA.md && grep -q 'f37-prices-with-igv.md' docs/modules/README.md"
LABEL="no API, shared, database, email or dependency changes"; check git diff --quiet HEAD -- apps/api packages functions scripts/deploy turbo.json pnpm-workspace.yaml biome.json package.json pnpm-lock.yaml apps/web/package.json apps/site/package.json
allowed='^(apps/site/src/(components/Pricing\.tsx|components/signup/StartSection\.tsx|content/site\.ts|lib/(plans|founders)(\.spec)?\.ts|app/closing\.css)|apps/web/src/app/\(admin\)/admin/mi-plan/(plan-details|my-plan-screen\.spec)\.tsx|docs/ARQUITECTURA\.md|docs/modules/README\.md|docs/modules/f37-prices-with-igv\.md|scripts/verify-f37\.sh|f37(-fix[0-9]+)?\.patch|apply-f37(-fix[0-9]+)?\.sh|verify-f37\.log|security-audit-f37\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F37 files changed" || add_fail "only F37 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests + static site)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "site: plans and seo specs" "pnpm --filter @alq/site exec vitest run src/lib/plans.spec.ts src/lib/founders.spec.ts src/lib/seo.spec.ts"
run_cmd "web: Mi plan specs" "pnpm --filter @alq/web exec vitest run 'src/app/(admin)/admin/mi-plan'"
run_cmd "site: static build" "pnpm --filter @alq/site build"
LABEL="built page: tax line, regular 89/149/229, FAQ and JSON-LD with IGV"; check bash -c "f=apps/site/out/index.html; grep -q 'Precios finales con IGV incluido' \$f && grep -q '¿Los precios incluyen IGV?' \$f && grep -q '\"valueAddedTaxIncluded\":true' \$f && grep -q '\"price\":\"89.00\"' \$f"
fi

# ---------------------------------------------------------------------------
if want 3; then
section "3. DEFINITION OF DONE (clean state, root)"
run_cmd "clean build artifacts" "rm -rf apps/*/.next apps/*/dist apps/site/out packages/*/dist .turbo apps/*/.turbo packages/*/.turbo && echo cleaned"
run_cmd "pnpm install --frozen-lockfile" "pnpm install --frozen-lockfile"
run_cmd "lint (root)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
set +e; pnpm test >"$TMP/test.out" 2>&1; code=$?; set -e
tail -n 40 "$TMP/test.out"; record "test (root)" "$code"
w="$(nocolor <"$TMP/test.out" | grep -E 'web:test:.*Tests +[0-9]+ passed' | tail -1 || true)"
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 861 ] && add_pass "web: 861+ tests ($w)" || add_fail "web: 861+ tests" "$w"
st="$(nocolor <"$TMP/test.out" | grep -E 'site:test:.*Tests +[0-9]+ passed' | tail -1 || true)"
[[ "$st" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 104 ] && add_pass "site: 104+ tests ($st)" || add_fail "site: 104+ tests" "$st"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
