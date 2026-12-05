#!/usr/bin/env bash
# =============================================================================
# F34 verification (admin panel with Recharts on the B35 API + smart search in the top bar),
# run by the HUMAN from the repo root AFTER applying F34:
#   bash scripts/verify-f34.sh 2>&1 | tee verify-f34.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Needs B35 (DashboardSummary with period, kpis and the new series in @alq/shared).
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
ADMIN="$WEB/src/app/(admin)/admin"
PANEL="$ADMIN/panel"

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
for f in chart-card chart-theme kpi-cards period-picker income-chart attendance-chart movements-chart payment-status attendance-heatmap occupancy-list due-soon-list; do
  LABEL="exists: panel/$f.tsx"; check test -s "$PANEL/$f.tsx"
done
LABEL="exists: command-search, search-hit, panel-data, fixtures, specs, e2e, docs"; check bash -c "test -s $WEB/src/components/search/command-search.tsx && test -s $WEB/src/components/search/search-hit.tsx && test -s $WEB/src/lib/dashboard/panel-data.ts && test -s $WEB/src/test/dashboard-fixtures.ts && test -s $WEB/src/components/search/command-search.spec.tsx && test -s '$ADMIN/dashboard.spec.tsx' && test -s $WEB/src/lib/dashboard/panel-data.spec.ts && test -s apps/e2e/tests/f34.spec.ts && test -s docs/modules/f34-admin-panel.md"
LABEL="old dashboard search, tiles and week chart removed"; check bash -c "! test -e '$ADMIN/smart-search.tsx' && ! test -e '$ADMIN/search-results.tsx' && ! test -e '$ADMIN/kpi-tiles.tsx' && ! test -e '$ADMIN/attendance-week-chart.tsx' && ! grep -rqE '<SmartSearch|function SmartSearch' $WEB/src"
LABEL="web deps pinned: recharts 3.11.3 + react-is 19.3.1"; check bash -c "grep -q '\"recharts\": \"3.11.3\"' $WEB/package.json && grep -q '\"react-is\": \"19.3.1\"' $WEB/package.json && grep -q 'recharts@3.11.3' pnpm-lock.yaml"
LABEL="useDashboard sends date and period, keeps previous data"; check bash -c "grep -q 'new URLSearchParams({ date, period })' $WEB/src/lib/dashboard/dashboard-api.ts && grep -q 'placeholderData: keepPreviousData' $WEB/src/lib/dashboard/dashboard-api.ts && grep -q \"\\['dashboard', siteId, date, period\\]\" $WEB/src/lib/query-keys.ts"
LABEL="every ChartCard gets a table (Ver tabla)"; check bash -c "n=\$(grep -l '<ChartCard' '$PANEL'/*.tsx | wc -l); t=\$(grep -l 'table={' '$PANEL'/*.tsx | wc -l); [ \"\$n\" -ge 6 ] && [ \"\$n\" -eq \"\$t\" ]"
LABEL="Ver tabla toggle with aria-pressed"; check grep -q 'aria-pressed={asTable}' "$PANEL/chart-card.tsx"
LABEL="charts use theme tokens only (no hex colors in panel)"; check bash -c "! grep -nE '#[0-9a-fA-F]{6}\\b' '$PANEL'/*.tsx"
LABEL="token chart-2 in light + dark and in contrast pairs"; check bash -c "[ \$(grep -c -- '--color-chart-2:' $WEB/src/app/globals.css) -eq 2 ] && grep -q \"\\['chart-2', 'surface', 3\\]\" $WEB/src/lib/theme/contrast.ts"
LABEL="command search in the top bar, never offline"; check grep -q '{offlineSession ? null : <CommandSearch />}' $WEB/src/components/shell/admin-shell.tsx
LABEL="Ctrl+K / ⌘K shortcut, combobox pattern, tour anchor"; check bash -c "f=$WEB/src/components/search/command-search.tsx; grep -q 'aria-keyshortcuts=\"Control+K Meta+K\"' \$f && grep -q 'role=\"combobox\"' \$f && grep -q 'aria-activedescendant' \$f && grep -q 'data-tour=\"search\"' \$f && [ \$(grep -rl \"addEventListener('keydown'\" $WEB/src --include=*.tsx | xargs grep -l 'isSearchShortcut' | wc -l) -eq 1 ]"
LABEL="dashboard anchors kept (kpis, overdue) + new period anchor"; check bash -c "grep -q 'data-tour=\"kpis\"' '$PANEL/kpi-cards.tsx' && grep -q 'data-tour=\"overdue\"' '$ADMIN/overdue-list.tsx' && grep -q 'data-tour=\"period\"' '$PANEL/period-picker.tsx' && grep -q \"target: 'period'\" $WEB/src/lib/onboarding/guides-admin.ts"
LABEL="guide version unchanged (admin.overview v1)"; check grep -qF "'admin.overview': { version: 1," packages/shared/src/onboarding.ts
LABEL="files under 300 lines"; check bash -c "for f in '$PANEL'/*.tsx $WEB/src/components/search/*.tsx $WEB/src/lib/dashboard/*.ts; do [ \$(wc -l <\"\$f\") -lt 300 ] || exit 1; done"
LABEL="ARQUITECTURA v2.61 + decision 70 + roadmap F34"; check bash -c "grep -q 'Versión 2.61' docs/ARQUITECTURA.md && grep -q 'Cambios v2.61 (F34)' docs/ARQUITECTURA.md && grep -q '^70\. \*\*Panel con gráficos' docs/ARQUITECTURA.md && grep -q '^| \*\*F34\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md rule + modules README lists f34"; check bash -c "grep -q 'Admin panel (F34)' AGENTS.md && grep -q 'f34-admin-panel.md' docs/modules/README.md"
LABEL="no API, shared, database, email or site changes"; check git diff --quiet HEAD -- apps/api apps/site packages functions scripts/deploy turbo.json pnpm-workspace.yaml biome.json package.json
allowed='^(AGENTS\.md|pnpm-lock\.yaml|apps/web/package\.json|apps/web/src/app/globals\.css|apps/web/src/app/\(admin\)/admin/(dashboard(\.spec)?\.tsx|overdue-list\.tsx|smart-search(\.spec)?\.tsx|search-results\.tsx|kpi-tiles\.tsx|attendance-week-chart\.tsx|panel/[a-z-]+\.tsx)|apps/web/src/components/search/[a-z-]+(\.spec)?\.tsx|apps/web/src/components/shell/admin-shell\.tsx|apps/web/src/lib/dashboard/(dashboard-api|panel-data(\.spec)?)\.ts|apps/web/src/lib/query-keys\.ts|apps/web/src/lib/theme/contrast\.ts|apps/web/src/lib/onboarding/guides-admin\.ts|apps/web/src/test/dashboard-fixtures\.ts|apps/e2e/tests/f34\.spec\.ts|docs/ARQUITECTURA\.md|docs/modules/README\.md|docs/modules/f34-admin-panel\.md|scripts/verify-f34\.sh|f34(-fix[0-9]+)?\.patch|apply-f34(-fix[0-9]+)?\.sh|verify-f34\.log|security-audit-f34\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F34 files changed" || add_fail "only F34 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests of the panel, the search and the theme)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "web: panel, search, onboarding and theme specs" "pnpm --filter @alq/web exec vitest run src/lib/dashboard src/components/search 'src/app/(admin)/admin/dashboard.spec.tsx' src/lib/onboarding src/lib/theme src/components/shell"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 30 ] && add_pass "web: 30+ panel/search tests ($line)" || add_fail "web: 30+ panel/search tests" "$line"
run_cmd "e2e: f34 spec typechecks" "pnpm --filter @alq/e2e exec tsc --noEmit && echo typecheck ok"
run_cmd "pnpm audit --prod: nothing through recharts / react-is" "pnpm audit --prod >\"$TMP/audit\" 2>&1 || true; ! grep -qiE 'recharts|react-is|victory-vendor|immer|redux' \"$TMP/audit\" && tail -n 3 \"$TMP/audit\""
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
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 840 ] && add_pass "web: 840+ tests ($w)" || add_fail "web: 840+ tests" "$w"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
