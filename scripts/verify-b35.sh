#!/usr/bin/env bash
# =============================================================================
# B35 verification (dashboard API with periods and new series + student monthly calendar,
# decision 69), run by the HUMAN from the repo root AFTER `bash apply-b35.sh`:
#   bash scripts/verify-b35.sh 2>&1 | tee verify-b35.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), rebuilds the TEST database (test:int) and runs the whole api e2e
# suite on it. Never touches the development or demo databases. Never calls the network
# (except pnpm install / audit).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
DASH=$API/src/modules/dashboard
ATT=$API/src/modules/attendance
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7} "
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

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"


if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base contains 6fd4264 (B34 closed), B35 applied on top and not committed" 'git merge-base --is-ancestor 6fd4264 HEAD && [ -f docs/modules/b35-dashboard-calendar.md ] && ! git ls-files --error-unmatch docs/modules/b35-dashboard-calendar.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B35 FILES AND DOCS"
for f in $DASH/{dashboard-insights,dashboard-period,dashboard-period.spec}.ts \
         $ATT/{student-calendar,student-calendar.spec,student-calendar.service}.ts $SHR/src/student-calendar.ts \
         $API/test/b35-dashboard.e2e-spec.ts $API/test/b35-student-calendar.e2e-spec.ts \
         docs/modules/b35-dashboard-calendar.md scripts/verify-b35.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for f in $DASH/*.ts $ATT/student-calendar*.ts $SHR/src/student-calendar.ts $SHR/src/dashboard.ts; do
  n=$(wc -l <"$f"); pass_if "$f < 350 lines ($n)" '[ "$n" -lt 350 ]' "$n"
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b35(-fix[0-9]+)?\.sh|verify-b35(-[a-z0-9]+)?\.log|b35(-fix[0-9]+)?\.patch|security-audit-[bB]35\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(packages/shared/src/(dashboard|student-calendar|index|search\.spec)\.ts|apps/api/src/modules/dashboard/[a-z.-]+\.ts|apps/api/src/modules/attendance/(attendance\.controller|attendance\.module|student-calendar(\.spec|\.service)?)\.ts|apps/api/test/(dashboard|b35-dashboard|b35-student-calendar|reports-access)\.e2e-spec\.ts|apps/web/src/app/\(admin\)/admin/smart-search\.spec\.tsx|docs/(ARQUITECTURA\.md|modules/README\.md|modules/b35-dashboard-calendar\.md)|scripts/verify-b35\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B35 files changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.60 (B35 note, roadmap row, decision 69, cache row; v2.59 kept)" 'grep -q "Versión 2.60" docs/ARQUITECTURA.md && grep -q "Cambios v2.60 (B35)" docs/ARQUITECTURA.md && grep -q "Cambios v2.59 (B34)" docs/ARQUITECTURA.md && grep -q "^| \*\*B35\*\* |" docs/ARQUITECTURA.md && grep -q "^69\. \*\*Panel con periodos" docs/ARQUITECTURA.md && grep -q "dash:v2:{alcance}:{fecha}:{periodo}" docs/ARQUITECTURA.md'
pass_if "modules README mentions B35" 'grep -q "b35-dashboard-calendar.md" docs/modules/README.md'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/site/out apps/site/.next \
       apps/*/dist packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/database:15" "@alq/api:262" "@alq/shared:252" "@alq/web:826" "@alq/email:16" "@alq/site:98"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: dashboard-period.spec and student-calendar.spec ran" 'nocolor "$TMP/unit.out" | grep -q "dashboard-period.spec.ts" && nocolor "$TMP/unit.out" | grep -q "student-calendar.spec.ts"'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER (no migration in B35)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "no migration or schema change" '[ -z "$(git status --short --untracked-files=all -- $DBP/prisma/migrations $DBP/prisma/schema.prisma)" ]'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database, rebuilt)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 78; then SUMMARY+=("PASS  test:int all passed, >= 78 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 78, all passed)"); fi
fi

if want 6; then
section "6. API E2E (whole suite on the TEST database)"
step "api test:e2e"            env DATABASE_URL="$TEST_DB_URL" DIRECT_URL="$TEST_DB_URL" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 347; then SUMMARY+=("PASS  api e2e all passed, >= 347 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 347, all passed)"); fi
pass_if "e2e ran b35-dashboard and b35-student-calendar" 'nocolor "$TMP/out" | grep -q "b35-dashboard.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b35-student-calendar.e2e-spec.ts"'
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "no raw unsafe SQL in B35 code" '! grep -nE "queryRawUnsafe|executeRawUnsafe" $DASH/*.ts $ATT/student-calendar*.ts'
pass_if "Prisma.raw only with identifiers written in code (inSite gets string literals)" '! grep -nE "Prisma\.raw\([^'"'"'\"]" $DASH/dashboard-insights.ts $ATT/student-calendar.service.ts | grep -v "Prisma.raw(col)" && [ "$(grep -c "inSite(ctx, " $DASH/dashboard-insights.ts)" = "$(grep -cE "inSite\(ctx, '"'"'[a-z]+\.site_id'"'"'\)" $DASH/dashboard-insights.ts)" ]'
pass_if "dashboard: every new query scoped (scopeSql)" '[ "$(grep -c "inSite(ctx" $DASH/dashboard-insights.ts)" -ge 8 ]'
pass_if "dashboard: cache key with version and period" 'grep -q "dash:v2:" $DASH/dashboard.service.ts'
pass_if "calendar: same access as the attendance history (studentVisibleWhere + scopeWhere for staff)" 'grep -q "studentVisibleWhere(ctx)" $ATT/student-calendar.service.ts && grep -q "isStaff(ctx) ? scopeWhere(ctx)" $ATT/student-calendar.service.ts && grep -q "studentNotFound()" $ATT/student-calendar.service.ts'
pass_if "calendar: permission attendance.read + rate limit" 'grep -q "name: .student-calendar." $ATT/attendance.controller.ts'
pass_if "calendar: no notes, recorder or device in the DTO" '! grep -nE "notes|recordedBy|deviceId" $SHR/src/student-calendar.ts'
pass_if "no dependency changes (lockfile untouched)" 'git diff --quiet HEAD -- pnpm-lock.yaml pnpm-workspace.yaml package.json apps/*/package.json packages/*/package.json'
pass_if "no eval / new Function / secrets in the diff" '! grep -nE "eval\(|new Function" $DASH/*.ts $ATT/student-calendar*.ts && ! { git diff HEAD; git ls-files -o --exclude-standard | grep -v "\.log$" | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|cfat_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}"'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B35)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
