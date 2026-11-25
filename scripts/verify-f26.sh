#!/usr/bin/env bash
# =============================================================================
# F26 verification (guides of the record screens; decision 49), run by the HUMAN from the repo
# root AFTER `bash apply-f26.sh` (F25 closed):
#   bash scripts/verify-f26.sh 2>&1 | tee verify-f26.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). The browser flows (onboarding.spec.ts and every other Playwright
# spec with the guides dismissed) run in the CI job `e2e`.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
E2E=apps/e2e
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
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

LIB=$WEB/src/lib/onboarding
ADM=$WEB/src/app/\(admin\)/admin
SHR=packages/shared/src

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base docs(f25) (F25 closed), F26 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(f25)" && [ -f docs/modules/f26-record-guides.md ] && ! git ls-files --error-unmatch docs/modules/f26-record-guides.md >/dev/null 2>&1'
fi

if want 2; then
section "2. F26 FILES AND DOCS"
for f in $LIB/guides-records.ts $LIB/tour-runner.ts docs/modules/f26-record-guides.md scripts/verify-f26.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-f26(-fix[0-9]+)?\.sh|verify-f26\.log|f26(-fix[0-9]+)?\.patch|security-audit-F26\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(packages/shared/src/onboarding(\.spec)?\.ts|apps/web/src/lib/onboarding/(guides|guides-records|guides\.spec|tour-runner|onboarding-api\.spec)\.ts|apps/web/src/app/globals\.css|apps/web/src/app/\(admin\)/admin/(alumnos|apoderados|grupos)/ficha/[a-z-]+\.tsx|apps/web/src/components/people/account-panel\.tsx|apps/e2e/tests/onboarding\.spec\.ts|scripts/verify-f26\.sh|docs/(ARQUITECTURA\.md|modules/f26-record-guides\.md))$' | grep -v '^$' || true)"
pass_if "only the catalog, the record guides, the three record screens (anchors), the scroll fix, tests, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.41 (F26 note, roadmap row, decision 49; v2.40 kept)" 'grep -q "Versión 2.41" docs/ARQUITECTURA.md && grep -q "Cambios v2.41 (F26)" docs/ARQUITECTURA.md && grep -q "Cambios v2.40 (F25)" docs/ARQUITECTURA.md && grep -q "Implementado en F26" docs/ARQUITECTURA.md && grep -q "^49\. \*\*Guías de las fichas" docs/ARQUITECTURA.md'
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
for pair in "@alq/api:215" "@alq/shared:209" "@alq/web:811" "@alq/email:16" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: guides.spec.ts (anchors + routes) and shared onboarding.spec.ts ran" 'nocolor "$TMP/unit.out" | grep -q "guides.spec.ts" && nocolor "$TMP/unit.out" | grep -q "onboarding.spec.ts"'
step "build (root)"            pnpm build
step "e2e typecheck"           pnpm --filter @alq/e2e typecheck
fi

if want 4; then
section "4. STATIC CHECKS"
pass_if "three record keys in the shared catalog, staff only, version 1" '[ "$(grep -cE "^  .admin\.(student|guardian|group)-record.: \{ version: 1, roles: STAFF, kind: .guide. \}," $SHR/onboarding.ts)" = 3 ]'
pass_if "guides registered with their record routes" 'grep -q "RECORD_GUIDES" $LIB/guides.ts && grep -q "/admin/alumnos/ficha" $LIB/guides-records.ts && grep -q "/admin/apoderados/ficha" $LIB/guides-records.ts && grep -q "/admin/grupos/ficha" $LIB/guides-records.ts'
pass_if "markup only in the record screens (data-tour added, nothing removed)" '[ -z "$(git diff HEAD -- "apps/web/src/app/(admin)/admin/alumnos/ficha" "apps/web/src/app/(admin)/admin/apoderados/ficha" "apps/web/src/app/(admin)/admin/grupos/ficha" apps/web/src/components/people/account-panel.tsx | grep -E "^[-+][^-+]" | grep -vE "data-tour=|className=|aria-labelledby=|^[-+] *(<section|<div|>)$|^[-+] *<(section|div) " || true)" ]'
pass_if "no API, database or dependency changes" 'git diff --quiet HEAD -- apps/api packages/database package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json'
pass_if "Playwright covers the three records" 'grep -q "fichas (F26)" $E2E/tests/onboarding.spec.ts && grep -q "Ficha del grupo" $E2E/tests/onboarding.spec.ts'
pass_if "targets under the sticky top bar are revealed first (pinned elements never scrolled)" 'grep -q "onHighlightStarted" $LIB/tour-runner.ts && grep -q "if (pinned(element)) return false" $LIB/tour-runner.ts && grep -q "scroll-margin-top" $WEB/src/app/globals.css'
pass_if "guide texts never as HTML" '! grep -nE "innerHTML|dangerouslySetInnerHTML" $LIB/guides-records.ts'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
