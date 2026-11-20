#!/usr/bin/env bash
# =============================================================================
# B7 verification (groups, schedules, fee plans, enrollments, student schedule),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b7.sh 2>&1 | tee verify-b7.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite
# on the TEST database and starts the built API on :4099 against the TEST database with the
# `local` storage driver in a temp folder (smoke data gets unique names, never the dev DB).
# Section 3 deletes node_modules and reinstalls (frozen lockfile).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SMOKE_PORT=4099
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN_OK="http://localhost:3000"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b7.sh
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7 8 9} "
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

# vitest_ok <file> <min>: last "Tests  N passed (N)" line, all passed (no failed/skipped) and N >= min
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
echo; git log --oneline -3; echo; git status --short
fi

if want 2; then
section "2. B7 FILES"
for f in packages/shared/src/groups.ts packages/shared/src/fee-plans.ts packages/shared/src/enrollments.ts \
         packages/shared/src/money.ts packages/shared/src/groups.spec.ts packages/shared/src/fee-plans.spec.ts \
         packages/shared/src/enrollments.spec.ts packages/shared/src/money.spec.ts \
         $API/src/modules/groups/catalog.db.ts $API/src/modules/groups/groups.mapper.ts \
         $API/src/modules/groups/groups.service.ts $API/src/modules/groups/group-schedules.service.ts \
         $API/src/modules/groups/groups.controller.ts $API/src/modules/groups/groups.module.ts \
         $API/src/modules/groups/groups.spec.ts \
         $API/src/modules/fee-plans/fee-plans.service.ts $API/src/modules/fee-plans/fee-plans.controller.ts \
         $API/src/modules/fee-plans/fee-plans.mapper.ts $API/src/modules/fee-plans/fee-plans.module.ts \
         $API/src/modules/enrollments/enrollments.service.ts $API/src/modules/enrollments/enrollment-changes.service.ts \
         $API/src/modules/enrollments/enrollment-rules.ts $API/src/modules/enrollments/enrollments.mapper.ts \
         $API/src/modules/enrollments/student-schedule.service.ts $API/src/modules/enrollments/enrollments.controller.ts \
         $API/src/modules/enrollments/enrollments.module.ts $API/src/modules/enrollments/enrollments.spec.ts \
         $API/test/groups.e2e-spec.ts $API/test/fee-plans.e2e-spec.ts $API/test/enrollments.e2e-spec.ts \
         $API/test/enrollments-access.e2e-spec.ts $API/test/b7-carry-overs.e2e-spec.ts $API/test/support/catalog.ts \
         $DBP/prisma/migrations/20261110000000_b7_groups_enrollments/migration.sql \
         $DBP/test/catalog-checks.int.spec.ts docs/modules/b7-groups-enrollments.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v1.9 (B7 changes, B6+B7 migration rows)" 'grep -q "Versión 1.9" docs/ARQUITECTURA.md && grep -q "Cambios v1.9 (B7)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "^| .20261109000000_b6_people_checks" docs/ARQUITECTURA.md && grep -q "^| .20261110000000_b7_groups_enrollments" docs/ARQUITECTURA.md'
big="$(find $API/src $API/test packages/shared/src $DBP/test -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/groups.e2e-spec.ts $API/test/fee-plans.e2e-spec.ts $API/test/enrollments*.e2e-spec.ts $API/test/b7-carry-overs.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B7 e2e specs have >= 25 tests" '[ "${n_it:-0}" -ge 25 ]' "found ${n_it:-0}"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
step "build (root)"            pnpm build
rm -rf packages/database/src/generated packages/*/dist apps/*/dist .turbo
step "race check (turbo build+typecheck+test)" pnpm turbo run build typecheck test
gen_count="$(nocolor "$TMP/out" | grep -c 'Generated Prisma Client')"
pass_if "race check: prisma generate ran exactly once" '[ "$gen_count" = "1" ]' "ran $gen_count times"
fi

if want 4; then
section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
fi

if want 5; then
section "5. MIGRATIONS (dev DB): deploy + drift"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or up to date" 'grep -qE "successfully applied|No pending migrations" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 6; then
section "6. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int
if vitest_ok "$TMP/out" 37; then SUMMARY+=("PASS  test:int all passed, >= 37 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 37, all passed)"); fi
pass_if "test:int ran catalog-checks (B7)" 'nocolor "$TMP/out" | grep -q "catalog-checks"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e
if vitest_ok "$TMP/out" 156; then SUMMARY+=("PASS  e2e all passed, >= 156 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 156, all passed)"); fi
for f in groups.e2e-spec.ts fee-plans.e2e-spec.ts enrollments.e2e-spec.ts enrollments-access.e2e-spec.ts b7-carry-overs.e2e-spec.ts \
         students-lifecycle.e2e-spec.ts guardians.e2e-spec.ts; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
fi
if want 8; then
section "8. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database)"
if [ -n "${VERIFY_PSQL_URL:-}" ]; then   # Claude's sandbox has no docker: plain psql
  pgq() { psql -q -v ON_ERROR_STOP=1 -At "$VERIFY_PSQL_URL" "$@"; }
else
  pgq() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; }
fi
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)

TS="$(date +%s)"
SMOKE_PW="Smk-${TS}-Pw9x"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$SMOKE_PW" 2>"$TMP/hash.err")"
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bsiete', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
mksite() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke Bsiete', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="$1"; }
login() { curl -s -o "$TMP/login.json" -w '%{http_code}' -c "$3" -H "$J" -H "Origin: $ORIGIN_OK" \
            -d "{\"username\":\"$1\",\"password\":\"$2\"}" "$BASE/auth/login"; }
req() {  # req <jar> <METHOD> <path> [json]  -> status; body in $TMP/res.json, headers in $TMP/res.h
  if [ -n "${4:-}" ]; then
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "$J" -H "Origin: $ORIGIN_OK" -d "$4" "$BASE$3"
  else
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "Origin: $ORIGIN_OK" "$BASE$3"
  fi
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
errcode() { jget code; }
dni() { printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 90000000 + 10000000 )); }

cnt="$(sql "SELECT count(*) FROM pg_constraint WHERE conname IN ('fee_plans_billing_calendar_chk','fee_plans_billing_due_day_chk','fee_plans_billing_cycle_chk','fee_plans_billing_package_chk','fee_plans_currency_chk','group_schedules_duration_chk','enrollments_end_date_status_chk','enrollments_discount_reason_chk');")"
pass_if "db: 8 named B7 CHECK constraints exist" '[ "$cnt" = "8" ]' "found ${cnt:-?}"
idx="$(sql "SELECT string_agg(indexname, ',' ORDER BY indexname) FROM pg_indexes WHERE indexname IN ('enrollments_open_student_group_key','enrollments_active_student_group_key');")"
pass_if "db: open-enrollment partial unique replaces the B2 ACTIVE-only index" '[ "$idx" = "enrollments_open_student_group_key" ]' "found ${idx:-?}"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_A="$(mksite "ZS-$((RANDOM % 900 + 100))")"; SITE_B="$(mksite "ZT-$((RANDOM % 900 + 100))")"
  SYS_U="smoke7.sys.$TS@example.com"; GEN_U="smoke7.gen.$TS@example.com"
  SA_U="smoke7.sa.$TS@example.com";   SB_U="smoke7.sb.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"
  SA_ID="$(mkuser "$SA_U" SITE_ADMIN)";     SB_ID="$(mkuser "$SB_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SB_ID" -v s="$SITE_B"
  pass_if "smoke: fixture sites/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SITE_B" ] && [ -n "$SYS_ID" ] && [ -n "$SA_ID" ] && [ -n "$SB_ID" ] && [ -n "$GEN_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in SYS GEN SA SB; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  # ---- Groups + schedules
  c="$(req "$TMP/SA" POST /groups '{"name":" Sub  10 ","category":"Sub-10","minBirthYear":2014,"maxBirthYear":2017,"capacity":1,"schedules":[{"weekday":"MONDAY","startTime":"16:00","endTime":"17:30","location":"Cancha 1"}]}')"
  GR="$(jget id)"; nm="$(jget name)"; st0="$(jget schedules.0.startTime)"; en0="$(jget schedules.0.endTime)"
  pass_if "groups: SITE_ADMIN create 201 (name normalized, HH:MM round-trip)" '[ "$c" = "201" ] && [ "$nm" = "Sub 10" ] && [ "$st0$en0" = "16:0017:30" ]' "got $c name=$nm $st0-$en0 $(head -c 200 "$TMP/res.json")"
  c="$(req "$TMP/SA" POST /groups '{"name":"sub 10"}')"; e="$(errcode)"
  pass_if "groups: duplicate name (case-insensitive) 409 GROUP_NAME_TAKEN" '[ "$c$e" = "409GROUP_NAME_TAKEN" ]' "got $c $e"
  c="$(req "$TMP/SA" POST "/groups/$GR/schedules" '{"weekday":"MONDAY","startTime":"17:00","endTime":"18:00"}')"; e="$(errcode)"
  pass_if "schedules: overlap 409 SCHEDULE_OVERLAP" '[ "$c$e" = "409SCHEDULE_OVERLAP" ]' "got $c $e"
  c="$(req "$TMP/SA" POST "/groups/$GR/schedules" '{"weekday":"WEDNESDAY","startTime":"16:00","endTime":"16:05"}')"
  pass_if "schedules: 5-minute slot rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/SA" POST "/groups/$GR/schedules" '{"weekday":"WEDNESDAY","startTime":"17:30","endTime":"19:00"}')"
  pass_if "schedules: valid slot 201 (2 slots, Monday first)" '[ "$c" = "201" ] && [ "$(jget schedules.1.weekday)" = "WEDNESDAY" ]' "got $c"
  c1="$(req "$TMP/SB" GET "/groups/$GR")"; c2="$(req "$TMP/SB" PATCH "/groups/$GR" '{"capacity":9}')"
  pass_if "scope: other SITE_ADMIN gets 404 on the group" '[ "$c1$c2" = "404404" ]' "got $c1 $c2"
  c="$(req "$TMP/GEN" GET "/groups/$GR")"; c2="$(req "$TMP/GEN" PATCH "/groups/$GR" '{"capacity":9}')"; e="$(errcode)"
  pass_if "scope: GENERAL_ADMIN reads (200) but cannot write (403 READ_ONLY_ROLE)" '[ "$c$c2$e" = "200403READ_ONLY_ROLE" ]' "got $c $c2 $e"

  # ---- Fee plans (money as strings)
  c="$(req "$TMP/SA" POST /fee-plans '{"name":"Mensualidad smoke","amount":"120.5"}')"; PLAN="$(jget id)"
  pass_if "fee plans: create 201, amount \"120.50\", 30-day cycles" '[ "$c" = "201" ] && [ "$(jget amount)" = "120.50" ] && [ "$(jget cycleDays)" = "30" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req "$TMP/SA" POST /fee-plans '{"name":"Float","amount":120.5}')"
  pass_if "fee plans: JSON number amount rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/SA" POST /fee-plans '{"name":"Mes","amount":"100","billingMode":"CALENDAR_MONTH"}')"
  pass_if "fee plans: CALENDAR_MONTH without dueDay rejected 400" '[ "$c" = "400" ]' "got $c"
  bad="$(sql "INSERT INTO fee_plans (id, site_id, name, amount, billing_mode, due_day, cycle_days, updated_at) VALUES (gen_random_uuid(), :'s', 'raw', 10, 'ENROLLMENT_CYCLE', 5, 30, now()) RETURNING id;" -v s="$SITE_A" 2>&1)"
  pass_if "db: incoherent plan refused by CHECK even via raw SQL" '[ -z "$bad" ] && grep -q "fee_plans_billing_due_day_chk" "$TMP/sql.err"' "got '$bad'"

  # ---- Students + enrollments
  mkst() { req "$TMP/SA" POST /students "{\"firstName\":\"Mateo\",\"lastName\":\"Smoke Bsiete\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"$1\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smoke Bsiete\",\"documentNumber\":\"$(dni)\",\"phone\":\"987654321\",\"email\":\"smoke7.$RANDOM$RANDOM.$TS@example.com\",\"dataConsent\":true}}]}" >/dev/null; jget id; }
  ST1="$(mkst 2015-06-15)"; G1="$(jget guardians.0.guardianId)"; ST2="$(mkst 2015-02-02)"; OLD="$(mkst 2010-01-01)"
  pass_if "smoke: 3 students created" '[ -n "$ST1" ] && [ -n "$ST2" ] && [ -n "$OLD" ] && [ -n "$G1" ]'
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"discountAmount\":\"200\",\"discountReason\":\"Beca\"}")"
  pass_if "enrollments: discount above the plan amount 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\",\"status\":\"ENDED\"}")"
  pass_if "enrollments: mass assignment (status) rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"discountAmount\":\"20\",\"discountReason\":\"Hermanos\"}")"
  EN="$(jget id)"
  pass_if "enrollments: create 201 (ACTIVE, discount \"20.00\")" '[ "$c" = "201" ] && [ "$(jget status)" = "ACTIVE" ] && [ "$(jget discountAmount)" = "20.00" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST2\",\"groupId\":\"$GR\"}")"; e="$(errcode)"
  pass_if "enrollments: capacity 1 -> 409 GROUP_FULL" '[ "$c$e" = "409GROUP_FULL" ]' "got $c $e"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\"}")"; e="$(errcode)"
  pass_if "enrollments: duplicate open enrollment 409 ENROLLMENT_ALREADY_EXISTS" '[ "$c$e" = "409ENROLLMENT_ALREADY_EXISTS" ]' "got $c $e"
  c="$(req "$TMP/SA" POST /groups '{"name":"Libre smoke","minBirthYear":2014,"maxBirthYear":2017}')"; GR2="$(jget id)"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$OLD\",\"groupId\":\"$GR2\"}")"; e="$(errcode)"
  c2="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$OLD\",\"groupId\":\"$GR2\",\"allowOutOfCategory\":true}")"; ooc="$(jget outOfCategory)"
  pass_if "enrollments: out of category 409, allowed only with allowOutOfCategory" '[ "$c$e" = "409STUDENT_OUT_OF_CATEGORY" ] && [ "$c2" = "201" ] && [ "$ooc" = "true" ]' "got $c $e / $c2 $ooc"
  c="$(req "$TMP/SB" GET "/enrollments/$EN")"; c2="$(req "$TMP/SB" POST "/enrollments/$EN/end" '{}')"
  pass_if "scope: other SITE_ADMIN gets 404 on the enrollment" '[ "$c$c2" = "404404" ]' "got $c $c2"
  c="$(req "$TMP/SA" PATCH "/fee-plans/$PLAN" '{"billingMode":"SESSION_PACKAGE","sessionsPerCycle":12}')"; e="$(errcode)"
  pass_if "fee plans: mode change with open enrollments 409 FEE_PLAN_IN_USE" '[ "$c$e" = "409FEE_PLAN_IN_USE" ]' "got $c $e"
  c="$(req "$TMP/SA" DELETE "/students/$ST1")"; e="$(errcode)"
  c2="$(req "$TMP/SA" PATCH "/students/$ST1" '{"status":"WITHDRAWN"}')"; e2="$(errcode)"
  pass_if "students: open enrollment blocks delete and withdraw (409)" '[ "$c$e" = "409STUDENT_HAS_ACTIVE_ENROLLMENTS" ] && [ "$c2$e2" = "409STUDENT_HAS_ACTIVE_ENROLLMENTS" ]' "got $c $e / $c2 $e2"
  c="$(req "$TMP/SA" DELETE "/groups/$GR")"; e="$(errcode)"
  pass_if "groups: delete with open enrollments 409 GROUP_HAS_ACTIVE_ENROLLMENTS" '[ "$c$e" = "409GROUP_HAS_ACTIVE_ENROLLMENTS" ]' "got $c $e"

  # ---- Families: schedule view, staff endpoints refused
  c="$(req "$TMP/SA" POST "/guardians/$G1/account")"; G_PW="$(jget temporaryPassword)"; G_MAIL="$(jget account.username)"
  login "$G_MAIL" "$G_PW" "$TMP/G" >/dev/null
  sql "UPDATE users SET must_change_password = false WHERE username = :'u';" -v u="$G_MAIL"
  c="$(req "$TMP/G" GET "/students/$ST1/schedule")"
  pass_if "families: guardian sees the child's schedule with plan amount" '[ "$c" = "200" ] && [ "$(jget items.0.schedules.0.weekday)" = "MONDAY" ] && [ "$(jget items.0.feePlan.amount)" = "120.50" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req "$TMP/G" GET "/students/$ST2/schedule")"
  pass_if "families: another child's schedule is 404" '[ "$c" = "404" ]' "got $c"
  c1="$(req "$TMP/G" GET /enrollments)"; c2="$(req "$TMP/G" GET /groups)"; c3="$(req "$TMP/G" GET /fee-plans)"
  pass_if "families: /enrollments, /groups, /fee-plans are 403" '[ "$c1$c2$c3" = "403403403" ]' "got $c1 $c2 $c3"
  c="$(req "$TMP/G" PATCH "/guardians/$G1" '{"phone":"911111111"}')"; d="$(jget detail)"
  pass_if "guardians.manage: guardian refused at the guard on /guardians/:id (403)" '[ "$c" = "403" ] && [ "$d" = "Your role does not allow this action." ]' "got $c $d"

  # ---- End + delete group, audits
  c="$(req "$TMP/SA" POST "/enrollments/$EN/end" '{"reason":"Fin de ciclo"}')"
  c2="$(req "$TMP/SA" POST "/enrollments/$EN/end" '{}')"; e2="$(errcode)"
  pass_if "enrollments: end 200, ending twice 409 ENROLLMENT_ENDED" '[ "$c" = "200" ] && [ "$c2$e2" = "409ENROLLMENT_ENDED" ]' "got $c / $c2 $e2"
  c="$(req "$TMP/SA" DELETE "/groups/$GR")"
  pass_if "groups: delete after ending the enrollment 204" '[ "$c" = "204" ]' "got $c"
  aud="$(sql "SELECT count(DISTINCT entity) FROM audit_logs WHERE entity IN ('group','group_schedule','fee_plan','enrollment') AND (entity_id IN (:'g', :'p', :'e') OR (entity = 'group_schedule' AND site_id = :'s'));" -v g="$GR" -v p="$PLAN" -v e="$EN" -v s="$SITE_A")"
  pass_if "audit: group, schedule, fee plan and enrollment changes recorded" '[ "$aud" = "4" ]' "got $aud"
  ea="$(sql "SELECT after::text FROM audit_logs WHERE entity = 'enrollment' AND entity_id = :'e' AND action = 'CREATE';" -v e="$EN")"
  pass_if "audit: enrollment snapshot has ids/amounts only (no names)" '[ -n "$ea" ] && [[ $ea != *Mateo* ]]' "$(echo "$ea" | head -c 200)"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$G_PW" "$G_MAIL" "$SA_U" "alq_at=" "alq_rt="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors (the CHECK violation above is expected)"; tail -n 10 "$TMP/sql.err"; }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
for f in $API/src/modules/groups/groups.controller.ts $API/src/modules/fee-plans/fee-plans.controller.ts \
         $API/src/modules/enrollments/enrollments.controller.ts; do
  routes="$(grep -cE '@(Get|Post|Patch|Put|Delete)\(' "$f" 2>/dev/null)"; routes="${routes:-0}"
  perms="$(grep -cE "@Permission\('groups'" "$f" 2>/dev/null)"; perms="${perms:-0}"
  pass_if "$(basename "$f"): every route has @Permission('groups', …)" '[ "$routes" -gt 0 ] && [ "$routes" = "$perms" ]' "routes=$routes permissions=$perms"
  pass_if "$(basename "$f"): no @Public/@SelfService" '! grep -qE "@(Public|SelfService)\(" "$f"'
done
GC=$API/src/modules/guardians/guardians.controller.ts
pass_if "guardians: 6 staff-only writes declare guardians.manage, lookup search.read" '[ "$(grep -c "@Permission(.guardians., .manage.)" $GC)" = "6" ] && grep -B2 "@Permission(.search., .read.)" $GC | grep -q "lookup"'
pass_if "guardians: only /me keeps guardians.write" '[ "$(grep -c "@Permission(.guardians., .write.)" $GC)" = "1" ]'
pass_if "matrix: manage action, guardians.manage = managers" 'grep -q "manage: MANAGERS" packages/shared/src/permissions.ts && grep -qE "PERMISSION_ACTIONS = \[.*manage.*\] as const" packages/shared/src/permissions.ts'
pass_if "link route rate limited (guardian-link)" 'grep -q "guardian-link" $API/src/modules/students/student-links.controller.ts'
pass_if "enrollment create locks the student first (T01)" 'grep -q "await lockStudent(tx, ctx, input.studentId)" $API/src/modules/enrollments/enrollments.service.ts'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public only on auth, health and the local storage controller" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/health/health.controller.ts " ]' "$pub"
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in the API" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pass_if "shared B7 schemas are .strict()" '[ "$(grep -c "strict()" packages/shared/src/groups.ts)" -ge 4 ] && [ "$(grep -c "strict()" packages/shared/src/fee-plans.ts)" -ge 2 ] && [ "$(grep -c "strict()" packages/shared/src/enrollments.ts)" -ge 3 ]'
pass_if "money never parsed as a JS float in B7 code" '! grep -rnE "parseFloat|Number\(.*amount" $API/src/modules/fee-plans $API/src/modules/enrollments packages/shared/src/money.ts'
pass_if "no dependency changes (package.json / lockfile)" 'git diff --quiet HEAD -- package.json apps/api/package.json apps/web/package.json packages/shared/package.json packages/database/package.json pnpm-lock.yaml'
pass_if "applied migrations untouched (only the B7 one is new)" 'git diff --quiet HEAD -- $DBP/prisma/migrations && [ -z "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | grep -v 20261110000000_b7_groups_enrollments)" ]'
pass_if "schema.prisma unchanged" 'git diff --quiet HEAD -- $DBP/prisma/schema.prisma'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
