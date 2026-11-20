#!/usr/bin/env bash
# =============================================================================
# F7 verification (offline mode: service worker, IndexedDB queue, hybrid scanner, offline
# session, sync tray /admin/sincronizacion, devices /admin/dispositivos), run by the HUMAN from
# the repo root:
#   bash scripts/verify-f7.sh 2>&1 | tee verify-f7.log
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

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short
pass_if "base is F6 (b5d2ec4)" 'git merge-base --is-ancestor b5d2ec4 HEAD'
fi

if want 2; then
section "2. F7 FILES"
for f in $LO/db.ts $LO/events.ts $LO/session-cache.ts $LO/device.ts $LO/roster.ts $LO/use-site-roster.ts $LO/evaluate.ts \
         $LO/capture.ts $LO/queue.ts $LO/sync.ts $LO/offline-context.tsx $LO/online.ts $LO/labels.ts $LO/use-commands.ts \
         $LO/offline.spec.ts $LO/sync.spec.ts $S/lib/devices/devices-api.ts $S/sw.ts "$S/app/serwist/[path]/route.ts" \
         "$S/app/~offline/page.tsx" $S/app/manifest.ts \
         "$A/escaner/scanner.tsx" "$A/escaner/offline-result.tsx" "$A/escaner/recent-scans.tsx" "$A/escaner/roster-status.tsx" \
         "$A/escaner/result-card.tsx" "$A/escaner/scanner-offline.spec.tsx" "$A/sincronizacion/page.tsx" \
         "$A/sincronizacion/sync-screen.tsx" "$A/sincronizacion/command-row.tsx" "$A/dispositivos/page.tsx" \
         "$A/dispositivos/devices-screen.tsx" $S/components/offline/sync-chip.tsx $S/components/offline/offline-only-notice.tsx \
         $S/components/offline/offline-manual-dialog.tsx $S/components/offline/offline-screens.spec.tsx \
         $S/test/offline-fixtures.ts docs/modules/f7-offline.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.9 (F7 changes, older notes kept, decision 13)" 'grep -q "Versión 2.9" docs/ARQUITECTURA.md && grep -q "Cambios v2.9 (F7)" docs/ARQUITECTURA.md && grep -q "Cambios v2.8 (F6)" docs/ARQUITECTURA.md && grep -q "Implementado en F7" docs/ARQUITECTURA.md && grep -q "13. \*\*Modo offline en la web\*\*" docs/ARQUITECTURA.md'
pass_if "F6 module doc closed (commit b5d2ec4, CI run)" 'grep -q "Status: CLOSED" docs/modules/f6-scanner-attendance.md && grep -q "b5d2ec4" docs/modules/f6-scanner-attendance.md && grep -q "42746452145" docs/modules/f6-scanner-attendance.md'
pass_if "F7 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f7-offline.md'
pass_if "sidebar: Dispositivos no longer Pronto, Sincronización added (F8 billing still pending)" '! grep -q "pendingTask: '"'"'F7'"'"'" $S/lib/navigation/admin-nav.ts && grep -q "/admin/sincronizacion" $S/lib/navigation/admin-nav.ts && grep -q "pendingTask: '"'"'F8'"'"'" $S/lib/navigation/admin-nav.ts'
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
if vitest_ok "$TMP/out" 325; then SUMMARY+=("PASS  web tests all passed, >= 325 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 325, all passed)"); fi
for f in offline.spec.ts sync.spec.ts scanner-offline.spec.tsx offline-screens.spec.tsx scanner-screen.spec.tsx \
         admin-nav.spec.ts admin-shell.spec.tsx; do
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
U_SYS="smokef7.sys.$TS@example.com"; U_SITE="smokef7.site.$TS@example.com"; U_GEN="smokef7.gen.$TS@example.com"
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
new_student() {  # <siteId> <first> <doc> <guardianDoc> -> id
  req POST /students "{\"siteId\":\"$1\",\"firstName\":\"$2\",\"lastName\":\"Smokef7 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"$3\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$PAST\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef7\",\"documentType\":\"DNI\",\"documentNumber\":\"$4\",\"phone\":\"964123456\",\"email\":\"rosa7.$3@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}" >/dev/null
  jget id
}

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F7 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="R${L}-01")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Siete', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
  ID_SYS="$(ins_user "$U_SYS" SYSTEM_ADMIN)"; ID_SITE="$(ins_user "$U_SITE" SITE_ADMIN)"; ID_GEN="$(ins_user "$U_GEN" GENERAL_ADMIN)"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: temp site, SYSTEM, GENERAL and a SITE_ADMIN of the site inserted (test db)" '[ -n "$S1" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ] && [ -n "$ID_GEN" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 34 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: sincronizacion, dispositivos and ~offline static; /serwist/sw.js generated" 'for r in /admin/sincronizacion /admin/dispositivos /~offline /manifest.webmanifest; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F7 screens (Spanish)" 'grep -rlq "uardado sin conexi" $chunks && grep -rlq "Esta pantalla necesita Internet" $chunks && grep -rlq "Registro manual sin conexión" $chunks && grep -rlq "Bloquear dispositivo" $chunks && grep -rlq "Sincronizar ahora" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- service worker + PWA manifest
  c="$(curl -s -D "$TMP/sw.h" -o "$TMP/sw.js" -w '%{http_code}' "$ORIGIN/serwist/sw.js")"
  pass_if "GET /serwist/sw.js -> 200 javascript with Service-Worker-Allowed: /" '[ "$c" = "200" ] && grep -qi "content-type: application/javascript" "$TMP/sw.h" && grep -qi "service-worker-allowed: /" "$TMP/sw.h"' "got $c"
  pass_if "SW precaches the offline shells and _next/static, never an /api URL" 'grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && grep -q "url:\"/admin/sincronizacion\"" "$TMP/sw.js" && grep -q "url:\"/~offline\"" "$TMP/sw.js" && grep -q "url:\"/_next/static/" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js"'
  n="$(grep -o 'url:"/_next/static/' "$TMP/sw.js" | wc -l)"; echo "precache entries under /_next/static: $n"
  c="$(curl -s -o "$TMP/manifest.json" -w '%{http_code}' "$ORIGIN/manifest.webmanifest")"
  pass_if "manifest.webmanifest -> 200, standalone, start_url /admin/escaner" '[ "$c" = "200" ] && grep -q "\"start_url\":\"/admin/escaner\"" "$TMP/manifest.json" && grep -q "\"display\":\"standalone\"" "$TMP/manifest.json"' "got $c"
  ok=1; for p in /admin/sincronizacion /admin/dispositivos; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html" && grep -q 'rel="manifest"' "$TMP/page.html"; } || ok=0; done
  pass_if "pages sincronizacion and dispositivos: 200 static shells with the manifest link" '[ "$ok" = "1" ]'
  c="$(page /~offline)"; pass_if "/~offline fallback page -> 200" '[ "$c" = "200" ] && grep -q "Sin conexión" "$TMP/page.html"' "got $c"

  # ---- SITE_ADMIN: class now, another day, students
  c="$(login "$U_SITE")"; pass_if "login SITE_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  req POST /groups "$(group_body "$S1" "Smokef7 Ahora $TS" "$(slot "$WD" "$SLOT_START" "$SLOT_END")")" >/dev/null; GR="$(jget id)"
  req POST /groups "$(group_body "$S1" "Smokef7 Otro dia $TS" "$(slot "$OTHER_WD" 08:00 09:00)")" >/dev/null; GRX="$(jget id)"
  ST="$(new_student "$S1" Mateo "1$D" "4$D")"; ST2="$(new_student "$S1" Lucia "2$D" "5$D")"; ST3="$(new_student "$S1" Diego "3$D" "6$D")"
  c1="$(req POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"startDate\":\"$PAST\"}")"
  c2="$(req POST /enrollments "{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"startDate\":\"$PAST\"}")"
  c3="$(req POST /enrollments "{\"studentId\":\"$ST3\",\"groupId\":\"$GRX\",\"startDate\":\"$PAST\"}")"
  pass_if "setup: group with a class now ($WD $SLOT_START-$SLOT_END), group of another day, 3 students enrolled" '[ -n "$GR" ] && [ -n "$GRX" ] && [ -n "$ST" ] && [ -n "$ST2" ] && [ -n "$ST3" ] && [ "$c1$c2$c3" = "201201201" ]' "gr=$GR grx=$GRX enroll=$c1/$c2/$c3"

  # ---- device registration + roster exactly like lib/offline (device.ts, roster.ts)
  DEV="$(uuid7)"
  c="$(req POST /devices "{\"id\":\"$DEV\",\"label\":\"Chrome · Android\",\"siteId\":\"$S1\"}")"
  pass_if "POST /devices (web payload: UUID v7 + label + siteId) -> 200" '[ "$c" = "200" ] && [ "$(jget id)" = "$DEV" ]' "got $c $(jget code)"
  c="$(req POST /devices "{\"id\":\"$DEV\",\"label\":\"Chrome · Android\",\"siteId\":\"$S1\"}")"
  pass_if "re-register the same device -> 200 (idempotent)" '[ "$c" = "200" ]' "got $c"
  c="$(req GET "/offline/roster?deviceId=$DEV" "" "$S1")"; CURSOR="$(jget cursor)"
  pass_if "GET /offline/roster (x-site-id) -> full copy: 3 students, Ed25519 qrKey, no-store, no guardians" '[ "$c" = "200" ] && [ "$(jget full)" = "true" ] && [ "$(jget studentIds.length)" = "3" ] && [ "$(jget qrKey.algorithm)" = "Ed25519" ] && grep -qi "cache-control: no-store" "$TMP/res.h" && ! grep -q "Rosa" "$TMP/res.json"' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req GET "/offline/roster?deviceId=$DEV&since=$CURSOR" "" "$S1")"
  pass_if "roster delta with since=cursor -> full:false, studentIds still complete" '[ "$c" = "200" ] && [ "$(jget full)" = "false" ] && [ "$(jget studentIds.length)" = "3" ]' "got $c $(jget code)"

  # ---- hybrid: online scan with deviceId, then the SAME clientRef through the queue
  c="$(req GET "/students/$ST/qr")"; QR1="$(jget payload)"
  c="$(req GET "/students/$ST3/qr")"; QR3="$(jget payload)"
  REF="$(uuid7)"
  c="$(req POST /attendance/scan "{\"qr\":\"$QR1\",\"clientRef\":\"$REF\",\"deviceId\":\"$DEV\"}" "$S1")"
  pass_if "online scan with the registered deviceId -> 200 RECORDED" '[ "$c" = "200" ] && [ "$(jget result)" = "RECORDED" ]' "got $c $(jget code)"
  NOW="$(nowiso)"; MREF="$(uuid7)"; CREF="$(uuid7)"
  batch() {  # <deviceNow>: the queued commands of lib/offline/sync.ts toWire(), captured at $NOW
    printf '{"deviceId":"%s","deviceNow":"%s","commands":[%s,%s,%s]}' "$DEV" "$1" \
      "{\"clientRef\":\"$REF\",\"type\":\"ATTENDANCE_SCAN\",\"capturedAt\":\"$NOW\",\"payload\":{\"qr\":\"$QR1\"}}" \
      "{\"clientRef\":\"$MREF\",\"type\":\"ATTENDANCE_MANUAL\",\"capturedAt\":\"$NOW\",\"payload\":{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"status\":\"PRESENT\",\"notes\":\"Olvidó su celular\"}}" \
      "{\"clientRef\":\"$CREF\",\"type\":\"ATTENDANCE_SCAN\",\"capturedAt\":\"$NOW\",\"payload\":{\"qr\":\"$QR3\"}}"
  }
  c="$(req POST /offline/sync "$(batch "$NOW")" "$S1")"
  pass_if "sync (web wire format): same clientRef as the online scan -> duplicate; manual -> applied; no class -> conflict NO_CLASS_NOW" '[ "$c" = "200" ] && [ "$(jget results.0.outcome)" = "duplicate" ] && [ "$(jget results.1.outcome)" = "applied" ] && [ "$(jget results.2.outcome)" = "conflict" ] && [ "$(jget results.2.code)" = "NO_CLASS_NOW" ] && [ "$(jget results.1.clientRef)" = "$MREF" ]' "got $c $(head -c 400 "$TMP/res.json")"
  c="$(req POST /offline/sync "$(batch "$(nowiso)")" "$S1")"
  pass_if "the same batch sent again (cut by the network) -> nothing applied twice" '[ "$c" = "200" ] && [ "$(jget summary.applied)" = "0" ] && [ "$(jget summary.duplicate)" = "2" ]' "got $c $(jget summary)"
  c="$(req GET "/attendance?page=1&pageSize=25&date=$TODAY&groupId=$GR" "" "$S1")"
  pass_if "list of the day: 2 records (online scan + offline manual), the manual one flagged capturedOffline" '[ "$c" = "200" ] && [ "$(jget total)" = "2" ] && grep -q "\"capturedOffline\":true" "$TMP/res.json"' "got $c total=$(jget total)"
  c="$(req GET "/devices?page=1&pageSize=25&includeRevoked=false")"
  pass_if "GET /devices as SITE_ADMIN -> its device with lastSyncAt" '[ "$c" = "200" ] && [ "$(jget items.0.id)" = "$DEV" ] && [ -n "$(jget items.0.lastSyncAt)" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req POST "/devices/$DEV/revoke")"
  pass_if "SITE_ADMIN cannot revoke (the screen hides the button) -> 403" '[ "$c" = "403" ]' "got $c"

  # ---- read-only role and revocation
  c="$(login "$U_GEN")"
  c="$(req GET "/devices?page=1&pageSize=25&includeRevoked=false")"; c2="$(req POST "/devices/$DEV/revoke")"
  c3="$(req GET "/offline/roster?deviceId=$DEV" "" "$S1")"
  pass_if "GENERAL_ADMIN lists devices (200) but cannot revoke (403) nor download a roster (403)" '[ "$c$c2$c3" = "200403403" ]' "got $c $c2 $c3"
  c="$(login "$U_SYS")"
  c="$(req POST "/devices/$DEV/revoke")"
  pass_if "SYSTEM_ADMIN revokes the device -> 200 revokedAt" '[ "$c" = "200" ] && [ -n "$(jget revokedAt)" ]' "got $c $(jget code)"
  c="$(login "$U_SITE")"
  c="$(req POST /offline/sync "{\"deviceId\":\"$DEV\",\"deviceNow\":\"$(nowiso)\",\"commands\":[{\"clientRef\":\"$(uuid7)\",\"type\":\"ATTENDANCE_SCAN\",\"capturedAt\":\"$(nowiso)\",\"payload\":{\"qr\":\"$QR1\"}}]}" "$S1")"
  pass_if "revoked device: sync -> 403 DEVICE_REVOKED (the web marks it and stops)" '[ "$c" = "403" ] && [ "$(jget code)" = "DEVICE_REVOKED" ]' "got $c $(jget code)"
  c="$(req GET "/offline/roster?deviceId=$DEV" "" "$S1")"; e="$(jget code)"
  c2="$(req POST /devices "{\"id\":\"$DEV\",\"label\":\"Chrome · Android\"}")"; e2="$(jget code)"
  pass_if "revoked device: roster and re-registration -> 403 DEVICE_REVOKED" '[ "$c$e$c2$e2" = "403DEVICE_REVOKED403DEVICE_REVOKED" ]' "got $c $e $c2 $e2"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef7%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef7%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef7%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id = :'a';" -v a="$S1" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() (the SW never fetches by hand)" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function / innerHTML" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
idb="$(grep -rlE "indexedDB|from 'dexie'" $S | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "IndexedDB / Dexie only in lib/offline/db.ts" '[ "$idb" = "$LO/db.ts " ]' "$idb"
pass_if "SW: /api and RSC network-only, no skipWaiting, offline fallback" 'grep -q "startsWith('"'"'/api/'"'"')" $S/sw.ts && grep -q "request.headers.get('"'"'RSC'"'"') === '"'"'1'"'"'" $S/sw.ts && [ "$(grep -c "new NetworkOnly()" $S/sw.ts)" = "2" ] && ! grep -q "skipWaiting" <(grep -v "^ \*" $S/sw.ts) && grep -q "/~offline" $S/sw.ts'
pass_if "SW registration: production only, no reload on online, no caching of every visited URL" 'grep -q "reloadOnOnline={false}" $S/app/providers.tsx && grep -q "cacheOnNavigation={false}" $S/app/providers.tsx && grep -q "process.env.NODE_ENV !== '"'"'production'"'"'" $S/app/providers.tsx'
pass_if "offline session: 72 h, only roles with attendance write, only on NETWORK_ERROR" 'grep -q "72 \* 60 \* 60 \* 1000" $LO/session-cache.ts && grep -q "can(me.role, '"'"'attendance'"'"', '"'"'write'"'"')" $LO/session-cache.ts && grep -q "error.code === '"'"'NETWORK_ERROR'"'"'" $S/lib/auth/session.ts'
pass_if "offline session renders only the scanner and the sync tray" 'grep -q "OFFLINE_ROUTES = \[.*/admin/escaner.*/admin/sincronizacion.*\]" $LO/session-cache.ts && grep -q "offlineSession && !isOfflineRoute(pathname)" $S/components/shell/admin-shell.tsx'
pass_if "logout wipes the phone session and rosters (forgetUserData) and keeps the queue" 'grep -q "await forgetUserData(me?.id ?? null)" $S/lib/auth/session.ts && ! grep -q "commands" <(sed -n "/export async function forgetUserData/,/^}/p" $LO/session-cache.ts)'
pass_if "hybrid scanner: the queue reuses the online clientRef; 429 is not queued" 'grep -q "clientRef: reading.clientRef" "$A/escaner/scanner.tsx" && grep -q "void keepOffline(reading)" "$A/escaner/scanner.tsx" && grep -q "error.status >= 500" $S/lib/attendance/scan-outcome.ts && ! grep -q "RATE_LIMITED" <(sed -n "/export function shouldQueueOffline/,/^}/p" $S/lib/attendance/scan-outcome.ts)'
pass_if "sync: per site with x-site-id, batches of OFFLINE_SYNC_MAX_COMMANDS, deviceNow at send time, Web Locks" 'grep -q "siteId: batch.siteId" $LO/sync.ts && grep -q "OFFLINE_SYNC_MAX_COMMANDS" $LO/sync.ts && grep -q "deviceNow: new Date().toISOString()" $LO/sync.ts && grep -q "navigator.locks" $LO/sync.ts'
pass_if "a revoked device never gets a new id for that user (DEVICE_CONFLICT only)" '[ "$(grep -c "uuidv7()" $LO/device.ts)" = "2" ] && grep -q "error.code === '"'"'DEVICE_CONFLICT'"'"'" $LO/device.ts'
pass_if "devices: revoke button gated with can(devices, revoke); never x-site-id" 'grep -q "can(me.role, '"'"'devices'"'"', '"'"'revoke'"'"')" "$A/dispositivos/devices-screen.tsx" && ! grep -q "siteId: siteId" $S/lib/devices/devices-api.ts'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
ALLOWED='^(apps/web/|docs/|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|scripts/verify-f7\.sh$|verify-f7\.log$|apply-f7\.sh$|lefthook\.yml$)'
pass_if "changes only in apps/web, docs, pnpm-lock.yaml, pnpm-workspace.yaml and scripts/verify-f7.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "API, shared, database, root package.json, biome, turbo, next.config untouched" 'git diff --quiet HEAD -- apps/api packages package.json biome.json apps/web/next.config.ts turbo.json'
deps="$(git diff HEAD -- apps/web/package.json | grep -E "^[+-] " | tr -d ' ,' | LC_ALL=C sort | tr '\n' ' ')"
pass_if "new dependencies exactly: dexie 4.4.7, serwist + @serwist/turbopack 9.5.13; dev esbuild 0.28.2, fake-indexeddb 6.2.8" '[ "$deps" = "+\"@serwist/turbopack\":\"9.5.13\" +\"dexie\":\"4.4.7\" +\"esbuild\":\"0.28.2\" +\"fake-indexeddb\":\"6.2.8\" +\"serwist\":\"9.5.13\" " ]' "$deps"
ws="$(git diff HEAD -- pnpm-workspace.yaml | grep -E "^-[^-]" || true)"
pass_if "pnpm-workspace.yaml: only adds the Serwist overrides (nothing removed)" '[ -z "$ws" ] && grep -q "\"@serwist/build>zod\": 4.6.7" pnpm-workspace.yaml && grep -q "\"@serwist/build>glob\": 14.0.4" pnpm-workspace.yaml' "$ws"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
