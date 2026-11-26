#!/usr/bin/env bash
# =============================================================================
# F29 verification (free-trial screens: 80-student limit, deletion of unpaid trials after 15 days;
# decision 53), run by the HUMAN from the repo root AFTER `bash apply-f29.sh` (B24 closed):
#   bash scripts/verify-f29.sh 2>&1 | tee verify-f29.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). The images are built by the CI job `docker`.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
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

SITE=apps/site

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base docs(b24) (B24 closed), F29 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(b24)" && [ -f docs/modules/f29-trial-screens.md ] && ! git ls-files --error-unmatch docs/modules/f29-trial-screens.md >/dev/null 2>&1'
fi

if want 2; then
section "2. F29 FILES AND DOCS"
for f in docs/modules/f29-trial-screens.md scripts/verify-f29.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-f29(-fix[0-9]+)?\.sh|verify-f29\.log|f29(-fix[0-9]+)?\.patch|security-audit-F29\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(packages/shared/src/subscription(\.spec)?\.ts|apps/web/src/lib/subscription/(labels|subscription\.spec)\.ts|apps/web/src/lib/api/errors\.ts|apps/web/src/components/subscription/subscription-gate\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/(plan-status-card|my-plan-screen\.spec)\.tsx|apps/site/src/(lib/plans(\.spec)?\.ts|content/site(\.spec)?\.ts|components/(Pricing|Hero)\.tsx|app/page\.tsx)|apps/e2e/tests/my-plan\.spec\.ts|scripts/verify-f29\.sh|docs/(ARQUITECTURA\.md|modules/f29-trial-screens\.md))$' | grep -v '^$' || true)"
pass_if "only the shared deletion date, Mi plan / banners / errors, the site texts, tests, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.45 (F29 note, roadmap row, decision 53; v2.44 kept)" 'grep -q "Versión 2.45" docs/ARQUITECTURA.md && grep -q "Cambios v2.45 (F29)" docs/ARQUITECTURA.md && grep -q "Cambios v2.44 (B24)" docs/ARQUITECTURA.md && grep -q "Implementado en F29" docs/ARQUITECTURA.md && grep -q "^53\. \*\*Borrado de las pruebas no pagadas" docs/ARQUITECTURA.md'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/site/.next apps/site/out \
       apps/*/dist packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:226" "@alq/shared:212" "@alq/web:818" "@alq/email:16" "@alq/site:16"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: Mi plan, subscription labels and site specs ran" 'nocolor "$TMP/unit.out" | grep -q "my-plan-screen.spec.tsx" && nocolor "$TMP/unit.out" | grep -q "plans.spec.ts" && nocolor "$TMP/unit.out" | grep -q "site.spec.ts"'
step "build (root)"            pnpm build
pass_if "site export: trial limit, Elegir el plan, 15 days in the FAQ (also JSON-LD)" 'grep -q "7 días gratis con hasta 80 alumnos" $SITE/out/index.html && grep -qE "Elegir el plan (<!-- -->)?Estándar" $SITE/out/index.html && ! grep -q "Probar el plan" $SITE/out/index.html && grep -q "se guardan 15 días más" $SITE/out/index.html && grep -q "¿Cuántos alumnos puedo cargar en la prueba?" $SITE/out/index.html'
fi

if want 4; then
section "4. STATIC CHECKS"
pass_if "deletion days and trial limit come from @alq/shared (no hard-coded 15 or 80 in the site or web)" 'grep -q "UNPAID_TRIAL_DELETE_DAYS = 15" packages/shared/src/subscription.ts && [ -z "$(grep -nE "(hasta|Hasta) 80 alumnos|15 días" $SITE/src/lib/plans.ts $SITE/src/content/site.ts $SITE/src/components/*.tsx $WEB/src/lib/subscription/labels.ts $WEB/src/app/\(admin\)/admin/mi-plan/plan-status-card.tsx | grep -vE ":[0-9]+: *(/?\*|//)" || true)" ]'
pass_if "deletion date shown only for an ended trial (TRIAL_ENDED)" 'grep -q "status.reason !== .TRIAL_ENDED." $WEB/src/lib/subscription/labels.ts'
pass_if "no API, database, email or dependency changes" 'git diff --quiet HEAD -- apps/api packages/database packages/email package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json turbo.json'
pass_if "no price, plan limit or legal text changes in shared" 'git diff --quiet HEAD -- packages/shared/src/legal packages/shared/src/license.ts && [ "$(git diff HEAD -- packages/shared/src/subscription.ts | grep -E "^[-+] " | grep -cE "Price|IGV|ANNUAL|studentLimit: ([0-9]+|null),|TRIAL_DAYS =")" = 0 ]'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
