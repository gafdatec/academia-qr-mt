#!/usr/bin/env bash
# =============================================================================
# F5 verification (screens /admin/grupos (+ ficha), /admin/planes and the "Grupos y cuotas"
# section of the student record on the B7/B10 API: schedules, fee plans, enrollments with
# discount and billing anchor; site field makeupCreditDays), run by the HUMAN from the repo root:
#   bash scripts/verify-f5.sh 2>&1 | tee verify-f5.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), starts the built API on :4099 against the TEST database and a
# production build of the web on :3099 that proxies /api to it (smoke data gets unique names).
# At the end it deletes apps/web/.next (that build points to :4099; `pnpm dev` rebuilds).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
WEB=apps/web
DBP=packages/database
API_PORT=4099
WEB_PORT=3099
ORIGIN="http://localhost:$WEB_PORT"
BASE="$ORIGIN/api/v1"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'
# Sections to run (default all). Example: VERIFY_SECTIONS="5 6" bash scripts/verify-f5.sh
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6} "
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
echo; git log --oneline -3; echo; git status --short
fi

if want 2; then
section "2. F5 FILES"
S=$WEB/src
A="$S/app/(admin)/admin"
for f in "$A/grupos/page.tsx" "$A/grupos/groups-screen.tsx" "$A/grupos/groups-screen.spec.tsx" "$A/grupos/group-row.tsx" \
         "$A/grupos/group-create-dialog.tsx" "$A/grupos/group-form-fields.tsx" "$A/grupos/ficha/page.tsx" \
         "$A/grupos/ficha/group-record.tsx" "$A/grupos/ficha/group-record.spec.tsx" "$A/grupos/ficha/group-edit-dialog.tsx" \
         "$A/grupos/ficha/group-schedules.tsx" "$A/grupos/ficha/group-roster.tsx" "$A/planes/page.tsx" \
         "$A/planes/fee-plans-screen.tsx" "$A/planes/fee-plans-screen.spec.tsx" "$A/planes/fee-plan-dialog.tsx" \
         "$A/alumnos/ficha/student-enrollments.tsx" "$A/alumnos/ficha/student-enrollments.spec.tsx" "$A/alumnos/ficha/enroll-dialog.tsx" \
         $S/components/catalog/slot-fields.tsx $S/components/catalog/discount-fields.tsx $S/components/catalog/enrollment-actions.tsx \
         $S/components/catalog/enrollment-plan-dialog.tsx $S/components/catalog/enrollment-end-dialog.tsx \
         $S/lib/catalog/labels.ts $S/lib/catalog/links.ts $S/lib/catalog/refresh.ts $S/lib/catalog/groups-api.ts \
         $S/lib/catalog/fee-plans-api.ts $S/lib/catalog/enrollments-api.ts $S/lib/catalog/group-form.ts \
         $S/lib/catalog/schedule-form.ts $S/lib/catalog/fee-plan-form.ts $S/lib/catalog/enrollment-form.ts \
         $S/lib/catalog/catalog-forms.spec.ts $S/lib/catalog/enrollment-form.spec.ts $S/lib/catalog/labels.spec.ts \
         $S/test/catalog-fixtures.ts docs/modules/f5-groups-enrollments.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.7 (F5 changes, older notes kept)" 'grep -q "Versión 2.7" docs/ARQUITECTURA.md && grep -q "Cambios v2.7 (F5)" docs/ARQUITECTURA.md && grep -q "Cambios v2.6 (B10 + hosting)" docs/ARQUITECTURA.md && grep -q "Cambios v2.5 (F4)" docs/ARQUITECTURA.md && grep -q "Implementado en F5" docs/ARQUITECTURA.md'
pass_if "F4 module doc synced with the project copy (commit cc9fadb, CI run)" 'grep -q "Commit \`cc9fadb\`" docs/modules/f4-students-guardians.md && grep -q "42704864101" docs/modules/f4-students-guardians.md'
pass_if "B10 module doc closed (commit 6229b3f)" 'grep -q "Status: CLOSED" docs/modules/b10-billing.md && grep -q "6229b3f" docs/modules/b10-billing.md'
pass_if "F5 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f5-groups-enrollments.md'
pass_if "sidebar: Grupos no longer Pronto; Planes de cuota added (groups.read)" '! grep -q "pendingTask: '"'"'F5'"'"'" $S/lib/navigation/admin-nav.ts && grep -q "href: '"'"'/admin/planes'"'"'" $S/lib/navigation/admin-nav.ts'
pass_if "no apps/web/AGENTS.md (agentRules: false)" '[ ! -e "$WEB/AGENTS.md" ] && grep -q "agentRules: false" $WEB/next.config.ts'
big="$(find $S -name '*.ts' -o -name '*.tsx' | xargs wc -l | awk '$2 != "total" && $1 >= 300')"
pass_if "web source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules $WEB/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
step "build (root)"            pnpm build
step "web tests"               pnpm --filter @alq/web --fail-if-no-match test --reporter=default
if vitest_ok "$TMP/out" 271; then SUMMARY+=("PASS  web tests all passed, >= 271 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 271, all passed)"); fi
for f in groups-screen.spec.tsx group-record.spec.tsx fee-plans-screen.spec.tsx student-enrollments.spec.tsx \
         catalog-forms.spec.ts enrollment-form.spec.ts labels.spec.ts student-record.spec.tsx site-form.spec.ts admin-nav.spec.ts; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
fi

if want 4; then
section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
fi

if want 5; then
section "5. RUNTIME SMOKE (built API :$API_PORT on the TEST db, web :$WEB_PORT proxying /api)"
if [ -n "${VERIFY_PSQL_URL:-}" ]; then
  pgq() { psql -q -v ON_ERROR_STOP=1 -At "$VERIFY_PSQL_URL" "$@"; }
else
  pgq() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; }
fi
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)

TS="$(date +%s)"
PW="Smoke-${TS}-Clave9"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$PW" 2>"$TMP/hash.err")"
U_SYS="smokef5.sys.$TS@example.com"; U_SITE="smokef5.site.$TS@example.com"; U_GEN="smokef5.gen.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"
D="${TS: -7}"
ST1="1$D"; G1="4$D"
TODAY="$(TZ=America/Lima date +%F)"
ANCHOR="$(TZ=America/Lima date -d "$TODAY +10 days" +%F)"
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h, cookies $TMP/jar
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$PW\"}"; }
# Exactly what the forms send (lib/catalog/*-form.ts payload builders).
slot() { printf '{"weekday":"%s","startTime":"%s","endTime":"%s","location":null}' "$1" "$2" "$3"; }
group_body() {  # <siteId> <name> <minYear> <maxYear>
  printf '{"siteId":"%s","name":"%s","minBirthYear":%s,"maxBirthYear":%s,"capacity":20,"schedules":[%s,%s]}' "$1" "$2" "$3" "$4" "$(slot MONDAY 16:00 17:30)" "$(slot WEDNESDAY 16:00 17:30)"
}
enroll_body() {  # <studentId> <groupId> <planId> <allowOutOfCategory>
  printf '{"studentId":"%s","groupId":"%s","feePlanId":"%s","discountAmount":"0.00","discountPercent":20,"discountReason":"Smoke hermano","startDate":"%s","billingAnchorDate":"%s","allowOutOfCategory":%s}' "$1" "$2" "$3" "$TODAY" "$ANCHOR" "$4"
}

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F5 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="G${L}-01")"
  S2="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F5 Dos', 'Av. Prueba 2', 'San Borja', now()) RETURNING id;" -v c="G${L}-02")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Cinco', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
  ID_SYS="$(ins_user "$U_SYS" SYSTEM_ADMIN)"; ID_SITE="$(ins_user "$U_SITE" SITE_ADMIN)"; ID_GEN="$(ins_user "$U_GEN" GENERAL_ADMIN)"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: two temp sites, SYSTEM, GENERAL and a SITE_ADMIN of site 1 inserted (test db)" '[ -n "$S1" ] && [ -n "$S2" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ] && [ -n "$ID_GEN" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 24 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: grupos, grupos/ficha and planes prerendered static" 'for r in /admin/grupos /admin/grupos/ficha /admin/planes; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F5 screens (Spanish)" 'grep -rlq "Nuevo grupo" $chunks && grep -rlq "Agregar clase" $chunks && grep -rlq "Planes de cuota" $chunks && grep -rlq "Matricular fuera de su categoría" $chunks && grep -rlq "Vigencia de recuperaciones" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  ok=1; for p in /admin/grupos "/admin/grupos/ficha?id=0190a000-0000-7000-8000-000000000001" /admin/planes; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html" && ! grep -q "Smokef5" "$TMP/page.html"; } || ok=0; done
  pass_if "pages grupos (+ ficha) and planes: 200 static shells, no data" '[ "$ok" = "1" ]'

  # ---- SITE_ADMIN: fee plan, group + schedule, student, enrollments
  c="$(login "$U_SITE")"; pass_if "login SITE_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef5 plan $TS\",\"amount\":\"120.5\",\"billingMode\":\"ENROLLMENT_CYCLE\",\"dueDay\":null,\"sessionsPerCycle\":null}")"
  PLAN="$(jget id)"
  pass_if "create fee plan with the form payload (site in body, amount as text) -> 201, \"120.50\"" '[ "$c" = "201" ] && [ "$(jget amount)" = "120.50" ] && [ -n "$PLAN" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef5 float $TS\",\"amount\":120.5}")"
  pass_if "JSON number amount -> 400 (why the web sends text)" '[ "$c" = "400" ]' "got $c"
  c="$(req POST /groups "$(group_body "$S1" "Smokef5 Sub-12 $TS" 2014 2015)")"; GR="$(jget id)"
  pass_if "create group with two classes (form payload) -> 201, Monday first" '[ "$c" = "201" ] && [ "$(jget schedules.0.weekday)" = "MONDAY" ] && [ "$(jget schedules.1.weekday)" = "WEDNESDAY" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req POST /groups "$(group_body "$S1" "smokef5 sub-12 $TS" 2014 2015)")"
  pass_if "same name (case-insensitive) -> 409 GROUP_NAME_TAKEN (marked on the name)" '[ "$c" = "409" ] && [ "$(jget code)" = "GROUP_NAME_TAKEN" ]' "got $c $(jget code)"
  c="$(req POST /groups/$GR/schedules "$(slot MONDAY 17:00 18:00)")"
  pass_if "overlapping slot -> 409 SCHEDULE_OVERLAP (the form says it first)" '[ "$c" = "409" ] && [ "$(jget code)" = "SCHEDULE_OVERLAP" ]' "got $c $(jget code)"
  c="$(req POST /groups/$GR/schedules "$(slot MONDAY 17:30 19:00)")"
  pass_if "touching slot (17:30-19:00) -> 201 (allowed, like the form)" '[ "$c" = "201" ]' "got $c $(jget code)"
  SLOT="$(node -e 'const g=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write((g.schedules.find(s=>s.startTime==="17:30")||{}).id||"")' "$TMP/res.json")"
  c="$(req PATCH /groups/$GR/schedules/$SLOT '{"location":"Cancha 2"}')"
  pass_if "slot PATCH with the changed field only -> 200" '[ "$c" = "200" ]' "got $c $(jget code)"
  c="$(req DELETE /groups/$GR/schedules/$SLOT)"; pass_if "remove slot -> 204" '[ "$c" = "204" ]' "got $c"
  c="$(req POST /groups "$(group_body "$S1" "Smokef5 Sub-8 $TS" 2018 2019)")"; GR2="$(jget id)"
  c="$(req GET "/groups?page=1&pageSize=25&status=ACTIVE&q=Smokef5" "" "$S1")"
  pass_if "group list with x-site-id = its site -> both groups" '[ "$c" = "200" ] && [ "$(jget total)" = "2" ]' "got $c total=$(jget total)"

  c="$(req POST /students "{\"siteId\":\"$S1\",\"firstName\":\"Mateo\",\"lastName\":\"Smokef5 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"$ST1\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$TODAY\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef5\",\"documentType\":\"DNI\",\"documentNumber\":\"$G1\",\"phone\":\"964123456\",\"email\":\"rosa5.$TS@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}")"
  ST="$(jget id)"; pass_if "student for the smoke -> 201" '[ "$c" = "201" ] && [ -n "$ST" ]' "got $c $(jget code)"
  c="$(req POST /enrollments "$(enroll_body "$ST" "$GR" "$PLAN" false)")"; EN="$(jget id)"
  pass_if "enroll with 20 % + billing anchor (form payload, no x-site-id) -> 201" '[ "$c" = "201" ] && [ "$(jget discountPercent)" = "20" ] && [ "$(jget billingAnchorDate)" = "$ANCHOR" ] && [ "$(jget status)" = "ACTIVE" ]' "got $c $(head -c 240 "$TMP/res.json")"
  c="$(req POST /enrollments "$(enroll_body "$ST" "$GR2" "$PLAN" false)")"
  pass_if "group outside the birth years -> 409 STUDENT_OUT_OF_CATEGORY (checkbox in the form)" '[ "$c" = "409" ] && [ "$(jget code)" = "STUDENT_OUT_OF_CATEGORY" ]' "got $c $(jget code)"
  c="$(req POST /enrollments "$(enroll_body "$ST" "$GR2" "$PLAN" true)")"; EN2="$(jget id)"
  pass_if "same with allowOutOfCategory -> 201, outOfCategory true" '[ "$c" = "201" ] && [ "$(jget outOfCategory)" = "true" ]' "got $c $(jget code)"
  c="$(req POST /enrollments "$(enroll_body "$ST" "$GR" "$PLAN" false)")"
  pass_if "second open enrollment in the same group -> 409 ENROLLMENT_ALREADY_EXISTS" '[ "$c" = "409" ] && [ "$(jget code)" = "ENROLLMENT_ALREADY_EXISTS" ]' "got $c $(jget code)"
  c="$(req GET "/enrollments?page=1&pageSize=100&status=OPEN&studentId=$ST")"
  pass_if "student enrollments without x-site-id -> 2 open" '[ "$c" = "200" ] && [ "$(jget total)" = "2" ]' "got $c total=$(jget total)"
  c="$(req GET "/students/$ST/schedule")"
  pass_if "student schedule -> both groups with their slots" '[ "$c" = "200" ] && [ "$(jget items.length)" = "2" ] && [ -n "$(jget items.0.schedules.0.startTime)" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req PATCH "/enrollments/$EN" '{"discountAmount":"30","discountPercent":0,"discountReason":"Smoke beca"}')"
  pass_if "discount change sends both kinds (form payload) -> 200, S/ 30.00 and 0 %" '[ "$c" = "200" ] && [ "$(jget discountAmount)" = "30.00" ] && [ "$(jget discountPercent)" = "0" ]' "got $c $(jget code)"
  c="$(req PATCH "/enrollments/$EN" '{"discountAmount":"130.00","discountPercent":0,"discountReason":"Smoke beca"}')"
  pass_if "discount above the plan amount -> refused (the form checks it too)" '[ "$c" = "400" ] || [ "$c" = "409" ]' "got $c $(jget code)"
  c="$(req PATCH "/enrollments/$EN" '{"status":"PAUSED"}')"; pass_if "pause -> 200 PAUSED" '[ "$c" = "200" ] && [ "$(jget status)" = "PAUSED" ]' "got $c"
  c="$(req GET "/groups/$GR")"; pass_if "a paused enrollment keeps its place (openEnrollments 1)" '[ "$c" = "200" ] && [ "$(jget openEnrollments)" = "1" ]' "got $c $(jget openEnrollments)"
  c="$(req DELETE "/groups/$GR")"
  pass_if "delete group with open enrollments -> 409 GROUP_HAS_ACTIVE_ENROLLMENTS (button disabled)" '[ "$c" = "409" ] && [ "$(jget code)" = "GROUP_HAS_ACTIVE_ENROLLMENTS" ]' "got $c $(jget code)"
  c="$(req PATCH "/fee-plans/$PLAN" '{"billingMode":"CALENDAR_MONTH","dueDay":10,"sessionsPerCycle":null,"cycleDays":null}')"
  pass_if "plan mode change with open enrollments -> 409 FEE_PLAN_IN_USE (mode read-only)" '[ "$c" = "409" ] && [ "$(jget code)" = "FEE_PLAN_IN_USE" ]' "got $c $(jget code)"
  c="$(req POST "/enrollments/$EN/end" "{\"endDate\":\"$TODAY\",\"reason\":\"Smoke cambio de grupo\"}")"
  pass_if "end enrollment (form payload) -> 200 ENDED" '[ "$c" = "200" ] && [ "$(jget status)" = "ENDED" ]' "got $c $(jget code)"
  c="$(req POST "/enrollments/$EN/end" '{}')"; pass_if "end again -> 409 ENROLLMENT_ENDED (no menu)" '[ "$c" = "409" ] && [ "$(jget code)" = "ENROLLMENT_ENDED" ]' "got $c $(jget code)"
  c="$(req PATCH "/fee-plans/$PLAN" '{"isActive":false}')"; pass_if "archive plan -> 200 isActive false" '[ "$c" = "200" ] && [ "$(jget isActive)" = "false" ]' "got $c"
  c="$(req POST /enrollments "$(enroll_body "$ST" "$GR" "$PLAN" false)")"
  pass_if "archived plan cannot be chosen -> 409 FEE_PLAN_NOT_ACTIVE" '[ "$c" = "409" ] && [ "$(jget code)" = "FEE_PLAN_NOT_ACTIVE" ]' "got $c $(jget code)"
  c="$(req GET "/groups/not-a-uuid")"; pass_if "non-UUID group id -> 400 (the UI never sends it)" '[ "$c" = "400" ]' "got $c"

  # ---- SYSTEM_ADMIN: other site, site field; scope and read-only role
  c="$(login "$U_SYS")"
  c="$(req POST /groups "$(group_body "$S2" "Smokef5 Otro $TS" 2014 2015)")"; GR3="$(jget id)"
  pass_if "SYSTEM_ADMIN creates a group in site 2 -> 201" '[ "$c" = "201" ] && [ -n "$GR3" ]' "got $c $(jget code)"
  c="$(req PATCH "/sites/$S1" '{"makeupCreditDays":45}')"
  pass_if "site form field makeupCreditDays -> 200 (45)" '[ "$c" = "200" ] && [ "$(jget makeupCreditDays)" = "45" ]' "got $c $(jget code)"
  c="$(req PATCH "/sites/$S1" '{"makeupCreditDays":0}')"; pass_if "makeupCreditDays 0 -> 400 (form says 1 a 365)" '[ "$c" = "400" ]' "got $c"
  c="$(login "$U_SITE")"
  c="$(req GET "/groups/$GR3")"; pass_if "SITE_ADMIN opens a group of another site -> 404 (shown as not found)" '[ "$c" = "404" ]' "got $c"
  c="$(req GET "/groups?page=1&pageSize=100&status=ACTIVE" "" "$S2")"; pass_if "SITE_ADMIN lists groups of a site it does not manage -> refused" '[ "$c" = "403" ] || [ "$c" = "400" ]' "got $c $(jget code)"
  c="$(login "$U_GEN")"
  c="$(req GET "/groups/$GR")"; c2="$(req POST /groups "$(group_body "$S1" "Smokef5 Gen $TS" 2014 2015)")"; e="$(jget code)"
  pass_if "GENERAL_ADMIN reads a group (200) but cannot create (403 READ_ONLY_ROLE)" '[ "$c$c2$e" = "200403READ_ONLY_ROLE" ]' "got $c $c2 $e"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef5%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef5%';" >/dev/null
  sql "UPDATE fee_plans SET is_active = false WHERE name LIKE 'Smokef5%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef5%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id IN (:'a', :'b');" -v a="$S1" -v b="$S2" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"   # that build proxies to :$API_PORT
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
S=$WEB/src
A="$S/app/(admin)/admin"
C=$S/lib/catalog
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() (test helpers excluded)" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
sp="$(grep -rl "useSearchParams()" $S | grep -v "\.spec\." | sort | tr "\n" " ")"
pass_if "useSearchParams only on the reset page and the three records (inside Suspense)" '[ "$sp" = "$A/alumnos/ficha/student-record.tsx $A/apoderados/ficha/guardian-record.tsx $A/grupos/ficha/group-record.tsx $S/app/(auth)/restablecer-contrasena/reset-password-form.tsx " ] && grep -q "<Suspense" "$A/grupos/ficha/page.tsx"' "$sp"
pass_if "group record reads the id only through readRecordId (UUID check)" 'grep -q "readRecordId(useSearchParams())" "$A/grupos/ficha/group-record.tsx"'
pass_if "x-site-id: active site only on the two catalog lists; options with the record site; enrollments never" '[ "$(grep -c "siteId: siteId ?? undefined" $C/groups-api.ts)" = "1" ] && [ "$(grep -c "siteId: siteId ?? undefined" $C/fee-plans-api.ts)" = "1" ] && ! grep -n "siteId" $C/enrollments-api.ts && grep -q "useGroupOptions(student.site.id" "$A/alumnos/ficha/enroll-dialog.tsx" && grep -q "useFeePlanOptions(student.site.id" "$A/alumnos/ficha/enroll-dialog.tsx"'
pass_if "money never as floats (no parseFloat/toFixed/Number(amount) in catalog code)" '! grep -rnE "parseFloat|toFixed|Number\([a-zA-Z.]*[aA]mount" $C $S/components/catalog "$A/grupos" "$A/planes" "$A/alumnos/ficha/student-enrollments.tsx" "$A/alumnos/ficha/enroll-dialog.tsx" --include="*.ts" --include="*.tsx" --exclude="*.spec.*"'
pass_if "no Math.max/min on ISO dates (laterDate)" '! grep -rnE "Math\.(max|min)\(" $C $S/components/catalog'
pass_if "buttons inside the group create form are type=button" '[ "$(grep -c "type=\"button\"" "$A/grupos/group-create-dialog.tsx")" = "2" ]'
pass_if "write controls gated with can(groups, write)" 'grep -q "can(me.role, '"'"'groups'"'"', '"'"'write'"'"')" "$A/grupos/groups-screen.tsx" && grep -q "can(me.role, '"'"'groups'"'"', '"'"'write'"'"')" "$A/grupos/ficha/group-record.tsx" && grep -q "can(me.role, '"'"'groups'"'"', '"'"'write'"'"')" "$A/planes/fee-plans-screen.tsx" && grep -q "can(me.role, '"'"'groups'"'"', '"'"'write'"'"')" "$A/alumnos/ficha/student-record.tsx"'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
pass_if "forms never use z.union for optional inputs (Spanish errors via emptyOr)" '! grep -rn "z.union(\[" $S/lib/validation $S/lib/sites $S/lib/users $S/lib/people $C'
pass_if "changes only in apps/web, docs and scripts/verify-f5.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "^(apps/web/|docs/|scripts/verify-f5\.sh$|verify-f5\.log$|apply-f5\.sh$|lefthook\.yml$)")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE '^(apps/web/|docs/|scripts/verify-f5\.sh$|verify-f5\.log$|apply-f5\.sh$|lefthook\.yml$)' | tr '\n' ' ')"
pass_if "API, shared, database, workspace, turbo and lockfile untouched (no new deps)" 'git diff --quiet HEAD -- apps/api packages pnpm-workspace.yaml package.json biome.json pnpm-lock.yaml apps/web/package.json apps/web/next.config.ts turbo.json'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
