#!/usr/bin/env bash
# =============================================================================
# F35 verification (student record: header mini cards + monthly calendar of B35 in a sticky panel),
# run by the HUMAN from the repo root AFTER applying F35:
#   bash scripts/verify-f35.sh 2>&1 | tee verify-f35.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Needs B35 (StudentCalendarDto in @alq/shared) and F34.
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
FICHA="$ADMIN/alumnos/ficha"
CAL=$WEB/src/components/attendance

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
for f in student-calendar calendar-month calendar-summary student-calendar.spec; do
  LABEL="exists: components/attendance/$f.tsx"; check test -s "$CAL/$f.tsx"
done
LABEL="exists: calendar helpers + spec, e2e, module doc"; check bash -c "test -s $WEB/src/lib/attendance/calendar.ts && test -s $WEB/src/lib/attendance/calendar.spec.ts && test -s apps/e2e/tests/f35.spec.ts && test -s docs/modules/f35-student-record.md"
LABEL="StudentCredits removed (makeups come from the calendar)"; check bash -c "! test -e '$FICHA/student-credits.tsx' && ! grep -rq 'StudentCredits' $WEB/src"
LABEL="useStudentCalendar: /calendar?month, key under attendance, keepPreviousData"; check bash -c "f=$WEB/src/lib/attendance/attendance-api.ts; grep -q 'export function useStudentCalendar' \$f && grep -q '/calendar?month=' \$f && grep -q \"\\['attendance', 'calendar', studentId, month\\]\" $WEB/src/lib/query-keys.ts"
LABEL="calendar range = API range (STUDENT_CALENDAR_MONTHS_BACK/AHEAD)"; check bash -c "grep -q 'STUDENT_CALENDAR_MONTHS_BACK' $WEB/src/lib/attendance/calendar.ts && grep -q 'STUDENT_CALENDAR_MONTHS_AHEAD' $WEB/src/lib/attendance/calendar.ts"
LABEL="days: name with classes, aria-current, aria-pressed, roving tabIndex"; check bash -c "f=$CAL/calendar-month.tsx; grep -q 'aria-label={dayLabel(day, today)}' \$f && grep -q \"aria-current={day.date === today ? 'date' : undefined}\" \$f && grep -q 'aria-pressed={day.date === selected}' \$f && grep -q 'tabIndex={day.date === selected ? 0 : -1}' \$f"
LABEL="no status by color alone: a letter per kind + legend"; check bash -c "grep -q 'CALENDAR_KIND_LETTERS' $CAL/calendar-month.tsx && grep -q 'Leyenda del calendario' $CAL/calendar-month.tsx"
LABEL="no hex colors in the calendar"; check bash -c "! grep -nE '#[0-9a-fA-F]{6}\\b' $CAL/calendar-*.tsx $CAL/student-calendar.tsx $WEB/src/lib/attendance/calendar.ts"
LABEL="header mini cards: guardians, compact account, QR in a dialog"; check bash -c "grep -q 'aria-label=\"Datos del alumno\"' '$FICHA/student-record.tsx' && grep -q '<MiniCard' '$FICHA/student-record.tsx' && grep -q 'compact' '$FICHA/student-record.tsx' && grep -q '<Modal' '$FICHA/student-qr.tsx'"
LABEL="sticky calendar aside from 1280 px, money first"; check bash -c "f='$FICHA/student-sections.tsx'; grep -q 'aria-label=\"Calendario del alumno\"' \"\$f\" && grep -q 'sticky top-20' \"\$f\" && [ \$(grep -c '{optional(s.billing)}' \"\$f\") -eq 2 ]"
LABEL="tour anchors: student-calendar step + all ficha anchors exist"; check bash -c "grep -q \"target: 'student-calendar'\" $WEB/src/lib/onboarding/guides-records.ts && grep -q 'data-tour=\"student-calendar\"' $CAL/student-calendar.tsx && for t in record-header student-photo student-guardians record-account student-qr student-billing student-enrollments student-extras student-attendance; do grep -rq \"data-tour=\\\"\$t\\\"\" '$FICHA' $WEB/src/components/people || exit 1; done"
LABEL="guide version unchanged (admin.student-record v1)"; check grep -qF "'admin.student-record': { version: 1," packages/shared/src/onboarding.ts
LABEL="e2e: f34 + f35 in the desktop project"; check grep -qE '\|f34\|f35\|' apps/e2e/playwright.config.ts
LABEL="files under 300 lines"; check bash -c "for f in $CAL/*.tsx $WEB/src/lib/attendance/calendar.ts '$FICHA'/student-record.tsx '$FICHA'/student-sections.tsx '$FICHA'/student-qr.tsx; do [ \$(wc -l <\"\$f\") -lt 300 ] || exit 1; done"
LABEL="ARQUITECTURA v2.62 + decision 71 + roadmap F35"; check bash -c "grep -q 'Versión 2.62' docs/ARQUITECTURA.md && grep -q 'Cambios v2.62 (F35)' docs/ARQUITECTURA.md && grep -q '^71\. \*\*Ficha del alumno' docs/ARQUITECTURA.md && grep -q '^| \*\*F35\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md rule + modules README lists f35"; check bash -c "grep -q 'Student record (F35)' AGENTS.md && grep -q 'f35-student-record.md' docs/modules/README.md"
LABEL="no API, shared, database, email, site or dependency changes"; check git diff --quiet HEAD -- apps/api apps/site packages functions scripts/deploy turbo.json pnpm-workspace.yaml biome.json package.json pnpm-lock.yaml apps/web/package.json
allowed='^(AGENTS\.md|apps/web/src/app/\(admin\)/admin/alumnos/ficha/(student-(record|sections|qr|guardians|credits)\.tsx|student-(record|qr|billing)\.spec\.tsx)|apps/web/src/components/attendance/(student-calendar(\.spec)?|calendar-month|calendar-summary)\.tsx|apps/web/src/components/people/account-panel\.tsx|apps/web/src/lib/attendance/(attendance-api|calendar(\.spec)?)\.ts|apps/web/src/lib/query-keys\.ts|apps/web/src/lib/onboarding/guides-records\.ts|apps/e2e/playwright\.config\.ts|apps/e2e/tests/(f35|layout)\.spec\.ts|docs/ARQUITECTURA\.md|docs/modules/README\.md|docs/modules/f35-student-record\.md|scripts/verify-f35\.sh|f35(-fix[0-9]+)?\.patch|apply-f35(-fix[0-9]+)?\.sh|verify-f35\.log|security-audit-f35\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F35 files changed" || add_fail "only F35 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests of the calendar and the record)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "web: calendar, record and onboarding specs" "pnpm --filter @alq/web exec vitest run src/lib/attendance src/components/attendance 'src/app/(admin)/admin/alumnos' src/lib/onboarding src/components/people"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 60 ] && add_pass "web: 60+ calendar/record tests ($line)" || add_fail "web: 60+ calendar/record tests" "$line"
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
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 850 ] && add_pass "web: 850+ tests ($w)" || add_fail "web: 850+ tests" "$w"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
