#!/usr/bin/env bash
# =============================================================================
# B8 verification (signed QR, rotation, online scan, manual records, corrections, reads),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b8.sh 2>&1 | tee verify-b8.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b8.sh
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
section "2. B8 FILES"
for f in packages/shared/src/qr.ts packages/shared/src/qr.spec.ts packages/shared/src/attendance.ts \
         packages/shared/src/attendance.spec.ts packages/shared/src/dates.ts \
         $API/src/infra/clock/clock.ts \
         $API/src/modules/qr/qr-signer.ts $API/src/modules/qr/qr-svg.ts $API/src/modules/qr/qr.service.ts \
         $API/src/modules/qr/qr.controller.ts $API/src/modules/qr/qr.module.ts $API/src/modules/qr/qr.spec.ts \
         $API/src/modules/attendance/scan.service.ts $API/src/modules/attendance/manual-attendance.service.ts \
         $API/src/modules/attendance/attendance-query.service.ts $API/src/modules/attendance/attendance-rules.ts \
         $API/src/modules/attendance/attendance-notices.ts $API/src/modules/attendance/debt.service.ts \
         $API/src/modules/attendance/attendance.mapper.ts $API/src/modules/attendance/attendance.controller.ts \
         $API/src/modules/attendance/attendance.module.ts $API/src/modules/attendance/attendance.spec.ts \
         $API/test/qr.e2e-spec.ts $API/test/attendance-scan.e2e-spec.ts $API/test/attendance-scan-effects.e2e-spec.ts \
         $API/test/attendance-manual.e2e-spec.ts $API/test/attendance-reads.e2e-spec.ts $API/test/support/attendance.ts \
         $DBP/prisma/migrations/20261111000000_b8_attendance_checks/migration.sql \
         $DBP/test/attendance-checks.int.spec.ts docs/modules/b8-qr-attendance.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.0 (B8 changes, B8 migration row, older notes kept)" 'grep -q "Versión 2.0" docs/ARQUITECTURA.md && grep -q "Cambios v2.0 (B8)" docs/ARQUITECTURA.md && grep -q "Cambios v1.9 (B7)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "^| .20261111000000_b8_attendance_checks" docs/ARQUITECTURA.md'
pass_if "api .env.example documents QR_SIGNING_PRIVATE_KEY" 'grep -q "^QR_SIGNING_PRIVATE_KEY=" $API/.env.example'
key="$(env_value QR_SIGNING_PRIVATE_KEY $API/.env)"
pass_if "api .env has a QR signing key (32 bytes base64url)" '[[ $key =~ ^[A-Za-z0-9_-]{43}$ ]]' "missing or malformed: run apply-b8.sh or add it"
big="$(find $API/src $API/test packages/shared/src $DBP/test -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/qr.e2e-spec.ts $API/test/attendance-*.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B8 e2e specs have >= 25 tests" '[ "${n_it:-0}" -ge 25 ]' "found ${n_it:-0}"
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
if vitest_ok "$TMP/out" 40; then SUMMARY+=("PASS  test:int all passed, >= 40 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 40, all passed)"); fi
pass_if "test:int ran attendance-checks (B8)" 'nocolor "$TMP/out" | grep -q "attendance-checks"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e
if vitest_ok "$TMP/out" 182; then SUMMARY+=("PASS  e2e all passed, >= 182 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 182, all passed)"); fi
for f in qr.e2e-spec.ts attendance-scan.e2e-spec.ts attendance-scan-effects.e2e-spec.ts attendance-manual.e2e-spec.ts \
         attendance-reads.e2e-spec.ts enrollments.e2e-spec.ts students-lifecycle.e2e-spec.ts; do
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

cnt="$(sql "SELECT count(*) FROM pg_constraint WHERE conname IN ('students_qr_version_range_chk','attendances_manual_notes_chk');")"
trg="$(sql "SELECT count(*) FROM pg_trigger WHERE tgname = 'attendances_identity_immutable' AND NOT tgisinternal;")"
pass_if "db: B8 CHECKs (2) and identity trigger exist" '[ "$cnt$trg" = "21" ]' "checks=${cnt:-?} trigger=${trg:-?}"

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
  GEN_U="smoke8.gen.$TS@example.com"; SA_U="smoke8.sa.$TS@example.com"; SB_U="smoke8.sb.$TS@example.com"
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
  c="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B8 $TS\",\"schedules\":[{\"weekday\":\"$WDAY\",\"startTime\":\"$(hm $ST)\",\"endTime\":\"$(hm $EN)\"}]}")"; GR="$(jget id)"
  pass_if "setup: group with a slot open now ($WDAY $(hm $ST)-$(hm $EN))" '[ "$c" = "201" ] && [ -n "$GR" ]' "got $c $(head -c 200 "$TMP/res.json")"
  mkst() { req "$TMP/SA" POST /students "{\"firstName\":\"Mateo\",\"lastName\":\"Smoke Bocho\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smoke Bocho\",\"documentNumber\":\"$(dni)\",\"phone\":\"987654321\",\"email\":\"smoke8.$RANDOM$RANDOM.$TS@example.com\",\"dataConsent\":true}}]}" >/dev/null; jget id; }
  ST1="$(mkst)"; G1="$(jget guardians.0.guardianId)"; ST2="$(mkst)"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\"}")"
  pass_if "setup: 2 students, the first enrolled" '[ -n "$ST1" ] && [ -n "$ST2" ] && [ "$c" = "201" ]' "got $c"

  # ---- QR
  c="$(req "$TMP/SA" GET "/students/$ST1/qr")"; QR="$(jget payload)"; svg="$(jget svg | head -c 4)"
  pass_if "qr: 200, ALQR1 payload, SVG, Cache-Control no-store" '[ "$c" = "200" ] && [[ $QR =~ ^ALQR1\.[A-Za-z0-9_-]{22}\.1\.[A-Za-z0-9_-]{86}$ ]] && [ "$svg" = "<svg" ] && grep -qi "^cache-control: no-store" "$TMP/res.h"' "got $c ${QR:0:40}"
  req "$TMP/SA" GET /qr/public-key >/dev/null; PUB="$(jget publicKey)"
  ok="$(node -e 'const c=require("node:crypto");const [p,k]=process.argv.slice(1);const i=p.lastIndexOf(".");const key=c.createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),Buffer.from(k,"base64url")]),format:"der",type:"spki"});process.stdout.write(String(c.verify(null,Buffer.from(p.slice(0,i)),key,Buffer.from(p.slice(i+1),"base64url"))))' "$QR" "$PUB" 2>&1)"
  pass_if "qr: signature verifies independently with the public key" '[ "$ok" = "true" ]' "got $ok"
  c="$(req "$TMP/SB" GET "/students/$ST1/qr")"
  pass_if "qr: other SITE_ADMIN gets 404" '[ "$c" = "404" ]' "got $c"

  # ---- Scan
  c="$(scanq "$TMP/SA" "$QR")"; AT="$(jget attendance.id)"; r="$(jget result)"; s="$(jget attendance.status)"
  pass_if "scan: 200 RECORDED PRESENT (real clock)" '[ "$c$r$s" = "200RECORDEDPRESENT" ]' "got $c $r $s $(head -c 250 "$TMP/res.json")"
  c="$(scanq "$TMP/SA" "$QR")"; r="$(jget result)"; a2="$(jget attendance.id)"
  pass_if "scan: second scan ALREADY_RECORDED, same row" '[ "$c$r" = "200ALREADY_RECORDED" ] && [ "$a2" = "$AT" ]' "got $c $r"
  ob="$(sql "SELECT count(*) FROM email_outbox WHERE related_id = :'a' AND template = 'ATTENDANCE_CONFIRMATION' AND status = 'PENDING';" -v a="$AT")"
  pass_if "scan: one outbox email for the guardian (delivery in B11)" '[ "$ob" = "1" ]' "got $ob"
  i=$((${#QR} - 40)); ch="${QR:$i:1}"; [ "$ch" = "A" ] && nc=B || nc=A; BAD="${QR:0:$i}$nc${QR:$((i + 1))}"
  c="$(scanq "$TMP/SA" "$BAD")"; e="$(errcode)"
  pass_if "scan: tampered signature 400 QR_INVALID" '[ "$c$e" = "400QR_INVALID" ]' "got $c $e"
  c="$(scanq "$TMP/SB" "$QR")"; c2="$(scanq "$TMP/GEN" "$QR")"; e2="$(errcode)"
  pass_if "scan: other site 404, GENERAL_ADMIN 403 READ_ONLY_ROLE" '[ "$c" = "404" ] && [ "$c2$e2" = "403READ_ONLY_ROLE" ]' "got $c / $c2 $e2"
  req "$TMP/SA" GET "/students/$ST2/qr" >/dev/null; QR2="$(jget payload)"
  c="$(scanq "$TMP/SA" "$QR2")"; e="$(errcode)"; n="$(jget todaySlots)"
  pass_if "scan: not enrolled 409 NO_CLASS_NOW (empty todaySlots)" '[ "$c$e" = "409NO_CLASS_NOW" ] && [ "$n" = "[]" ]' "got $c $e $n"
  c="$(req "$TMP/SA" POST "/students/$ST1/qr/rotate" '{"reason":"Smoke"}')"; v="$(jget qrVersion)"; NEWQR="$(jget payload)"
  c2="$(scanq "$TMP/SA" "$QR")"; e2="$(errcode)"
  pass_if "rotate: version 2, old QR 409 QR_REVOKED" '[ "$c$v" = "2002" ] && [ "$c2$e2" = "409QR_REVOKED" ] && [ "$NEWQR" != "$QR" ]' "got $c v=$v / $c2 $e2"

  # ---- Manual + correction
  c="$(req "$TMP/SA" POST /attendance "{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"status\":\"PRESENT\",\"notes\":\"Prueba\",\"clientRef\":\"$(v7)\"}")"; e="$(errcode)"
  pass_if "manual: not enrolled 409 NOT_ENROLLED" '[ "$c$e" = "409NOT_ENROLLED" ]' "got $c $e"
  c="$(req "$TMP/SA" POST /attendance "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\",\"status\":\"PRESENT\",\"notes\":\"Prueba\",\"clientRef\":\"$(v7)\"}")"; e="$(errcode)"
  pass_if "manual: same day again 409 ATTENDANCE_ALREADY_RECORDED" '[ "$c$e" = "409ATTENDANCE_ALREADY_RECORDED" ]' "got $c $e"
  c="$(req "$TMP/SA" PATCH "/attendance/$AT" '{"status":"EXCUSED","notes":"Corrección smoke"}')"; s="$(jget status)"
  au="$(sql "SELECT count(*) FROM audit_logs WHERE action = 'ATTENDANCE_OVERRIDE' AND entity_id = :'a';" -v a="$AT")"
  aq="$(sql "SELECT count(*) FROM audit_logs WHERE action = 'QR_ROTATED' AND entity_id = :'s';" -v s="$ST1")"
  pass_if "correction: 200 EXCUSED, audited (and QR rotation audited)" '[ "$c$s" = "200EXCUSED" ] && [ "$au" = "1" ] && [ "$aq" = "1" ]' "got $c $s audit=$au qr=$aq"
  bad="$(sql "UPDATE attendances SET session_date = session_date - 1 WHERE id = :'a' RETURNING id;" -v a="$AT" 2>&1)"
  pass_if "db: attendance identity cannot be rewritten even via raw SQL" '[ -z "$bad" ] && grep -q "identity columns are immutable" "$TMP/sql.err"' "got '$bad'"
  c="$(req "$TMP/SA" GET "/attendance/session?groupId=$GR")"; ex="$(jget summary.EXCUSED)"
  pass_if "session: roll call shows the corrected record" '[ "$c" = "200" ] && [ "$ex" = "1" ]' "got $c $(head -c 200 "$TMP/res.json")"

  # ---- Families
  c="$(req "$TMP/SA" POST "/guardians/$G1/account")"; G_PW="$(jget temporaryPassword)"; G_MAIL="$(jget account.username)"
  login "$G_MAIL" "$G_PW" "$TMP/G" >/dev/null
  sql "UPDATE users SET must_change_password = false WHERE username = :'u';" -v u="$G_MAIL"
  c="$(req "$TMP/G" GET "/students/$ST1/attendance")"; nt="$(jget items.0.notes)"; rb="$(jget items.0.recordedBy)"; tot="$(jget total)"
  pass_if "families: guardian sees the history without notes/recorder" '[ "$c$tot" = "2001" ] && [ -z "$nt" ] && [ -z "$rb" ]' "got $c total=$tot notes=$nt"
  c1="$(req "$TMP/G" GET "/students/$ST1/qr")"; c2="$(req "$TMP/G" GET "/students/$ST2/qr")"; c3="$(req "$TMP/G" GET /attendance)"; c4="$(scanq "$TMP/G" "$NEWQR")"
  pass_if "families: own child QR 200, other 404, /attendance 403, scan 403" '[ "$c1$c2$c3$c4" = "200404403403" ]' "got $c1 $c2 $c3 $c4"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$G_PW" "$G_MAIL" "$SA_U" "$QR" "$NEWQR" "$SMOKE_QR_KEY" "alq_at=" "alq_rt="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails, QR payloads, keys or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors (the trigger violation above is expected)"; tail -n 10 "$TMP/sql.err"; }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
AC=$API/src/modules/attendance/attendance.controller.ts; QC=$API/src/modules/qr/qr.controller.ts
for pair in "$AC:attendance" "$QC:qr"; do
  f="${pair%%:*}"; res="${pair##*:}"
  routes="$(grep -cE '@(Get|Post|Patch|Put|Delete)\(' "$f" 2>/dev/null)"; routes="${routes:-0}"
  perms="$(grep -cE "@Permission\('$res'" "$f" 2>/dev/null)"; perms="${perms:-0}"
  pass_if "$(basename "$f"): every route has @Permission('$res', …)" '[ "$routes" -gt 0 ] && [ "$routes" = "$perms" ]' "routes=$routes permissions=$perms"
  pass_if "$(basename "$f"): no @Public/@SelfService" '! grep -qE "@(Public|SelfService)\(" "$f"'
done
pass_if "scan requires an active site and is rate limited" 'grep -A3 "@Post(.scan.)" $AC | grep -q "@RequireSite()" && grep -q "attendance-scan" $AC'
pass_if "QR read/rotate are rate limited and no-store" '[ "$(grep -c "no-store" $QC)" -ge 2 ] && grep -q "qr-read" $QC && grep -q "qr-rotate" $QC'
keyrefs="$(grep -rl "QR_SIGNING_PRIVATE_KEY" $API/src --include='*.ts' | grep -v '\.spec\.ts$' | sort | tr '\n' ' ')"
pass_if "QR private key read only by env.schema and qr-signer" '[ "$keyrefs" = "$API/src/infra/config/env.schema.ts $API/src/modules/qr/qr-signer.ts " ]' "$keyrefs"
pass_if "QR helpers in shared verify with WebCrypto (offline scanner)" 'grep -q "export async function verifyQrSignature" packages/shared/src/qr.ts && grep -q "subtle.verify" packages/shared/src/qr.ts'
pass_if "shared B8 schemas are .strict()" '[ "$(grep -c "strict()" packages/shared/src/attendance.ts)" -ge 3 ] && grep -q "strict()" packages/shared/src/qr.ts'
pass_if "attendance writes use clientRef UUID v7" 'grep -q "version: .v7." packages/shared/src/attendance.ts'
pass_if "scan serializes per student (advisory lock)" 'grep -q "lockStudentAttendance(tx" $API/src/modules/attendance/scan.service.ts && grep -q "pg_advisory_xact_lock" $API/src/modules/attendance/attendance-rules.ts'
pass_if "B8-01: scan re-checks QR version/state under the student row lock" 'grep -q "await assertStillValid(tx, student.id, qr.qrVersion, person)" $API/src/modules/attendance/scan.service.ts && grep -q "FOR SHARE" $API/src/modules/attendance/attendance-rules.ts && grep -q "B8-01" $API/test/attendance-scan.e2e-spec.ts'
pass_if "emails only through email_outbox (no mail client in B8)" '! grep -rniE "resend|nodemailer|sendMail" $API/src/modules/attendance $API/src/modules/qr'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public only on auth, health and the local storage controller" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/health/health.controller.ts " ]' "$pub"
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in the API" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
depdiff="$(git diff HEAD -- apps/api/package.json | grep -E '^[-+] ' | sed 's/[[:space:]]//g' | sort | tr '\n' ' ')"
pass_if "dependency changes: only qrcode + @types/qrcode in apps/api" '[ "$depdiff" = "+\"@types/qrcode\":\"1.5.6\", +\"qrcode\":\"1.5.4\", " ] && git diff --quiet HEAD -- package.json apps/web/package.json packages/shared/package.json packages/database/package.json' "$depdiff"
pass_if "lockfile only adds packages (no removals)" '! git diff HEAD -- pnpm-lock.yaml | grep -qE "^-[^-]"'
pass_if "applied migrations untouched (only the B8 one is new)" 'git diff --quiet HEAD -- $DBP/prisma/migrations && [ -z "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | grep -v 20261111000000_b8_attendance_checks)" ]'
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
