#!/usr/bin/env bash
# =============================================================================
# F25 verification (in-app onboarding screens: Driver.js + GSAP; decision 48), run by the HUMAN
# from the repo root AFTER `bash apply-f25.sh` (B23 closed):
#   bash scripts/verify-f25.sh 2>&1 | tee verify-f25.log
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

LIB=$WEB/src/lib/onboarding
CMP=$WEB/src/components/onboarding

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 80
pass_if "base docs(b23) (B23 closed), F25 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(b23)" && [ -f docs/modules/f25-onboarding-screens.md ] && ! git ls-files --error-unmatch docs/modules/f25-onboarding-screens.md >/dev/null 2>&1'
fi

if want 2; then
section "2. F25 FILES AND DOCS"
for f in $LIB/gsap.ts $LIB/motion.ts $LIB/guide-types.ts $LIB/guides.ts $LIB/guides-admin.ts \
         $LIB/guides-operation.ts $LIB/guides-portal.ts $LIB/checklist.ts $LIB/tour-steps.ts \
         $LIB/tour-runner.ts $LIB/onboarding-api.ts $LIB/guides.spec.ts $LIB/tour-steps.spec.ts \
         $LIB/onboarding-api.spec.ts $CMP/onboarding-provider.tsx $CMP/onboarding-layer.tsx \
         $CMP/welcome-dialog.tsx $CMP/guide-hint.tsx $CMP/help-menu.tsx $CMP/guides-dialog.tsx \
         $CMP/getting-started.tsx $CMP/onboarding.spec.tsx $E2E/tests/onboarding.spec.ts \
         docs/modules/f25-onboarding-screens.md scripts/verify-f25.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-f25(-fix[0-9]+)?\.sh|verify-f25\.log|f25(-fix[0-9]+)?\.patch|security-audit-F25\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/web/(package\.json|src/.+)|apps/e2e/(playwright\.config\.ts|src/global-setup\.ts|tests/onboarding\.spec\.ts)|pnpm-lock\.yaml|AGENTS\.md|scripts/verify-f25\.sh|docs/(ARQUITECTURA\.md|modules/f25-onboarding-screens\.md))$' | grep -v '^$' || true)"
pass_if "only the web, the e2e setup + spec, the lockfile, verify and docs changed (no api/db/shared)" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.40 (F25 note, roadmap row, decision 48; v2.39 kept)" 'grep -q "Versión 2.40" docs/ARQUITECTURA.md && grep -q "Cambios v2.40 (F25)" docs/ARQUITECTURA.md && grep -q "Cambios v2.39 (B23)" docs/ARQUITECTURA.md && grep -q "Implementado en F25" docs/ARQUITECTURA.md && grep -q "^48\. \*\*Guías con Driver.js + GSAP" docs/ARQUITECTURA.md'
pass_if "AGENTS.md: onboarding convention (data-tour anchors, gsap.ts)" 'grep -q "Onboarding (B23/F25)" AGENTS.md'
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
for pair in "@alq/api:215" "@alq/shared:209" "@alq/web:810" "@alq/email:16" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in guides.spec.ts tour-steps.spec.ts onboarding-api.spec.ts onboarding.spec.tsx; do
  pass_if "unit: $f ran" 'nocolor "$TMP/unit.out" | grep -q "$f"'
done
step "build (root)"            pnpm build
pass_if "web build has the guide styles (driver.css + .alq-tour)" 'grep -rlq "driver-popover" $WEB/.next/static/ && grep -rlq "alq-tour" $WEB/.next/static/'
step "e2e typecheck"           pnpm --filter @alq/e2e typecheck
fi

if want 4; then
section "4. STATIC SAFETY CHECKS"
pass_if "exact pins: driver.js 1.14.0, gsap 3.15.1, @gsap/react 2.1.2" 'grep -q "\"driver.js\": \"1.14.0\"" $WEB/package.json && grep -q "\"gsap\": \"3.15.1\"" $WEB/package.json && grep -q "\"@gsap/react\": \"2.1.2\"" $WEB/package.json'
pass_if "only those three dependencies were added (no api/shared deps)" '[ "$(git diff HEAD -- $WEB/package.json | grep -cE "^\+ +\"")" = 3 ] && git diff --quiet HEAD -- apps/api/package.json packages/*/package.json pnpm-workspace.yaml'
pass_if "useGSAP registered once; components import GSAP from lib/onboarding/gsap" '[ "$(grep -rn "registerPlugin(useGSAP)" $WEB/src | wc -l)" = 1 ] && ! grep -rn "from .@gsap/react." $WEB/src --include=*.tsx'
pass_if "reduced motion handled (matchMedia in components, check in the runner)" 'grep -q "MOTION_QUERIES.full" $CMP/welcome-dialog.tsx && grep -q "MOTION_QUERIES.full" $CMP/guide-hint.tsx && grep -q "MOTION_QUERIES.reduced" $CMP/getting-started.tsx && grep -q "prefersReducedMotion()" $LIB/tour-runner.ts'
pass_if "guide texts are set as textContent (never innerHTML)" '! grep -rnE "innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML" $LIB $CMP'
pass_if "progress only through the API (no localStorage/sessionStorage)" '! grep -rnE "localStorage|sessionStorage" $LIB $CMP'
pass_if "one OnboardingLayer per shell (SubscriptionGate + PortalShell), help menu hidden offline" '[ "$(grep -rln "<OnboardingLayer" $WEB/src --include=*.tsx | grep -v spec | LC_ALL=C sort | tr "\n" " ")" = "$WEB/src/components/shell/portal-shell.tsx $WEB/src/components/subscription/subscription-gate.tsx " ] && grep -q "offlineSession ? null : <HelpMenu />" $WEB/src/components/shell/admin-shell.tsx'
pass_if "admin layer paused while the plan loads or the legal dialog is open" 'grep -q "paused={status.isPending || legal !== null}" $WEB/src/components/subscription/subscription-gate.tsx'
pass_if "e2e setup dismisses the guides of every demo user" 'grep -q "/onboarding/dismiss-all" $E2E/src/global-setup.ts && grep -q "dismissSystemAdminGuides" $E2E/src/global-setup.ts && grep -q "onboarding" $E2E/playwright.config.ts'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
fi

if want 5; then
section "5. DEPENDENCIES"
step "pnpm audit --prod"       pnpm audit --prod
step "licenses of the new packages" pnpm --filter @alq/web licenses list --prod --json
pass_if "driver.js is MIT; gsap / @gsap/react under the GSAP standard license" 'grep -q "\"MIT\"" "$TMP/out" && grep -qi "gsap.com/standard-license" "$TMP/out"'
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
