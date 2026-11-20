#!/usr/bin/env bash
# =============================================================================
# F9 verification (family portal on the existing API: /portal home with the guardian's children
# or the student's own record, /portal/alumno with schedule, month calendar of attendance,
# payments for guardians and makeup classes, /portal/qr with the QR kept on the phone for
# offline use, /portal/perfil with contact data and the image consent), run by the HUMAN from
# the repo root:
#   bash scripts/verify-f9.sh 2>&1 | tee verify-f9.log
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
S=$WEB/src
A="$S/app/(admin)/admin"
LO=$S/lib/offline

P="$S/app/(portal)/portal"
LP=$S/lib/portal

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is F8 (0f676da)" 'git merge-base --is-ancestor 0f676da HEAD'
fi

if want 2; then
section "2. F9 FILES"
for f in $LP/routes.ts $LP/calendar.ts $LP/family-qr-store.ts $LP/portal-api.ts $LP/profile-form.ts $LP/portal.spec.ts \
         $S/components/shell/portal-shell.tsx "$P/page.tsx" "$P/layout.tsx" "$P/portal-home.tsx" "$P/portal.spec.tsx" "$P/qr-profile.spec.tsx" $S/test/portal-fixtures.tsx \
         "$P/alumno/page.tsx" "$P/alumno/child-record.tsx" "$P/alumno/child-schedule.tsx" "$P/alumno/child-attendance.tsx" \
         "$P/alumno/child-billing.tsx" "$P/alumno/child-credits.tsx" "$P/qr/page.tsx" "$P/qr/qr-screen.tsx" \
         "$P/perfil/page.tsx" "$P/perfil/profile-screen.tsx" "$P/perfil/profile-consents.tsx" docs/modules/f9-portal.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "F1 placeholder header removed (PortalShell replaces it)" '[ ! -e $S/components/shell/app-header.tsx ] && ! grep -rq "app-header" $S'
pass_if "ARQUITECTURA bumped to v2.11 (F9 changes, older notes kept, decision 16)" 'grep -q "Versión 2.11" docs/ARQUITECTURA.md && grep -q "Cambios v2.11 (F9)" docs/ARQUITECTURA.md && grep -q "Cambios v2.10 (F8)" docs/ARQUITECTURA.md && grep -q "Implementado en F9" docs/ARQUITECTURA.md && grep -q "16. \*\*Portal de familias\*\*" docs/ARQUITECTURA.md'
pass_if "F8 module doc closed (commit 0f676da)" 'grep -q "Status: CLOSED" docs/modules/f8-billing.md && grep -q "0f676da" docs/modules/f8-billing.md'
pass_if "F9 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f9-portal.md'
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
if vitest_ok "$TMP/out" 395; then SUMMARY+=("PASS  web tests all passed, >= 395 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 395, all passed)"); fi
for f in portal.spec.ts portal.spec.tsx qr-profile.spec.tsx offline.spec.ts scanner-offline.spec.tsx offline-screens.spec.tsx auth-gate.spec.ts student-billing.spec.tsx; do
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
[ -f packages/shared/dist/index.js ] || (cd packages/shared && pnpm build >/dev/null 2>&1)

TS="$(date +%s)"
PW="Smoke-${TS}-Clave9"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$PW" 2>"$TMP/hash.err")"
U_SYS="smokef9.sys.$TS@example.com"; U_SITE="smokef9.site.$TS@example.com"; U_GEN="smokef9.gen.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"
D="${TS: -7}"
TODAY="$(TZ=America/Lima date +%F)"
PAST="$(TZ=America/Lima date -d "$TODAY -30 days" +%F)"
WD="$(TZ=America/Lima LC_ALL=C date +%A | tr '[:lower:]' '[:upper:]')"
OTHER_WD="$(TZ=America/Lima LC_ALL=C date -d "$TODAY +2 days" +%A | tr '[:lower:]' '[:upper:]')"
NOW_MIN=$((10#$(TZ=America/Lima date +%H) * 60 + 10#$(TZ=America/Lima date +%M)))
START=$(( NOW_MIN >= 10 ? NOW_MIN - 10 : 0 )); END=$(( START + 60 > 1439 ? 1439 : START + 60 ))
hm() { printf '%02d:%02d' $(( $1 / 60 )) $(( $1 % 60 )); }
SLOT_START="$(hm $START)"; SLOT_END="$(hm $END)"
echo "Lima now: $(TZ=America/Lima date '+%F %H:%M %A') -> class $WD $SLOT_START-$SLOT_END"
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$PW\"}"; }
uuid7() { node -e 'const t=Date.now();const b=require("crypto").randomBytes(16);b.writeUIntBE(t,0,6);b[6]=0x70|(b[6]&15);b[8]=0x80|(b[8]&63);const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
nowiso() { node -e 'process.stdout.write(new Date().toISOString())'; }
slot() { printf '{"weekday":"%s","startTime":"%s","endTime":"%s","location":null}' "$1" "$2" "$3"; }
group_body() { printf '{"siteId":"%s","name":"%s","capacity":20,"schedules":[%s]}' "$1" "$2" "$3"; }
login_as() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$2\"}"; }
new_student() {  # <siteId> <first> <doc> <guardianDoc> -> id ; guardian id in $TMP/guardian
  req POST /students "{\"siteId\":\"$1\",\"firstName\":\"$2\",\"lastName\":\"Smokef9 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"$3\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$PAST\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef9\",\"documentType\":\"DNI\",\"documentNumber\":\"$4\",\"phone\":\"964123456\",\"email\":\"rosa9.$3@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}" >/dev/null
  jget guardians.0.guardianId >"$TMP/guardian"
  jget id
}
MONTH_FROM="${TODAY%-*}-01"
MONTH_TO="$(TZ=America/Lima date -d "$MONTH_FROM +1 month -1 day" +%F)"
NEW_PW="Nueva-${TS}-Clave9"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F9 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="P${L}-01")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Nueve', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
  ID_SITE="$(ins_user "$U_SITE" SITE_ADMIN)"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: temp site and its SITE_ADMIN inserted (test db)" '[ -n "$S1" ] && [ -n "$ID_SITE" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 38 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: portal, portal/alumno, portal/qr and portal/perfil static; admin shells and /serwist/sw.js still there" 'for r in /portal /portal/alumno /portal/qr /portal/perfil /admin/escaner /admin/sincronizacion /admin/pagos /~offline; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F9 screens (Spanish)" 'grep -rlq "Código QR de asistencia" $chunks && grep -rlq "Copia guardada en este celular" $chunks && grep -rlq "Retirar y borrar fotos" $chunks && grep -rlq "Clases de recuperación" $chunks && grep -rlq "Puedes pagar en el local" $chunks && grep -rlq "Secciones del portal" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- static shells and the service worker
  ok=1; for p in /portal /portal/alumno /portal/qr /portal/perfil; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html"; } || ok=0; done
  pass_if "pages portal, portal/alumno, portal/qr and portal/perfil: 200 static shells without data" '[ "$ok" = "1" ] && ! grep -q "Smokef9" "$TMP/page.html"'
  c="$(curl -s -o "$TMP/sw.js" -w '%{http_code}' "$ORIGIN/serwist/sw.js")"
  pass_if "SW precaches /portal and /portal/qr (plus the scanner and the tray), never /api or the child record" '[ "$c" = "200" ] && grep -q "url:\"/portal\"" "$TMP/sw.js" && grep -q "url:\"/portal/qr\"" "$TMP/sw.js" && grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && grep -q "url:\"/admin/sincronizacion\"" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js" && ! grep -q "url:\"/portal/alumno" "$TMP/sw.js" && ! grep -q "url:\"/portal/perfil" "$TMP/sw.js"' "got $c"

  # ---- staff setup: plan, group with a class now, two families, accounts, one attendance
  c="$(login_as "$U_SITE" "$PW")"; pass_if "login SITE_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef9 Mensualidad $TS\",\"amount\":\"170\",\"billingMode\":\"ENROLLMENT_CYCLE\",\"dueDay\":null,\"sessionsPerCycle\":null}" >/dev/null; PLAN="$(jget id)"
  req POST /groups "$(group_body "$S1" "Smokef9 Ahora $TS" "$(slot "$WD" "$SLOT_START" "$SLOT_END")")" >/dev/null; GR="$(jget id)"
  ST="$(new_student "$S1" Mateo "1$D" "4$D")"; G1="$(cat "$TMP/guardian")"
  ST2="$(new_student "$S1" Lucia "2$D" "5$D")"; G2="$(cat "$TMP/guardian")"
  c1="$(req POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"discountAmount\":\"20.00\",\"discountPercent\":0,\"discountReason\":\"Hermanos\",\"startDate\":\"$PAST\"}")"
  c2="$(req POST /enrollments "{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"startDate\":\"$PAST\"}")"
  c3="$(req POST /attendance "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"status\":\"PRESENT\",\"notes\":\"Nota interna smokef9\",\"clientRef\":\"$(uuid7)\"}")"
  pass_if "setup: plan, group, Mateo (family 1) and Lucía (family 2) enrolled, Mateo present today with a staff note" '[ -n "$PLAN" ] && [ -n "$GR" ] && [ -n "$ST" ] && [ -n "$ST2" ] && [ -n "$G1" ] && [ -n "$G2" ] && [ "$c1$c2$c3" = "201201201" ]' "plan=$PLAN gr=$GR g1=$G1 codes=$c1/$c2/$c3 $(jget code)"
  c="$(req POST "/guardians/$G1/account")"; G_USER="$(jget account.username)"; G_TPW="$(jget temporaryPassword)"
  pass_if "guardian account -> 201 (login = email, one-time password)" '[ "$c" = "201" ] && [ "$G_USER" = "rosa9.1$D@example.com" ] && [ ${#G_TPW} -ge 12 ]' "got $c $(jget code)"
  c="$(req POST "/students/$ST/account")"; K_USER="$(jget account.username)"; K_TPW="$(jget temporaryPassword)"
  pass_if "student account -> 201 (login = document)" '[ "$c" = "201" ] && [ "$K_USER" = "1$D" ] && [ ${#K_TPW} -ge 12 ]' "got $c $(jget code)"
  req POST /auth/logout >/dev/null

  # ---- GUARDIAN, exactly like lib/portal/portal-api.ts (never x-site-id)
  c="$(login_as "$G_USER" "$G_TPW")"
  pass_if "guardian login with the temporary password -> 200 GUARDIAN, must change it" '[ "$c" = "200" ] && [ "$(jget role)" = "GUARDIAN" ] && [ "$(jget mustChangePassword)" = "true" ]' "got $c $(jget code)"
  c="$(req GET /students)"
  pass_if "before changing the password every portal request is refused (403 PASSWORD_CHANGE_REQUIRED)" '[ "$c" = "403" ] && [ "$(jget code)" = "PASSWORD_CHANGE_REQUIRED" ]' "got $c $(jget code)"
  c="$(req POST /auth/password/change "{\"currentPassword\":\"$G_TPW\",\"newPassword\":\"$NEW_PW\"}")"
  pass_if "guardian sets a password -> 204" '[ "$c" = "204" ]' "got $c $(jget code)"
  c="$(req GET '/students?page=1&pageSize=100')"
  pass_if "GET /students as guardian -> only their child" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.id)" = "$ST" ]' "got $c total=$(jget total)"
  c="$(req GET "/students/$ST")"
  pass_if "GET /students/:id -> 200 without staff notes or the portal account" '[ "$c" = "200" ] && [ -z "$(jget notes)" ] && [ -z "$(jget account)" ]' "got $c"
  c="$(req GET "/students/$ST/qr")"
  pass_if "GET /students/:id/qr -> 200 no-store, ALQR1 payload and an <svg> without scripts or external refs" '[ "$c" = "200" ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h" && [[ "$(jget payload)" == ALQR1.* ]] && [[ "$(jget svg)" == "<svg"* ]] && ! jget svg | grep -qiE "<script|href=|onload="' "got $c"
  c="$(req GET "/students/$ST/schedule")"
  pass_if "schedule -> the group, its slot and the fee for the guardian" '[ "$c" = "200" ] && [ "$(jget items.0.group.id)" = "$GR" ] && [ "$(jget items.0.schedules.0.startTime)" = "$SLOT_START" ] && [ "$(jget items.0.feePlan.amount)" = "170.00" ]' "got $c"
  c="$(req GET "/students/$ST/attendance?from=$MONTH_FROM&to=$MONTH_TO&page=1&pageSize=100")"
  pass_if "month of attendance (calendar request) -> today PRESENT, staff note and registrar hidden" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.sessionDate)" = "$TODAY" ] && [ "$(jget items.0.status)" = "PRESENT" ] && [ -z "$(jget items.0.notes)" ] && [ -z "$(jget items.0.recordedBy)" ] && ! grep -q "Nota interna" "$TMP/res.json"' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req GET "/students/$ST/billing")"
  pass_if "billing -> 200 for the guardian (net fee S/ 150.00, charges, no notes)" '[ "$c" = "200" ] && [ "$(jget enrollments.0.netMonthlyFee)" = "150.00" ] && [ -n "$(jget charges.0.id)" ]' "got $c $(jget code)"
  c="$(req GET "/students/$ST/makeup-credits")"; pass_if "makeup credits -> 200 (empty list)" '[ "$c" = "200" ] && [ "$(cat "$TMP/res.json")" = "[]" ]' "got $c"
  c1="$(req GET "/students/$ST2")"; c2="$(req GET "/students/$ST2/qr")"; c3="$(req GET "/students/$ST2/billing")"; c4="$(req GET "/students/$ST2/attendance")"; c5="$(req GET "/students/$ST2/schedule")"
  pass_if "another family's child: record, QR, billing, attendance and schedule -> 404" '[ "$c1$c2$c3$c4$c5" = "404404404404404" ]' "got $c1 $c2 $c3 $c4 $c5"
  c1="$(req POST /payments "{\"studentId\":\"$ST\",\"amount\":\"10.00\",\"method\":\"CASH\",\"clientRef\":\"$(uuid7)\"}")"
  c2="$(req POST "/students/$ST/qr/rotate" '{}')"; c3="$(req PATCH "/students/$ST" '{"firstName":"Otro"}')"
  c4="$(req POST /attendance "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"status\":\"PRESENT\",\"notes\":\"x y z\",\"clientRef\":\"$(uuid7)\"}")"
  c5="$(req GET /charges)"; c6="$(req GET /payments)"; c7="$(req GET /groups)"; c8="$(req GET /users)"
  pass_if "guardian cannot pay, rotate the QR, edit the student, record attendance or list staff data (403)" '[ "$c1$c2$c3$c4$c5$c6$c7$c8" = "403403403403403403403403" ]' "got $c1 $c2 $c3 $c4 $c5 $c6 $c7 $c8"
  c="$(req GET "/students?page=1&pageSize=100" "" "$S1")"
  pass_if "a forged x-site-id gives a guardian nothing more (403 or only their child)" '[ "$c" = "403" ] || { [ "$c" = "200" ] && [ "$(jget total)" = "1" ]; }' "got $c total=$(jget total)"

  # ---- Mi perfil
  c="$(req GET /guardians/me)"
  pass_if "GET /guardians/me -> own data and children, no staff account block" '[ "$c" = "200" ] && [ "$(jget id)" = "$G1" ] && [ "$(jget children.0.studentId)" = "$ST" ] && [ -z "$(jget account)" ]' "got $c"
  c="$(req PATCH /guardians/me '{"phone":"964555666","address":"Jr. Puno 123"}')"
  pass_if "PATCH /guardians/me (form payload: changed fields) -> 200" '[ "$c" = "200" ] && [ "$(jget phone)" = "964555666" ] && [ "$(jget address)" = "Jr. Puno 123" ]' "got $c $(jget code)"
  c1="$(req PATCH /guardians/me '{"firstName":"Otra"}')"; c2="$(req PATCH /guardians/me '{"email":"x@example.com"}')"; c3="$(req PATCH /guardians/me '{}')"; c4="$(req PATCH "/guardians/$G1" '{"phone":"964000000"}')"
  pass_if "identity, email and empty patches are refused (400); the staff route is closed (403)" '[ "$c1$c2$c3" = "400400400" ] && [ "$c4" = "403" ]' "got $c1 $c2 $c3 $c4"
  c1="$(req PATCH /guardians/me '{"imageConsent":true}')"; on="$(jget imageConsentAt)"; c2="$(req PATCH /guardians/me '{"imageConsent":false}')"; off="$(jget imageConsentAt)"
  pass_if "image consent: given then withdrawn (confirmed dialog payloads)" '[ "$c1$c2" = "200200" ] && [ -n "$on" ] && [ -z "$off" ]' "got $c1 $c2 on=$on off=$off"
  c1="$(req GET "/guardians/$G2")"; c2="$(req GET /guardians)"
  pass_if "a guardian never reads another guardian (404); the list holds only themselves" '[ "$c1" = "404" ] && [ "$c2" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.id)" = "$G1" ]' "got $c1 $c2 total=$(jget total)"
  req POST /auth/logout >/dev/null

  # ---- STUDENT account
  c="$(login_as "$K_USER" "$K_TPW")"; r="$(jget role)"
  c2="$(req POST /auth/password/change "{\"currentPassword\":\"$K_TPW\",\"newPassword\":\"$NEW_PW\"}")"
  pass_if "student login (document) and password change -> 200 STUDENT, 204" '[ "$c" = "200" ] && [ "$r" = "STUDENT" ] && [ "$c2" = "204" ]' "got $c $r $c2"
  c="$(req GET '/students?page=1&pageSize=100')"
  pass_if "GET /students as student -> only themselves" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.id)" = "$ST" ]' "got $c total=$(jget total)"
  c1="$(req GET "/students/$ST/qr")"; c2="$(req GET "/students/$ST/schedule")"; fee="$(jget items.0.feePlan)"; c3="$(req GET "/students/$ST/attendance?from=$MONTH_FROM&to=$MONTH_TO&page=1&pageSize=100")"; c4="$(req GET "/students/$ST/makeup-credits")"
  pass_if "student: QR, schedule without fees, attendance and credits -> 200" '[ "$c1$c2$c3$c4" = "200200200200" ] && [ -z "$fee" ]' "got $c1 $c2 $c3 $c4 fee=$fee"
  c1="$(req GET "/students/$ST/billing")"; c2="$(req GET /guardians/me)"; c3="$(req GET "/students/$ST2/qr")"
  pass_if "student: no money (403), no guardian profile (403), no other student (404) - the portal never asks for them" '[ "$c1$c2" = "403403" ] && [ "$c3" = "404" ]' "got $c1 $c2 $c3"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE users SET status = 'INACTIVE', deleted_at = now() WHERE username IN (:'g', :'k');" -v g="$G_USER" -v k="$K_USER" >/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef9%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef9%';" >/dev/null
  sql "UPDATE fee_plans SET is_active = false WHERE name LIKE 'Smokef9%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef9%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id = :'a';" -v a="$S1" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
PORTAL_SRC=("$P" "$LP" "$S/components/shell/portal-shell.tsx")
src_only() { grep -v '\.spec\.' || true; }
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch()" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function / innerHTML" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
idb="$(grep -rlE "indexedDB|from 'dexie'" $S | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "IndexedDB / Dexie only in lib/offline/db.ts" '[ "$idb" = "$LO/db.ts " ]' "$idb"
site="$(grep -rnE "siteId|x-site-id|useActiveSite|SITE_HEADER" "${PORTAL_SRC[@]}" | src_only | grep -vE "^[^:]+:[0-9]+: *(\*|//|/\*)" )"
pass_if "the portal never sends or reads a site (ownership scopes it in the API)" '[ -z "$site" ]' "$site"
writes="$(grep -rnE "method: '(POST|PUT|DELETE)'" "${PORTAL_SRC[@]}" | src_only)"
pass_if "the portal is read-only except PATCH /guardians/me (one write in lib/portal)" '[ -z "$writes" ] && [ "$(grep -rn "method: '"'"'PATCH'"'"'" "${PORTAL_SRC[@]}" | src_only | wc -l)" = "1" ] && grep -q "apiFetch<GuardianDto>('"'"'/guardians/me'"'"', { method: '"'"'PATCH'"'"', body: input })" $LP/portal-api.ts'
admin="$(grep -rnE "from '@/(components/(billing|attendance|catalog|offline)|lib/(users|sites|devices|search|dashboard|notifications|mocks))|\\(admin\\)|/admin/" "${PORTAL_SRC[@]}" | src_only)"
pass_if "portal screens import no admin dialogs, staff modules or /admin links" '[ -z "$admin" ]' "$admin"
pass_if "money is asked only for guardians (ChildBilling and the card badge), never for the STUDENT role" 'grep -q "{isGuardian ? (" "$P/alumno/child-record.tsx" && grep -q "useStudentAccount(showAccount ? student.id : null)" "$P/portal-home.tsx" && [ "$(grep -rln "useStudentAccount" "$P" | src_only | wc -l)" = "2" ]'
pass_if "QR copy: image and names only (no payload, no document), keyed by user, in lib/offline/db.ts v2" 'grep -q "this.version(2).stores({ familyQrs: '"'"'key, userId'"'"' })" $LO/db.ts && ! grep -qE "payload|documentNumber" $LP/family-qr-store.ts && grep -q "key: key(userId, owner.id)" $LP/family-qr-store.ts'
pass_if "QR copy wiped on logout and when another user signs in; dropped on 403/404; pruned at home" '[ "$(grep -c "db.familyQrs" $LO/session-cache.ts)" -ge 5 ] && grep -q "await db.familyQrs.where('"'"'userId'"'"').notEqual(me.id).delete();" $LO/session-cache.ts && grep -q "if (isApiError(error) && error.status !== 401) await deleteFamilyQr(userId, owner.id);" $LP/portal-api.ts && grep -q "void pruneFamilyQrs(" $LP/portal-api.ts'
pass_if "QR is rendered as an <img> data URL (qrImageSrc), never as markup" 'grep -q "qrImageSrc(qr.svg)" "$P/qr/qr-screen.tsx" && ! grep -rqE "<svg|dangerously" "$P/qr"'
pass_if "offline session: 72 h staff unchanged, 30 days families, only /portal/qr opens with it" 'grep -q "OFFLINE_SESSION_MAX_AGE_MS = 72 \* 60 \* 60 \* 1000" $LO/session-cache.ts && grep -q "FAMILY_OFFLINE_SESSION_MAX_AGE_MS = 30 \* 24 \* 60 \* 60 \* 1000" $LO/session-cache.ts && grep -q "FAMILY_OFFLINE_ROUTE = '"'"'/portal/qr'"'"'" $LO/session-cache.ts && grep -q "offlineSession && !isFamilyOfflineRoute(pathname) ? <PortalOfflineNotice /> : children" $S/components/shell/portal-shell.tsx && grep -q "OFFLINE_ROUTES = \[.*/admin/escaner.*/admin/sincronizacion.*\]" $LO/session-cache.ts'
pass_if "precached QR page has no query string (student in the hash, UUID only)" 'grep -q "{ url: '"'"'/portal/qr'"'"', revision }" "$S/app/serwist/[path]/route.ts" && grep -q "\${PORTAL_QR_HREF}#" $LP/routes.ts && grep -q "Id.safeParse" $LP/routes.ts && ! grep -q "useSearchParams" "$P/qr/qr-screen.tsx"'
pass_if "child record id validated as a UUID before any request (readRecordId)" 'grep -q "readRecordId(useSearchParams())" "$P/alumno/child-record.tsx" && grep -q "if (id === null) return <ChildNotFound />;" "$P/alumno/child-record.tsx"'
pass_if "profile: image consent only through the confirmed dialog; the form sends phone, address, notifyByEmail" 'grep -q "{ imageConsent: !granted }" "$P/perfil/profile-consents.tsx" && grep -q "<ConfirmDialog" "$P/perfil/profile-consents.tsx" && ! grep -q "imageConsent" $LP/profile-form.ts && [ "$(grep -cE "^  (phone|address|notifyByEmail): " $LP/profile-form.ts)" = "3" ] && ! grep -qE "^  (firstName|lastName|email|documentNumber): " $LP/profile-form.ts'
pass_if "signed photo URL: checked, no-referrer" 'grep -q "isSafePhotoUrl(photo.data.url, window.location.origin)" "$P/alumno/child-record.tsx" && grep -q "referrerPolicy=\"no-referrer\"" "$P/alumno/child-record.tsx"'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
ALLOWED='^(apps/web/|docs/|scripts/verify-f9\.sh$|verify-f9\.log$|apply-f9\.sh$)'
pass_if "changes only in apps/web, docs and scripts/verify-f9.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "API, shared, database, root config, web package.json, lockfile and next.config untouched (no new deps)" 'git diff --quiet HEAD -- apps/api packages package.json pnpm-lock.yaml pnpm-workspace.yaml biome.json turbo.json apps/web/package.json apps/web/next.config.ts'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
