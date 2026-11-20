#!/usr/bin/env bash
# =============================================================================
# B9 verification (offline roster deltas, idempotent offline sync, conflicts, revoked devices;
# includes the B9.1 audit fix: device re-checked before every command),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b9.sh 2>&1 | tee verify-b9.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b9.sh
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
section "2. B9 FILES"
OS=$API/src/modules/offline-sync
for f in packages/shared/src/offline.ts packages/shared/src/offline.spec.ts \
         $OS/offline.controller.ts $OS/offline.module.ts $OS/roster.service.ts $OS/sync.service.ts \
         $OS/sync-rules.ts $OS/offline.spec.ts \
         $API/test/offline-sync.e2e-spec.ts $API/test/offline-sync-rules.e2e-spec.ts \
         $API/test/offline-roster.e2e-spec.ts $API/test/support/offline.ts \
         docs/modules/b9-offline-sync.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.1 (B9 changes, older notes kept)" 'grep -q "Versión 2.1" docs/ARQUITECTURA.md && grep -q "Cambios v2.1 (B9)" docs/ARQUITECTURA.md && grep -q "Cambios v2.0 (B8)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en B9" docs/ARQUITECTURA.md'
pass_if "api .env.example documents OFFLINE_MAX_AGE_HOURS once (validated section)" '[ "$(grep -c "^OFFLINE_MAX_AGE_HOURS=" $API/.env.example)" = "1" ] && grep -q "B9 · offline sync" $API/.env.example'
key="$(env_value QR_SIGNING_PRIVATE_KEY $API/.env)"
pass_if "api .env has a QR signing key (32 bytes base64url)" '[[ $key =~ ^[A-Za-z0-9_-]{43}$ ]]' "missing or malformed"
big="$(find $API/src $API/test packages/shared/src $DBP/test -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/offline-*.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B9 e2e specs have >= 13 tests" '[ "${n_it:-0}" -ge 13 ]' "found ${n_it:-0}"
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
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 40; then SUMMARY+=("PASS  test:int all passed, >= 40 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 40, all passed)"); fi
pass_if "test:int ran attendance-checks and security (RLS)" 'nocolor "$TMP/out" | grep -q "attendance-checks" && nocolor "$TMP/out" | grep -q "security"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 195; then SUMMARY+=("PASS  e2e all passed, >= 195 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 195, all passed)"); fi
for f in offline-sync.e2e-spec.ts offline-sync-rules.e2e-spec.ts offline-roster.e2e-spec.ts attendance-scan.e2e-spec.ts attendance-scan-effects.e2e-spec.ts \
         attendance-manual.e2e-spec.ts devices.e2e-spec.ts qr.e2e-spec.ts; do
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
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bocho', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
mksite() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke Bocho', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="$1"; }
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
v7() { node -e 'const b=require("node:crypto").randomBytes(16);let t=BigInt(Date.now());for(let i=5;i>=0;i--){b[i]=Number(t&255n);t>>=8n}b[6]=(b[6]&15)|112;b[8]=(b[8]&63)|128;const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
scanq() { req "$1" POST /attendance/scan "{\"qr\":\"$2\",\"clientRef\":\"$(v7)\"}"; }

cu="$(sql "SELECT count(*) FROM pg_indexes WHERE tablename = 'attendances' AND indexdef ILIKE '%UNIQUE%client_ref%';")"
pass_if "db: attendances.client_ref is unique (offline idempotency)" '[ "$cu" = "1" ]' "got $cu"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  SMOKE_QR_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" QR_SIGNING_PRIVATE_KEY="$SMOKE_QR_KEY" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_A="$(mksite "ZS-$((RANDOM % 900 + 100))")"; SITE_B="$(mksite "ZT-$((RANDOM % 900 + 100))")"
  GEN_U="smoke9.gen.$TS@example.com"; SA_U="smoke9.sa.$TS@example.com"; SB_U="smoke9.sb.$TS@example.com"
  GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"; SA_ID="$(mkuser "$SA_U" SITE_ADMIN)"; SB_ID="$(mkuser "$SB_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SB_ID" -v s="$SITE_B"
  pass_if "smoke: fixture sites/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SITE_B" ] && [ -n "$SA_ID" ] && [ -n "$SB_ID" ] && [ -n "$GEN_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in GEN SA SB; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  # ---- A slot that is open RIGHT NOW (Lima): start = now - 5 min (kept >= 15 min before midnight)
  read -r HH MM DOW < <(TZ=America/Lima date '+%H %M %u')
  NOW_M=$((10#$HH * 60 + 10#$MM)); ST=$((NOW_M - 5)); [ $ST -lt 0 ] && ST=0; [ $ST -gt 1424 ] && ST=1424
  EN=$((ST + 60)); [ $EN -gt 1439 ] && EN=1439
  hm() { printf '%02d:%02d' $(($1 / 60)) $(($1 % 60)); }
  WD=(X MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY); WDAY="${WD[$DOW]}"
  c="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B9 $TS\",\"schedules\":[{\"weekday\":\"$WDAY\",\"startTime\":\"$(hm $ST)\",\"endTime\":\"$(hm $EN)\"}]}")"; GR="$(jget id)"
  pass_if "setup: group with a slot open now ($WDAY $(hm $ST)-$(hm $EN))" '[ "$c" = "201" ] && [ -n "$GR" ]' "got $c $(head -c 200 "$TMP/res.json")"
  mkst() { req "$TMP/SA" POST /students "{\"firstName\":\"Mateo\",\"lastName\":\"Smoke Bocho\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smoke Bocho\",\"documentNumber\":\"$(dni)\",\"phone\":\"987654321\",\"email\":\"smoke9.$RANDOM$RANDOM.$TS@example.com\",\"dataConsent\":true}}]}" >/dev/null; jget id; }
  ST1="$(mkst)"; G1="$(jget guardians.0.guardianId)"; ST2="$(mkst)"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\"}")"
  pass_if "setup: 2 students, the first enrolled" '[ -n "$ST1" ] && [ -n "$ST2" ] && [ "$c" = "201" ]' "got $c"

  # ---- Devices
  DEV="$(v7)"; c="$(req "$TMP/SA" POST /devices "{\"id\":\"$DEV\",\"label\":\"Smoke B9\"}")"
  DEVB="$(v7)"; c2="$(req "$TMP/SB" POST /devices "{\"id\":\"$DEVB\",\"label\":\"Smoke B9 B\"}")"
  pass_if "setup: devices registered (site A and site B admins)" '[ "$c$c2" = "200200" ]' "got $c $c2"

  # ---- Roster
  c="$(req "$TMP/SA" GET "/offline/roster?deviceId=$DEV")"; CUR="$(jget cursor)"; full="$(jget full)"
  has1="$(node -e 'const r=require(process.argv[1]);process.stdout.write(String(r.students.some(s=>s.id===process.argv[2])&&r.studentIds.includes(process.argv[3])))' "$TMP/res.json" "$ST1" "$ST2" 2>&1)"
  ng="$(jget groups | grep -c "$GR")"; kid="$(jget qrKey.keyId)"
  pass_if "roster: 200 full, both students, group, QR key, no-store" '[ "$c$full" = "200true" ] && [ "$has1" = "true" ] && [ "$ng" = "1" ] && [ -n "$kid" ] && grep -qi "^cache-control: no-store" "$TMP/res.h"' "got $c full=$full has=$has1 $(head -c 200 "$TMP/res.json")"
  pass_if "roster: no guardian or contact data" '! grep -qiE "guardian|email|phone|photoPath" "$TMP/res.json"'
  sql "UPDATE students SET updated_at = now() - interval '1 hour' WHERE site_id = :'s'; UPDATE enrollments e SET updated_at = now() - interval '1 hour' FROM students s WHERE s.id = e.student_id AND s.site_id = :'s';" -v s="$SITE_A"
  c="$(req "$TMP/SA" GET "/offline/roster?deviceId=$DEV&since=$CUR")"; n="$(jget students)"; full="$(jget full)"
  pass_if "roster: delta since cursor is empty when nothing changed" '[ "$c$full$n" = "200false[]" ]' "got $c $full $n"
  c="$(req "$TMP/SA" GET "/offline/roster?deviceId=$DEVB")"; e="$(errcode)"
  c2="$(req "$TMP/SB" GET "/offline/roster?deviceId=$DEVB")"; leak="$(grep -c "$ST1" "$TMP/res.json")"
  c3="$(req "$TMP/GEN" GET "/offline/roster?deviceId=$DEV")"
  pass_if "roster: foreign device 403 DEVICE_REVOKED; site B sees no site A student; GENERAL_ADMIN 403" '[ "$c$e" = "403DEVICE_REVOKED" ] && [ "$c2" = "200" ] && [ "$leak" = "0" ] && [ "$c3" = "403" ]' "got $c $e / $c2 leak=$leak / $c3"

  # ---- Sync (phone clock 10 min behind; capture 2 min ago in real time)
  req "$TMP/SA" GET "/students/$ST1/qr" >/dev/null; QR="$(jget payload)"
  req "$TMP/SA" GET "/students/$ST2/qr" >/dev/null; QR2="$(jget payload)"
  # Offset via env: a negative number as argv would be parsed by node as an option.
  iso() { MS="$1" node -e 'process.stdout.write(new Date(Date.now()+Number(process.env.MS)).toISOString())'; }
  SKEW=-600000; REF1="$(v7)"
  CMD1="{\"clientRef\":\"$REF1\",\"type\":\"ATTENDANCE_SCAN\",\"capturedAt\":\"$(iso $((SKEW - 120000)))\",\"payload\":{\"qr\":\"$QR\"}}"
  i=$((${#QR} - 40)); ch="${QR:$i:1}"; [ "$ch" = "A" ] && nc=B || nc=A; BAD="${QR:0:$i}$nc${QR:$((i + 1))}"
  CMD2="{\"clientRef\":\"$(v7)\",\"type\":\"ATTENDANCE_SCAN\",\"capturedAt\":\"$(iso $SKEW)\",\"payload\":{\"qr\":\"$BAD\"}}"
  CMD3="{\"clientRef\":\"$(v7)\",\"type\":\"ATTENDANCE_SCAN\",\"capturedAt\":\"$(iso $SKEW)\",\"payload\":{\"qr\":\"$QR2\"}}"
  CMD4='{"clientRef":"nope","type":"ATTENDANCE_SCAN"}'
  BATCH="{\"deviceId\":\"$DEV\",\"deviceNow\":\"$(iso $SKEW)\",\"commands\":[$CMD1,$CMD2,$CMD3,$CMD4]}"
  c="$(req "$TMP/SA" POST /offline/sync "$BATCH")"
  outs="$(node -e 'const r=require(process.argv[1]);process.stdout.write(r.results.map(x=>x.outcome+":"+(x.code??"-")).join(","))' "$TMP/res.json" 2>&1)"
  skew="$(jget clockSkewMs)"; OAT="$(jget results.0.attendance.id)"
  pass_if "sync: applied / rejected QR_INVALID / conflict NO_CLASS_NOW / rejected VALIDATION_FAILED" '[ "$c" = "200" ] && [ "$outs" = "applied:-,rejected:QR_INVALID,conflict:NO_CLASS_NOW,rejected:VALIDATION_FAILED" ]' "got $c $outs $(head -c 300 "$TMP/res.json")"
  pass_if "sync: clock skew measured (~ +600000 ms)" '[ "${skew:-0}" -ge 590000 ] && [ "${skew:-0}" -le 610000 ]' "got $skew"
  row="$(sql "SELECT captured_offline, device_id = :'d', synced_at IS NOT NULL, abs(extract(epoch FROM (now() - interval '2 minutes' - checked_in_at))) < 30 FROM attendances WHERE id = :'a';" -v d="$DEV" -v a="$OAT")"
  pass_if "db: offline row flagged, with device, synced_at and the real capture time" '[ "$row" = "t|t|t|t" ]' "got $row"
  c="$(req "$TMP/SA" POST /offline/sync "$BATCH")"; o="$(jget results.0.outcome)"; a2="$(jget results.0.attendance.id)"
  n="$(sql "SELECT count(*) FROM attendances WHERE student_id = :'s';" -v s="$ST1")"
  pass_if "sync: resending the batch is a duplicate, still one row" '[ "$c$o" = "200duplicate" ] && [ "$a2" = "$OAT" ] && [ "$n" = "1" ]' "got $c $o rows=$n"
  au="$(sql "SELECT count(*) FROM audit_logs WHERE action = 'OFFLINE_SYNC' AND entity_id = :'d';" -v d="$DEV")"
  nt="$(sql "SELECT count(*) FROM notifications WHERE user_id = :'u' AND type = 'SYSTEM';" -v u="$SA_ID")"
  ls="$(sql "SELECT last_sync_at IS NOT NULL FROM devices WHERE id = :'d';" -v d="$DEV")"
  pass_if "sync: one OFFLINE_SYNC audit per batch, conflict notice, device last_sync_at" '[ "$au" = "2" ] && [ "$nt" -ge 1 ] && [ "$ls" = "t" ]' "audit=$au notices=$nt lastSync=$ls"
  c="$(req "$TMP/SB" POST /offline/sync "{\"deviceId\":\"$DEV\",\"deviceNow\":\"$(iso 0)\",\"commands\":[$CMD1]}")"; e="$(errcode)"
  pass_if "sync: someone else's device 403 DEVICE_REVOKED" '[ "$c$e" = "403DEVICE_REVOKED" ]' "got $c $e"
  SYS_U="smoke9.sys.$TS@example.com"; mkuser "$SYS_U" SYSTEM_ADMIN >/dev/null; login "$SYS_U" "$SMOKE_PW" "$TMP/SYS" >/dev/null
  c="$(req "$TMP/SYS" POST "/devices/$DEV/revoke")"
  c1="$(req "$TMP/SA" POST /offline/sync "$BATCH")"; e1="$(errcode)"; c2="$(req "$TMP/SA" GET "/offline/roster?deviceId=$DEV")"; e2="$(errcode)"
  pass_if "revoked device: sync and roster 403 DEVICE_REVOKED" '[ "$c" = "200" ] && [ "$c1$e1$c2$e2" = "403DEVICE_REVOKED403DEVICE_REVOKED" ]' "got revoke=$c $c1 $e1 / $c2 $e2"
  c="$(req "$TMP/SA" POST /attendance/scan "{\"qr\":\"$QR\",\"clientRef\":\"$(v7)\"}")"; r="$(jget result)"
  pass_if "online scan unchanged: ALREADY_RECORDED for the synced student" '[ "$c$r" = "200ALREADY_RECORDED" ]' "got $c $r"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$SA_U" "$SYS_U" "$QR" "$QR2" "$SMOKE_QR_KEY" "alq_at=" "alq_rt="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails, QR payloads, keys or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
OC=$API/src/modules/offline-sync/offline.controller.ts; SS=$API/src/modules/offline-sync/sync.service.ts
routes="$(grep -cE '@(Get|Post|Patch|Put|Delete)\(' "$OC" 2>/dev/null)"; routes="${routes:-0}"
perms="$(grep -cE "@Permission\('attendance', 'write'\)" "$OC" 2>/dev/null)"; perms="${perms:-0}"
sites="$(grep -c "@RequireSite()" "$OC" 2>/dev/null)"; sites="${sites:-0}"
pass_if "offline.controller: every route has @Permission('attendance', 'write') and @RequireSite()" '[ "$routes" = "2" ] && [ "$perms" = "2" ] && [ "$sites" = "2" ]' "routes=$routes permissions=$perms requireSite=$sites"
pass_if "offline.controller: no @Public/@SelfService; no-store and rate limits on both routes" '! grep -qE "@(Public|SelfService)\(" "$OC" && [ "$(grep -cE "@Header\(.Cache-Control., .no-store.\)" "$OC")" = "2" ] && grep -q "offline-roster" "$OC" && grep -q "offline-sync" "$OC"'
pass_if "roster and sync check the caller's device first (assertUsable)" 'grep -q "devices.assertUsable(query.deviceId, ctx.userId)" $API/src/modules/offline-sync/roster.service.ts && grep -q "devices.assertUsable(input.deviceId, ctx.userId)" "$SS"'
pass_if "B9-02: device re-checked before every command (+ e2e)" '[ "$(grep -c "devices.assertUsable(input.deviceId, ctx.userId)" "$SS")" = "2" ] && grep -q "B9-02" $API/test/offline-sync-rules.e2e-spec.ts'
pass_if "commands validated one by one (safeParse), batch capped at 100" 'grep -q "OfflineCommandSchema.safeParse" "$SS" && grep -q "OFFLINE_SYNC_MAX_COMMANDS = 100" packages/shared/src/offline.ts'
pass_if "offline writes go through the B8 services (no direct attendance.create in offline-sync)" '! grep -rq "attendance.create" $API/src/modules/offline-sync && grep -q "scans.checkIn" "$SS" && grep -q "manual.create" "$SS"'
pass_if "B8-01 kept: scan re-checks QR version/state under the student row lock" 'grep -q "await assertStillValid(tx, student.id, qr.qrVersion, person, capturedAt)" $API/src/modules/attendance/scan.service.ts && grep -q "FOR SHARE" $API/src/modules/attendance/attendance-rules.ts && grep -q "lockStudentAttendance(tx" $API/src/modules/attendance/scan.service.ts'
pass_if "capture age window enforced (OFFLINE_MAX_AGE_HOURS, validated 1-168)" 'grep -q "OFFLINE_MAX_AGE_HOURS" $API/src/infra/config/env.schema.ts && grep -q "correctCapture(" "$SS"'
pass_if "shared B9 schemas are .strict()" '[ "$(grep -c "strict()" packages/shared/src/offline.ts)" -ge 4 ]'
pass_if "emails only through email_outbox (no mail client in B9)" '! grep -rniE "resend|nodemailer|sendMail" $API/src/modules/offline-sync'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public only on auth, health and the local storage controller" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/health/health.controller.ts " ]' "$pub"
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in the API" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pass_if "no dependency changes in B9" 'git diff --quiet HEAD -- package.json apps/api/package.json apps/web/package.json packages/shared/package.json packages/database/package.json pnpm-lock.yaml'
pass_if "migrations and schema.prisma untouched (B9 needs no migration)" 'git diff --quiet HEAD -- $DBP/prisma && [ -z "$(git ls-files -o --exclude-standard $DBP/prisma)" ]'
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
