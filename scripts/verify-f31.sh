#!/usr/bin/env bash
# =============================================================================
# F31 verification (brand panel with floating GSAP cards on the account screens), run by the
# HUMAN from the repo root AFTER applying F31:
#   bash scripts/verify-f31.sh 2>&1 | tee verify-f31.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# The e2e spec (apps/e2e/tests/auth.spec.ts) runs in the CI job e2e.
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
for f in $WEB/src/components/brand/auth-showcase.tsx $WEB/src/components/brand/auth-showcase.spec.tsx \
  "$WEB/src/app/(auth)/layout.tsx" docs/modules/f31-login-panel.md \
  $WEB/public/login/entrada-720.webp $WEB/public/login/natacion-520.webp $WEB/public/login/karate-520.webp; do
  LABEL="exists: $f"; check test -s "$f"
done
for f in $WEB/public/login/*.webp; do
  n=$(wc -c <"$f"); [ "$n" -lt 153600 ] && add_pass "$f < 150 KB ($n)" || add_fail "$f < 150 KB" "$n"
done
n=$(wc -l <$WEB/src/components/brand/auth-showcase.tsx); [ "$n" -lt 300 ] && add_pass "auth-showcase.tsx < 300 lines ($n)" || add_fail "auth-showcase.tsx < 300 lines" "$n"
LABEL="layout: no club stripes, brand panel decorative"; check bash -c "! grep -q 'bg-stripes' '$WEB/src/app/(auth)/layout.tsx' && grep -q 'aria-hidden=\"true\"' '$WEB/src/app/(auth)/layout.tsx' && grep -q 'AuthShowcase' '$WEB/src/app/(auth)/layout.tsx'"
LABEL="no 'alianza' in the web source or public files (specs excluded)"; check bash -c "! grep -rniI --exclude='*.spec.ts' --exclude='*.spec.tsx' 'alianza' $WEB/src $WEB/public"
LABEL="showcase: GSAP only through lib/onboarding/gsap.ts"; check bash -c "grep -q \"from '@/lib/onboarding/gsap'\" $WEB/src/components/brand/auth-showcase.tsx && ! grep -qE \"from 'gsap'|from '@gsap/react'\" $WEB/src/components/brand/auth-showcase.tsx"
LABEL="showcase: matchMedia with reduced motion + desktop"; check grep -q "prefers-reduced-motion: no-preference" $WEB/src/components/brand/auth-showcase.tsx
LABEL="showcase: no prices or sales copy"; check bash -c "! grep -nE 'S/ ?[0-9]|IGV|prueba gratis|WA_|wa\.me' $WEB/src/components/brand/auth-showcase.tsx"
LABEL="showcase: images lazy and decorative"; check bash -c "grep -q 'loading=\"lazy\"' $WEB/src/components/brand/auth-showcase.tsx && grep -q 'alt=\"\"' $WEB/src/components/brand/auth-showcase.tsx"
LABEL="globals.css untouched (academy branches edit it)"; check git diff --quiet HEAD -- $WEB/src/app/globals.css
LABEL="ARQUITECTURA v2.50 + decision 59 + roadmap F31"; check bash -c "grep -q 'Versión 2.50' docs/ARQUITECTURA.md && grep -q 'Cambios v2.50 (F31)' docs/ARQUITECTURA.md && grep -q '^59\. \*\*Panel de la marca en el ingreso' docs/ARQUITECTURA.md && grep -q '^| \*\*F31\*\* |' docs/ARQUITECTURA.md"
LABEL="modules README lists f31-login-panel.md"; check grep -q 'f31-login-panel.md' docs/modules/README.md
LABEL="e2e spec for the panel"; check grep -q 'panel de la marca en el ingreso (F31)' apps/e2e/tests/auth.spec.ts
LABEL="no API, database, email, shared, dependency or lockfile changes"; check git diff --quiet HEAD -- apps/api apps/site packages package.json pnpm-lock.yaml turbo.json pnpm-workspace.yaml biome.json $WEB/package.json
allowed='^(apps/web/src/components/brand/auth-showcase(\.spec)?\.tsx|apps/web/src/app/\(auth\)/layout\.tsx|apps/web/src/app/\(auth\)/auth-layout\.spec\.tsx|apps/web/public/login/(entrada-720|natacion-520|karate-520)\.webp|apps/e2e/tests/auth\.spec\.ts|docs/ARQUITECTURA\.md|docs/modules/README\.md|docs/modules/f31-login-panel\.md|scripts/verify-f31\.sh|f31(-fix[0-9]+)?\.patch|apply-f31(-fix[0-9]+)?\.sh|verify-f31\.log|security-audit-f31\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F31 files changed" || add_fail "only F31 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests of the panel and the layout)"
run_cmd "web: auth-showcase + auth layout specs" "pnpm --filter web exec vitest run src/components/brand 'src/app/(auth)'"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 9 ] && add_pass "9+ tests passed ($line)" || add_fail "9+ tests passed" "$line"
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
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 823 ] && add_pass "web: 823+ tests ($w)" || add_fail "web: 823+ tests" "$w"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
