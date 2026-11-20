#!/usr/bin/env bash
# =============================================================================
# F6 verification (QR scanner /admin/escaner, attendance list /admin/asistencia, roll call
# /admin/asistencia/clase, QR + attendance history in the student record, on the B8/B10 API),
# run by the HUMAN from the repo root:
#   bash scripts/verify-f6.sh 2>&1 | tee verify-f6.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="5 6" bash scripts/verify-f6.sh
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
section "2. F6 FILES"
S=$WEB/src
A="$S/app/(admin)/admin"
L6=$S/lib/attendance
for f in "$A/escaner/page.tsx" "$A/escaner/scanner-screen.tsx" "$A/escaner/scanner-screen.spec.tsx" "$A/escaner/camera-view.tsx" \
         "$A/escaner/scan-result.tsx" "$A/asistencia/page.tsx" "$A/asistencia/attendance-screen.tsx" "$A/asistencia/attendance-row.tsx" \
         "$A/asistencia/roll-call-picker.tsx" "$A/asistencia/attendance.spec.tsx" "$A/asistencia/clase/page.tsx" "$A/asistencia/clase/roll-call.tsx" \
         "$A/alumnos/ficha/student-qr.tsx" "$A/alumnos/ficha/student-attendance.tsx" "$A/alumnos/ficha/student-qr.spec.tsx" \
         $S/components/attendance/manual-attendance-dialog.tsx $S/components/attendance/correction-dialog.tsx \
         $L6/attendance-api.ts $L6/qr-api.ts $L6/attendance-form.ts $L6/client-ref.ts $L6/labels.ts $L6/local-check.ts \
         $L6/qr-decoder.ts $L6/use-qr-camera.ts $L6/scan-outcome.ts $L6/roll-call-params.ts $L6/attendance.spec.ts \
         $S/test/attendance-fixtures.ts docs/modules/f6-scanner-attendance.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.8 (F6 changes, older notes kept)" 'grep -q "Versión 2.8" docs/ARQUITECTURA.md && grep -q "Cambios v2.8 (F6)" docs/ARQUITECTURA.md && grep -q "Cambios v2.7 (F5)" docs/ARQUITECTURA.md && grep -q "Implementado en F6" docs/ARQUITECTURA.md'
pass_if "F5 module doc closed (commit 4b92b8d, CI run)" 'grep -q "Status: CLOSED" docs/modules/f5-groups-enrollments.md && grep -q "4b92b8d" docs/modules/f5-groups-enrollments.md && grep -q "42739659667" docs/modules/f5-groups-enrollments.md'
pass_if "F6 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f6-scanner-attendance.md'
pass_if "sidebar: Escáner QR and Asistencias no longer Pronto (F7 still pending)" '! grep -q "pendingTask: '"'"'F6'"'"'" $S/lib/navigation/admin-nav.ts && grep -q "pendingTask: '"'"'F7'"'"'" $S/lib/navigation/admin-nav.ts'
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
if vitest_ok "$TMP/out" 297; then SUMMARY+=("PASS  web tests all passed, >= 297 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 297, all passed)"); fi
for f in scanner-screen.spec.tsx attendance.spec.tsx student-qr.spec.tsx attendance.spec.ts student-record.spec.tsx \
         group-record.spec.tsx admin-nav.spec.ts admin-shell.spec.tsx; do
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
U_SYS="smokef6.sys.$TS@example.com"; U_SITE="smokef6.site.$TS@example.com"; U_GEN="smokef6.gen.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"
D="${TS: -7}"
TODAY="$(TZ=America/Lima date +%F)"
PAST="$(TZ=America/Lima date -d "$TODAY -30 days" +%F)"
WD="$(TZ=America/Lima LC_ALL=C date +%A | tr '[:lower:]' '[:upper:]')"
OTHER_WD="$(TZ=America/Lima LC_ALL=C date -d "$TODAY +2 days" +%A | tr '[:lower:]' '[:upper:]')"
# A class open right now (Lima): from 10 min ago (not before 00:00) for 60 min (not past 23:59).
NOW_MIN=$((10#$(TZ=America/Lima date +%H) * 60 + 10#$(TZ=America/Lima date +%M)))
START=$(( NOW_MIN >= 10 ? NOW_MIN - 10 : 0 )); END=$(( START + 60 > 1439 ? 1439 : START + 60 ))
hm() { printf '%02d:%02d' $(( $1 / 60 )) $(( $1 % 60 )); }
SLOT_START="$(hm $START)"; SLOT_END="$(hm $END)"
echo "Lima now: $(TZ=America/Lima date '+%F %H:%M %A') -> class $WD $SLOT_START-$SLOT_END"
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h, cookies $TMP/jar
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$PW\"}"; }
# UUID v7 exactly like the web (lib/attendance/client-ref.ts).
uuid7() { node -e 'const t=Date.now();const b=require("crypto").randomBytes(16);b.writeUIntBE(t,0,6);b[6]=0x70|(b[6]&15);b[8]=0x80|(b[8]&63);const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
slot() { printf '{"weekday":"%s","startTime":"%s","endTime":"%s","location":null}' "$1" "$2" "$3"; }
group_body() { printf '{"siteId":"%s","name":"%s","capacity":20,"schedules":[%s]}' "$1" "$2" "$3"; }
new_student() {  # <siteId> <first> <doc> <guardianDoc> -> id
  req POST /students "{\"siteId\":\"$1\",\"firstName\":\"$2\",\"lastName\":\"Smokef6 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"$3\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$PAST\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef6\",\"documentType\":\"DNI\",\"documentNumber\":\"$4\",\"phone\":\"964123456\",\"email\":\"rosa6.$3@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}" >/dev/null
  jget id
}
# Same check as the scanner (lib/attendance/local-check.ts): @alq/shared verifyQrSignature.
verify_local() { node --input-type=module -e 'const s=await import(process.argv[1]);const q=s.parseQrPayload(process.argv[2]);process.stdout.write(q&&await s.verifyQrSignature(q,process.argv[3])?"valid":"invalid")' "$ROOT/packages/shared/dist/index.js" "$1" "$2"; }

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F6 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="Q${L}-01")"
  S2="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F6 Dos', 'Av. Prueba 2', 'San Borja', now()) RETURNING id;" -v c="Q${L}-02")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Seis', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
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
  tail -n 26 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: escaner, asistencia and asistencia/clase prerendered static" 'for r in /admin/escaner /admin/asistencia /admin/asistencia/clase; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F6 screens (Spanish) and the jsQR fallback" 'grep -rlq "Apunta la cámara al QR del alumno" $chunks && grep -rlq "Registrar asistencia manual" $chunks && grep -rlq "Lista de una clase" $chunks && grep -rlq "Generar QR nuevo" $chunks && grep -rlq "dontInvert" $chunks'
  pass_if "Permissions-Policy keeps camera=(self) only" 'grep -q "camera=(self), microphone=(), geolocation=()" $WEB/next.config.ts'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  ok=1; for p in /admin/escaner /admin/asistencia "/admin/asistencia/clase?grupo=0190a000-0000-7000-8000-000000000001"; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html" && ! grep -q "Smokef6" "$TMP/page.html"; } || ok=0; done
  pass_if "pages escaner, asistencia and asistencia/clase: 200 static shells, no data" '[ "$ok" = "1" ]'
  pass_if "pages send Permissions-Policy camera=(self)" 'grep -qi "permissions-policy: camera=(self)" "$TMP/page.h"'

  # ---- SITE_ADMIN: groups with a class now / another day, a plan, three students
  c="$(login "$U_SITE")"; pass_if "login SITE_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef6 plan $TS\",\"amount\":\"120.00\",\"billingMode\":\"ENROLLMENT_CYCLE\",\"dueDay\":null,\"sessionsPerCycle\":null}" >/dev/null; PLAN="$(jget id)"
  req POST /groups "$(group_body "$S1" "Smokef6 Ahora $TS" "$(slot "$WD" "$SLOT_START" "$SLOT_END")")" >/dev/null; GR="$(jget id)"
  req POST /groups "$(group_body "$S1" "Smokef6 Otro dia $TS" "$(slot "$OTHER_WD" 08:00 09:00)")" >/dev/null; GRX="$(jget id)"
  ST="$(new_student "$S1" Mateo "1$D" "4$D")"; ST2="$(new_student "$S1" Lucia "2$D" "5$D")"; ST3="$(new_student "$S1" Diego "3$D" "6$D")"
  c1="$(req POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"startDate\":\"$PAST\"}")"
  c2="$(req POST /enrollments "{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"startDate\":\"$PAST\"}")"
  c3="$(req POST /enrollments "{\"studentId\":\"$ST3\",\"groupId\":\"$GRX\",\"startDate\":\"$PAST\"}")"
  pass_if "setup: plan, group with a class now ($WD $SLOT_START-$SLOT_END), group of another day, 3 students enrolled" '[ -n "$PLAN" ] && [ -n "$GR" ] && [ -n "$GRX" ] && [ -n "$ST" ] && [ -n "$ST2" ] && [ -n "$ST3" ] && [ "$c1$c2$c3" = "201201201" ]' "plan=$PLAN gr=$GR grx=$GRX st=$ST/$ST2/$ST3 enroll=$c1/$c2/$c3"

  # ---- public key + QR (what the student record and the scanner use)
  c="$(req GET /qr/public-key)"; PK="$(jget publicKey)"
  pass_if "GET /qr/public-key -> Ed25519, raw 32-byte key (43 chars base64url)" '[ "$c" = "200" ] && [ "$(jget algorithm)" = "Ed25519" ] && [ "${#PK}" = "43" ]' "got $c $(head -c 160 "$TMP/res.json")"
  c="$(req GET "/students/$ST/qr")"; QR1="$(jget payload)"; SVG_START="$(jget svg | head -c 4)"
  pass_if "student QR -> payload ALQR1 + SVG, Cache-Control no-store" '[ "$c" = "200" ] && [[ $QR1 == ALQR1.* ]] && [ "$SVG_START" = "<svg" ] && grep -qi "cache-control: no-store" "$TMP/res.h"' "got $c"
  pass_if "the web local check (shared verifyQrSignature) accepts the API code with the API key" '[ "$(verify_local "$QR1" "$PK")" = "valid" ]'
  pass_if "the web local check refuses a tampered code (other version)" '[ "$(verify_local "${QR1/.1./.2.}" "$PK")" = "invalid" ]'

  # ---- scanner: exactly the web payload {qr, clientRef} + x-site-id
  REF="$(uuid7)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$REF\"}" "$S1")"
  pass_if "scan (form payload, x-site-id) -> 200 RECORDED PRESENT, photoUrl field, debt alert (overdue fee)" '[ "$c" = "200" ] && [ "$(jget result)" = "RECORDED" ] && [ "$(jget attendance.status)" = "PRESENT" ] && [ "$(jget debt.hasOverdue)" = "true" ] && grep -q "\"photoUrl\"" "$TMP/res.json"' "got $c $(head -c 300 "$TMP/res.json")"
  ATT="$(jget attendance.id)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$REF\"}" "$S1")"
  pass_if "\"Reintentar\" (same clientRef) -> 200 ALREADY_RECORDED, same row (never twice)" '[ "$c" = "200" ] && [ "$(jget result)" = "ALREADY_RECORDED" ] && [ "$(jget attendance.id)" = "$ATT" ]' "got $c $(jget result)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$(uuid7)\"}" "$S1")"
  pass_if "new reading of the same student -> ALREADY_RECORDED (\"Ya estaba registrado\")" '[ "$c" = "200" ] && [ "$(jget result)" = "ALREADY_RECORDED" ]' "got $c $(jget result)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$(uuid7)\"}")"
  pass_if "single-site SITE_ADMIN without x-site-id -> its own site (200, the scanner always sends it)" '[ "$c" = "200" ] && [ "$(jget attendance.site.id)" = "$S1" ]' "got $c $(jget code)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$(uuid7)\"}" "$S2")"
  pass_if "scan with a site the admin does not manage -> 403" '[ "$c" = "403" ]' "got $c $(jget code)"
  c="$(req POST /attendance/scan "{\"qr\":\"${QR1/.1./.2.}\",\"clientRef\":\"$(uuid7)\"}" "$S1")"
  pass_if "tampered code -> 400 QR_INVALID" '[ "$c" = "400" ] && [ "$(jget code)" = "QR_INVALID" ]' "got $c $(jget code)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$(uuid7)\",\"deviceName\":\"x\"}" "$S1")"
  pass_if "extra body fields -> 400 (strict schema; the web sends only qr + clientRef)" '[ "$c" = "400" ]' "got $c"
  c="$(req GET "/students/$ST3/qr")"; QR3="$(jget payload)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR3\",\"clientRef\":\"$(uuid7)\"}" "$S1")"
  pass_if "student without a class now -> 409 NO_CLASS_NOW with student, todaySlots, makeupCredits (manual record offered)" '[ "$c" = "409" ] && [ "$(jget code)" = "NO_CLASS_NOW" ] && [ "$(jget student.id)" = "$ST3" ] && [ -n "$(jget todaySlots)" ] && [ -n "$(jget makeupCredits)" ]' "got $c $(head -c 300 "$TMP/res.json")"

  # ---- QR rotation (student record)
  c="$(req POST "/students/$ST/qr/rotate" '{"reason":"perdió el celular"}')"; QR2="$(jget payload)"
  pass_if "rotate with reason (form payload) -> 200 version 2" '[ "$c" = "200" ] && [ "$(jget qrVersion)" = "2" ] && [ "$QR2" != "$QR1" ]' "got $c $(jget code)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$(uuid7)\"}" "$S1")"
  pass_if "old QR after rotation -> 409 QR_REVOKED (\"QR reemplazado\")" '[ "$c" = "409" ] && [ "$(jget code)" = "QR_REVOKED" ]' "got $c $(jget code)"
  c="$(req POST "/students/$ST/qr/rotate" '{"reason":"x"}')"
  pass_if "rotate reason of 1 char -> 400 (the dialog asks 3-200)" '[ "$c" = "400" ]' "got $c"

  # ---- manual record, correction, list, roll call, history
  MREF="$(uuid7)"
  MAN="{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"status\":\"EXCUSED\",\"notes\":\"Cita medica\",\"clientRef\":\"$MREF\"}"
  c="$(req POST /attendance "$MAN")"; MATT="$(jget id)"
  pass_if "manual record (dialog payload, no x-site-id) -> 201 EXCUSED MANUAL" '[ "$c" = "201" ] && [ "$(jget status)" = "EXCUSED" ] && [ "$(jget method)" = "MANUAL" ]' "got $c $(head -c 240 "$TMP/res.json")"
  c="$(req POST /attendance "$MAN")"
  pass_if "same dialog retried (same clientRef) -> no second row" '{ [ "$c" = "201" ] || [ "$c" = "200" ]; } && [ "$(jget id)" = "$MATT" ]' "got $c $(jget id)"
  c="$(req POST /attendance "${MAN/$MREF/$(uuid7)}")"
  pass_if "another manual record same student/group/day -> 409 ATTENDANCE_ALREADY_RECORDED" '[ "$c" = "409" ] && [ "$(jget code)" = "ATTENDANCE_ALREADY_RECORDED" ]' "got $c $(jget code)"
  c="$(req POST /attendance "{\"studentId\":\"$ST3\",\"groupId\":\"$GR\",\"status\":\"PRESENT\",\"notes\":\"Sin matricula\",\"clientRef\":\"$(uuid7)\"}")"
  pass_if "manual record in a group without enrollment -> 409 NOT_ENROLLED" '[ "$c" = "409" ] && [ "$(jget code)" = "NOT_ENROLLED" ]' "got $c $(jget code)"
  c="$(req PATCH "/attendance/$ATT" '{"status":"LATE","notes":"Llego tarde"}')"
  pass_if "correction (status changed + reason) -> 200 LATE" '[ "$c" = "200" ] && [ "$(jget status)" = "LATE" ] && [ "$(jget notes)" = "Llego tarde" ]' "got $c $(jget code)"
  c="$(req PATCH "/attendance/$ATT" '{"notes":"ok"}')"
  pass_if "correction with a 2-char reason -> 400 (the dialog asks 3-500)" '[ "$c" = "400" ]' "got $c"
  c="$(req GET "/attendance?page=1&pageSize=25&date=$TODAY&groupId=$GR" "" "$S1")"
  pass_if "list of the day (x-site-id = active site) -> 2 records" '[ "$c" = "200" ] && [ "$(jget total)" = "2" ]' "got $c total=$(jget total)"
  c="$(req GET "/attendance?page=1&pageSize=25&date=$TODAY" "" "$S2")"
  pass_if "list with a site the admin does not manage -> 403" '[ "$c" = "403" ]' "got $c"
  c="$(req GET "/attendance/session?groupId=$GR&date=$TODAY")"
  pass_if "roll call (no x-site-id) -> 2 students, LATE 1 + EXCUSED 1, PENDING 0" '[ "$c" = "200" ] && [ "$(jget students.length)" = "2" ] && [ "$(jget summary.LATE)" = "1" ] && [ "$(jget summary.EXCUSED)" = "1" ] && [ "$(jget summary.PENDING)" = "0" ]' "got $c $(jget summary)"
  c="$(req GET "/students/$ST/attendance?page=1&pageSize=10")"
  pass_if "student history -> 1 record with notes and recordedBy (staff view)" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.notes)" = "Llego tarde" ] && [ -n "$(jget items.0.recordedBy.id)" ]' "got $c $(head -c 200 "$TMP/res.json")"

  # ---- scope and read-only role
  c="$(login "$U_SYS")"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR2\",\"clientRef\":\"$(uuid7)\"}")"
  pass_if "SYSTEM_ADMIN scan without x-site-id -> 400 SITE_REQUIRED (the scanner asks for the site)" '[ "$c" = "400" ] && [ "$(jget code)" = "SITE_REQUIRED" ]' "got $c $(jget code)"
  req POST /groups "$(group_body "$S2" "Smokef6 Sitio dos $TS" "$(slot "$WD" "$SLOT_START" "$SLOT_END")")" >/dev/null; GR3="$(jget id)"
  c="$(login "$U_SITE")"
  c="$(req GET "/attendance/session?groupId=$GR3&date=$TODAY")"
  pass_if "SITE_ADMIN opens the roll call of another site's group -> 404 (\"No encontramos\")" '[ "$c" = "404" ]' "got $c"
  c="$(login "$U_GEN")"
  c="$(req GET "/attendance?page=1&pageSize=25&date=$TODAY" "" "$S1")"; c2="$(req GET "/students/$ST/qr")"
  c3="$(req POST /attendance/scan "{\"qr\":\"$QR2\",\"clientRef\":\"$(uuid7)\"}" "$S1")"; e3="$(jget code)"
  c4="$(req POST "/students/$ST/qr/rotate" '{}')"
  pass_if "GENERAL_ADMIN reads list (200) and QR (200) but cannot scan (403 READ_ONLY_ROLE) nor rotate (403)" '[ "$c$c2$c3$e3$c4" = "200200403READ_ONLY_ROLE403" ]' "got $c $c2 $c3 $e3 $c4"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef6%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef6%';" >/dev/null
  sql "UPDATE fee_plans SET is_active = false WHERE name LIKE 'Smokef6%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef6%';" >/dev/null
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
L6=$S/lib/attendance
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() (test helpers excluded)" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function / innerHTML" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web (public key comes from GET /qr/public-key)" '! grep -rn "NEXT_PUBLIC_" $S'
pass_if "QR SVG shown only as an <img> data URL (qrImageSrc), never cached (gcTime: 0)" 'grep -q "data:image/svg+xml;charset=utf-8," $L6/qr-api.ts && grep -q "gcTime: 0" $L6/qr-api.ts && grep -q "qrImageSrc(qr.data.svg)" "$A/alumnos/ficha/student-qr.tsx"'
cam="$(grep -rl "getUserMedia" $S | sort | tr '\n' ' ')"
pass_if "camera opened only in lib/attendance/use-qr-camera.ts (and released: track.stop)" '[ "$cam" = "$L6/use-qr-camera.ts " ] && [ "$(grep -c "track.stop()" $L6/use-qr-camera.ts)" -ge 2 ]' "$cam"
pass_if "jsqr loaded lazily (dynamic import) only by the decoder" '[ "$(grep -rl "jsqr" $S | grep -v "\.spec\." | tr "\n" " ")" = "$L6/qr-decoder.ts " ] && grep -q "await import('"'"'jsqr'"'"')" $L6/qr-decoder.ts'
sp="$(grep -rl "useSearchParams()" $S | grep -v "\.spec\." | sort | tr "\n" " ")"
pass_if "useSearchParams only on the reset page, the three records and the roll call (inside Suspense)" '[ "$sp" = "$A/alumnos/ficha/student-record.tsx $A/apoderados/ficha/guardian-record.tsx $A/asistencia/clase/roll-call.tsx $A/grupos/ficha/group-record.tsx $S/app/(auth)/restablecer-contrasena/reset-password-form.tsx " ] && grep -q "<Suspense" "$A/asistencia/clase/page.tsx"' "$sp"
pass_if "roll call reads its params only through readRollCallParams (UUID + ISO date)" 'grep -q "readRollCallParams(useSearchParams(), today)" "$A/asistencia/clase/roll-call.tsx"'
pass_if "x-site-id: active site on the list and groups, the scanner site on scan; nothing else" '[ "$(grep -c "siteId: siteId ?? undefined" $L6/attendance-api.ts)" = "2" ] && [ "$(grep -cE "^\s+siteId,$" $L6/attendance-api.ts)" = "1" ] && ! grep -n "siteId" $L6/qr-api.ts'
pass_if "every attendance write carries a UUID v7 clientRef from uuidv7()" 'grep -q "clientRef: uuidv7()" "$A/escaner/scanner-screen.tsx" && grep -q "clientRef: uuidv7()" $S/components/attendance/manual-attendance-dialog.tsx'
pass_if "write controls gated with can(attendance|qr, write)" 'grep -q "can(me.role, '"'"'attendance'"'"', '"'"'write'"'"')" "$A/escaner/scanner-screen.tsx" && grep -q "can(me.role, '"'"'attendance'"'"', '"'"'write'"'"')" "$A/asistencia/attendance-screen.tsx" && grep -q "can(me.role, '"'"'attendance'"'"', '"'"'write'"'"')" "$A/asistencia/clase/roll-call.tsx" && grep -q "can(me.role, '"'"'qr'"'"', '"'"'write'"'"')" "$A/alumnos/ficha/student-qr.tsx"'
pass_if "scan photo: safe URL check + no-referrer" 'grep -q "isSafePhotoUrl(student.photoUrl" "$A/escaner/scan-result.tsx" && grep -q "referrerPolicy=\"no-referrer\"" "$A/escaner/scan-result.tsx"'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
pass_if "changes only in apps/web, docs, pnpm-lock.yaml and scripts/verify-f6.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "^(apps/web/|docs/|pnpm-lock\.yaml$|scripts/verify-f6\.sh$|verify-f6\.log$|apply-f6\.sh$|lefthook\.yml$)")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE '^(apps/web/|docs/|pnpm-lock\.yaml$|scripts/verify-f6\.sh$|verify-f6\.log$|apply-f6\.sh$|lefthook\.yml$)' | tr '\n' ' ')"
pass_if "API, shared, database, workspace, turbo, next.config untouched" 'git diff --quiet HEAD -- apps/api packages pnpm-workspace.yaml package.json biome.json apps/web/next.config.ts turbo.json'
deps="$(git diff HEAD -- apps/web/package.json | grep -E "^[+-] " | tr -d ' ' | tr '\n' ' ')"
pass_if "only new dependency: jsqr 1.4.0 (exact pin)" '[ "$deps" = "+\"jsqr\":\"1.4.0\", " ]' "$deps"
lock="$(git diff HEAD -- pnpm-lock.yaml | grep -E "^[+-] " | grep -v "jsqr" | grep -vE "^\+ +(specifier|version): 1\.4\.0$|^\+ +resolution: \{integrity: sha512-dxLob7q65Xg2DvstYkRpkYtmKm2sPJ9oFhrhmudT1dZvNFFTlroai3AWSpLey/w5vMcLBXRgOJsbXpdN9HzU/A==\}$" || true)"
pass_if "lockfile: only the jsqr entries were added" '[ -z "$lock" ] && [ "$(git diff HEAD -- pnpm-lock.yaml | grep -c "^-")" = "1" ]' "$lock"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
