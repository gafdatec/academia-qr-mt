#!/usr/bin/env bash
# =============================================================================
# B13 verification (client feedback of 16-nov-2026: payment plans, uniform deliveries, leaves
# that move the monthly cycle, debt reminder emails sent by hand, a QR of a student without an
# enrollment never checks in), run by the HUMAN from the repo root:
#   bash scripts/verify-b13.sh 2>&1 | tee verify-b13.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies the B13
# migration to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite on
# the TEST database and starts the built API on :4096 against the TEST database with the `local`
# storage driver and the `log` mail provider (smoke data gets unique names, never the dev DB).
# Section 3 deletes node_modules and reinstalls (frozen lockfile).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SMOKE_PORT=4096
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN_OK="http://localhost:3000"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b13.sh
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



B13_SPECS="b13-installments b13-uniforms b13-leaves b13-debt-reminders b13-unenrolled-qr"

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short
fi

if want 2; then
section "2. B13 FILES"
EN=$API/src/modules/enrollments; BI=$API/src/modules/billing; AT=$API/src/modules/attendance
for f in packages/shared/src/installments.ts packages/shared/src/uniforms.ts packages/shared/src/leaves.ts \
         packages/shared/src/debt-reminders.ts packages/shared/src/installments.spec.ts \
         packages/email/src/templates/payment-overdue.tsx \
         $DBP/prisma/migrations/20261116000000_b13_client_feedback/migration.sql $DBP/test/b13-checks.int.spec.ts \
         $BI/installments.db.ts $BI/installments.service.ts $BI/debt-reminders.service.ts \
         $API/src/modules/uniforms/uniforms.module.ts $API/src/modules/uniforms/uniforms.controller.ts $API/src/modules/uniforms/uniforms.service.ts \
         $EN/leave-billing.ts $EN/leaves.controller.ts $EN/leaves.mapper.ts $EN/leaves.service.ts \
         $AT/enrollment-standing.ts $API/test/support/b13.ts \
         docs/modules/b13-client-feedback.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for s in $B13_SPECS; do
  f="$API/test/$s.e2e-spec.ts"; if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.19 (B13, decision 24; deployment renumbered to B14; older notes kept)" 'grep -q "Versión 2.19" docs/ARQUITECTURA.md && grep -q "Cambios v2.19 (B13)" docs/ARQUITECTURA.md && grep -q "Cambios v2.18 (F14)" docs/ARQUITECTURA.md && grep -q "^24\. \*\*Observaciones del cliente\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*B14\*\* | Despliegue en Railway" docs/ARQUITECTURA.md && grep -q "^| \*\*F15\*\*" docs/ARQUITECTURA.md'
big="$(find $API/src $API/test packages/shared/src packages/email/src $DBP/test apps/web/src \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it=0; for s in $B13_SPECS; do n=$(grep -cE '^\s*(it|test)(\.each\(.*\))?\(' "$API/test/$s.e2e-spec.ts" 2>/dev/null); n_it=$((n_it + ${n:-0})); done
pass_if "B13 e2e specs have >= 20 tests" '[ "$n_it" -ge 20 ]' "found $n_it"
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
for pair in "@alq/api:145" "@alq/shared:154" "@alq/web:479" "@alq/email:7"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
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
section "5. MIGRATIONS (dev DB): deploy B13 + drift"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied 20261116000000_b13_client_feedback or up to date" 'grep -qE "20261116000000_b13_client_feedback|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 6; then
section "6. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 52; then SUMMARY+=("PASS  test:int all passed, >= 52 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 52, all passed)"); fi
pass_if "test:int ran b13-checks" 'nocolor "$TMP/out" | grep -q "b13-checks.int.spec.ts"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 275; then SUMMARY+=("PASS  e2e all passed, >= 275 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 275, all passed)"); fi
for f in $B13_SPECS attendance-scan offline-sync-rules offline-roster billing reports rbac; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f.e2e-spec.ts"'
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
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bdoce', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
mksite() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', :'n', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="$1" -v n="$2"; }
login() { curl -s -o "$TMP/login.json" -w '%{http_code}' -c "$3" -H "$J" -H "Origin: $ORIGIN_OK" \
            -d "{\"username\":\"$1\",\"password\":\"$2\"}" "$BASE/auth/login"; }
req() {  # req <jar> <METHOD> <path> [json] [site] -> status; body in $TMP/res.json, headers in $TMP/res.h
  local site=()
  [ -n "${5:-}" ] && site=(-H "x-site-id: $5")
  if [ -n "${4:-}" ]; then
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "$J" -H "Origin: $ORIGIN_OK" "${site[@]}" -d "$4" "$BASE$3"
  else
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "Origin: $ORIGIN_OK" "${site[@]}" "$BASE$3"
  fi
}
hdr() { grep -i "^$1:" "$TMP/res.h" | head -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ //'; }
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
dni() { printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 90000000 + 10000000 )); }
v7() { node -e 'const b=require("node:crypto").randomBytes(16);let t=BigInt(Date.now());for(let i=5;i>=0;i--){b[i]=Number(t&255n);t>>=8n}b[6]=(b[6]&15)|112;b[8]=(b[8]&63)|128;const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
# xlsx_has <file> <part> <text>: the zip opens with fflate and the part contains the text
xlsx_has() { (cd $API && node -e 'const {unzipSync,strFromU8}=require("fflate");const f=unzipSync(new Uint8Array(require("fs").readFileSync(process.argv[1])));const p=f[process.argv[2]];process.exit(p&&strFromU8(p).includes(process.argv[3])&&!strFromU8(p).includes("<f>")?0:1)' "$@") 2>/dev/null; }


if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  SMOKE_QR_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" QR_SIGNING_PRIVATE_KEY="$SMOKE_QR_KEY" \
     CRON_SECRET= MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=false MAILTRAP_API_TOKEN= \
     MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= MAIL_FROM_NAME= MAIL_REPLY_TO= \
     EMAIL_ENABLED_TEMPLATES= exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_A="$(mksite "ZT-$((RANDOM % 900 + 100))" "Smoke Trece A")"
  SYS_U="smoke13.sys.$TS@example.com"; GEN_U="smoke13.gen.$TS@example.com"; SA_U="smoke13.sa.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"; SA_ID="$(mkuser "$SA_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  pass_if "smoke: fixture site/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SYS_ID" ] && [ -n "$GEN_ID" ] && [ -n "$SA_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in SYS GEN SA; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  TODAY="$(TZ=America/Lima date +%F)"
  PAST="$(TZ=America/Lima date -d "$TODAY -5 days" +%F)"; LATER="$(TZ=America/Lima date -d "$TODAY +15 days" +%F)"
  IN2="$(TZ=America/Lima date -d "$TODAY +2 days" +%F)"
  G_MAIL="smoke13.rosa.$RANDOM.$TS@example.com"
  newstudent() {  # newstudent <first name> -> id (status in $TMP/st.code)
    req "$TMP/SA" POST /students "{\"firstName\":\"$1\",\"lastName\":\"Trece Smoke\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"isPrimary\":true,\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Trece\",\"documentNumber\":\"$(dni)\",\"phone\":\"9$(printf '%08d' $((RANDOM * 3 + RANDOM)))\",\"email\":\"$1.$G_MAIL\",\"dataConsent\":true}}]}" >"$TMP/st.code"
    jget id
  }
  enrollin() { req "$TMP/SA" POST /enrollments "{\"studentId\":\"$1\",\"groupId\":\"$G1\",\"startDate\":\"$TODAY\"}" >/dev/null; jget id; }
  qr() { req "$TMP/SA" GET "/students/$1/qr" >/dev/null; jget payload; }
  scanqr() { req "$TMP/SA" POST /attendance/scan "{\"qr\":\"$1\",\"clientRef\":\"$(v7)\"}" "$SITE_A"; }
  c1="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B13 $TS\",\"schedules\":[{\"weekday\":\"MONDAY\",\"startTime\":\"16:00\",\"endTime\":\"17:00\"}]}")"; G1="$(jget id)"
  ST1="$(newstudent Mateo)"; E1="$(enrollin "$ST1")"; Q1="$(qr "$ST1")"
  pass_if "setup: group, student with guardian, enrollment, QR" '[ "$c1" = "201" ] && [ -n "$ST1" ] && [ -n "$E1" ] && [ -n "$Q1" ]' "group=$c1 st=$ST1 e=$E1"

  # ---- 5. The client's case: "Finalizar matrícula" and then the QR saved on the phone
  c1="$(scanqr "$Q1")"; k1="$(jget code)"
  c2="$(req "$TMP/SA" POST "/enrollments/$E1/end" '{}')"
  c3="$(scanqr "$Q1")"; k3="$(jget code)"
  ended_at="$(sql "SELECT ended_at IS NOT NULL FROM enrollments WHERE id = :'e';" -v e="$E1")"
  pass_if "QR: enrolled student is not refused; after 'Finalizar matrícula' the saved QR -> 409 STUDENT_NOT_ENROLLED" '[ "$k1" != "STUDENT_NOT_ENROLLED" ] && [ "$c2" = "200" ] && [ "$c3$k3" = "409STUDENT_NOT_ENROLLED" ] && [ "$ended_at" = "t" ]' "before=$c1 $k1 end=$c2 after=$c3 $k3 ended_at=$ended_at"
  ST2="$(newstudent Lucia)"; E2="$(enrollin "$ST2")"; Q2="$(qr "$ST2")"
  req "$TMP/SA" PATCH "/enrollments/$E2" '{"status":"PAUSED"}' >/dev/null
  c1="$(scanqr "$Q2")"; k1="$(jget code)"
  ST3="$(newstudent Diego)"; E3="$(enrollin "$ST3")"; Q3="$(qr "$ST3")"
  c2="$(req "$TMP/SA" POST "/enrollments/$E3/leaves" "{\"startDate\":\"$TODAY\",\"endDate\":\"$IN2\",\"reason\":\"Lesión en el tobillo\"}")"
  c3="$(scanqr "$Q3")"; k3="$(jget code)"; until="$(jget leaveUntil)"
  n="$(sql "SELECT count(*) FROM attendances WHERE student_id IN (:'a', :'b', :'c') AND checked_in_at > now() - interval '10 minutes';" -v a="$ST1" -v b="$ST2" -v c="$ST3")"
  pass_if "QR: paused -> ENROLLMENT_PAUSED; on leave -> STUDENT_ON_LEAVE with its end; nothing recorded after end/pause/leave" '[ "$c1$k1" = "409ENROLLMENT_PAUSED" ] && [ "$c2" = "201" ] && [ "$c3$k3" = "409STUDENT_ON_LEAVE" ] && [ "$until" = "$IN2" ] && [ "${n:-9}" -le 1 ]' "paused=$c1 $k1 leave=$c2 scan=$c3 $k3 until=$until rows=$n"

  # ---- 1. Payment plan: 50 % due 5 days ago, 50 % in 15 days -> only the first half is debt
  ST4="$(newstudent Ana)"
  c1="$(req "$TMP/SA" POST /charges "{\"studentId\":\"$ST4\",\"concept\":\"OTHER\",\"description\":\"Matricula smoke\",\"amount\":\"100.00\",\"dueDate\":\"$PAST\"}")"; CH4="$(jget id)"
  c2="$(req "$TMP/SA" PUT "/charges/$CH4/installments" "{\"parts\":[{\"amount\":\"50.00\",\"dueDate\":\"$PAST\"},{\"amount\":\"50.00\",\"dueDate\":\"$LATER\"}],\"note\":\"Acuerdo smoke\"}")"; parts="$(jget installments.length)"
  c3="$(req "$TMP/SA" GET "/students/$ST4/billing")"; od="$(jget overdueAmount)"; nd="$(jget nextDueDate)"; na="$(jget nextDueAmount)"
  req "$TMP/SA" GET "/charges/$CH4" >/dev/null; cn="$(jget nextDueDate)"
  c4="$(req "$TMP/SA" PUT "/charges/$CH4/installments" "{\"parts\":[{\"amount\":\"50.00\",\"dueDate\":\"$PAST\"},{\"amount\":\"40.00\",\"dueDate\":\"$LATER\"}]}")"; k4="$(jget code)"
  pass_if "pago a cuenta: 2-part plan saved; only the part due counts (50.00 overdue), next payment = part 2 ($LATER, 50.00); bad sum -> 409 INSTALLMENTS_INVALID" '[ "$c1$c2$c3" = "201200200" ] && [ "$parts" = "2" ] && [ "$od" = "50.00" ] && [ "$nd$na" = "${LATER}50.00" ] && [ "$cn" = "$PAST" ] && [ "$c4$k4" = "409INSTALLMENTS_INVALID" ]' "got $c1 $c2 $c3 parts=$parts overdue=$od next=$nd $na charge-next=$cn bad=$c4 $k4"

  # ---- 4. Debt reminder by hand: GENERAL_ADMIN may send it (its only write), once a day
  c1="$(req "$TMP/GEN" POST "/students/$ST4/debt-reminder" '' "$SITE_A")"; o1="$(jget outcome)"; a1="$(jget overdueAmount)"
  c2="$(req "$TMP/SA" POST "/students/$ST4/debt-reminder")"; o2="$(jget outcome)"
  c3="$(req "$TMP/GEN" POST /charges "{\"studentId\":\"$ST4\",\"concept\":\"OTHER\",\"description\":\"x\",\"amount\":\"1.00\"}" "$SITE_A")"; k3="$(jget code)"
  c4="$(req "$TMP/SA" GET /debt-reminders/preview)"; prov="$(jget provider)"; en="$(jget emailEnabled)"
  rows="$(sql "SELECT count(*) FROM email_outbox WHERE related_id = :'s' AND template = 'PAYMENT_OVERDUE';" -v s="$ST4")"
  pass_if "debt email: GENERAL_ADMIN queues it (50.00), second press same day ALREADY_SENT, GENERAL_ADMIN still cannot charge, 1 outbox row" '[ "$c1$o1$a1" = "200QUEUED50.00" ] && [ "$c2$o2" = "200ALREADY_SENT" ] && [ "$c3$k3" = "403READ_ONLY_ROLE" ] && [ "$c4$en$prov" = "200truelog" ] && [ "$rows" = "1" ]' "got $c1 $o1 $a1 / $c2 $o2 / $c3 $k3 / $c4 $en $prov / rows=$rows"
  leakaudit="$(sql "SELECT count(*) FROM audit_logs WHERE action = 'DEBT_REMINDER_SENT' AND entity_id = :'s' AND after::text LIKE '%@%';" -v s="$ST4")"
  pass_if "debt email audit has no email addresses" '[ "$leakaudit" = "0" ]' "leak=$leakaudit"

  # ---- 2. Uniform delivered, once per charge
  c1="$(req "$TMP/SA" POST /charges "{\"studentId\":\"$ST4\",\"concept\":\"UNIFORM\",\"description\":\"Uniforme smoke\",\"amount\":\"80.00\"}")"; CU="$(jget id)"
  c2="$(req "$TMP/SA" POST "/students/$ST4/uniform-deliveries" "{\"chargeId\":\"$CU\",\"items\":\"Camiseta y short talla 12\",\"receivedBy\":\"Mamá\"}")"
  c3="$(req "$TMP/SA" POST "/students/$ST4/uniform-deliveries" "{\"chargeId\":\"$CU\",\"items\":\"Otra vez\"}")"; k3="$(jget code)"
  c4="$(req "$TMP/SA" GET "/students/$ST4/uniform-deliveries")"; us="$(jget status)"
  pass_if "uniform: delivered 201, same charge again 409 UNIFORM_ALREADY_DELIVERED, status DELIVERED" '[ "$c1$c2" = "201201" ] && [ "$c3$k3" = "409UNIFORM_ALREADY_DELIVERED" ] && [ "$c4$us" = "200DELIVERED" ]' "got $c1 $c2 $c3 $k3 $c4 $us"

  # ---- 6. Groups without a coach
  c1="$(req "$TMP/SA" GET "/groups?coach=missing")"; has="$(node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(String((b.items||[]).some(g=>g.id===process.argv[2])))' "$TMP/res.json" "$G1")"
  pass_if "groups?coach=missing lists the group without a coach" '[ "$c1$has" = "200true" ]' "got $c1 $has"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$SA_U" "$GEN_U" "$G_MAIL" "Trece Smoke" "$SMOKE_QR_KEY" "alq_at=" "alq_rt=" "ALQR1"; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails, names, QR payloads or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
MIG=$DBP/prisma/migrations/20261116000000_b13_client_feedback/migration.sql
pass_if "migration: RLS on the 3 new tables, API roles revoked, guard trigger DEFERRABLE, functions with empty search_path" '[ "$(grep -cE "ALTER TABLE public\.(charge_installments|uniform_deliveries|enrollment_leaves) ENABLE ROW LEVEL SECURITY" $MIG)" = "3" ] && grep -q "REVOKE ALL ON public.charge_installments, public.uniform_deliveries, public.enrollment_leaves" $MIG && grep -q "DEFERRABLE INITIALLY DEFERRED" $MIG && [ "$(grep -c "SET search_path = .." $MIG)" -ge 5 ]'
pass_if "only one new migration; previous migrations untouched" '[ "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | tr "\n" " ")" = "$MIG " ] && git diff --quiet HEAD -- $DBP/prisma/migrations'
pass_if "single overdue rule: no API query compares due_date + grace directly any more" '! grep -rnE "c\.due_date \+ (cs|st)\.payment_grace_days|due_date < \$\{cutoff\}" $API/src && grep -q "charge_overdue_amount" $API/src/modules/attendance/debt.service.ts && grep -q "charge_next_due" $API/src/common/sql/class-days.ts'
pass_if "read-only exception: ReadOnlyGuard lets through only the remind action; matrix gives remind to staff only" 'grep -q "const READ_ONLY_EXCEPTION = .remind.;" $API/src/common/auth/permission.guard.ts && grep -q "billing: { read: \[...STAFF_ROLES, .GUARDIAN.\], write: MANAGERS, remind: STAFF_ROLES }" packages/shared/src/permissions.ts && [ "$(grep -rn "@Permission(.billing., .remind.)" $API/src | wc -l)" = "3" ] && [ "$(grep -rn "., .remind.)" $API/src --include=*.controller.ts | wc -l)" = "3" ]'
pass_if "permission matrix: only the remind action changed" '[ "$(git diff HEAD -- packages/shared/src/permissions.ts | grep -cE "^[+-][^+-]")" -le 8 ] && ! git diff HEAD -- packages/shared/src/permissions.ts | grep -E "^[+-][^+-]" | grep -vE "remind|PERMISSION_ACTIONS|^-  billing: \\{ read|^\+ \*|^- \*"'
pass_if "scanner refuses before NO_CLASS_NOW (enrollmentStanding in scan, offline and makeup paths)" 'grep -q "assertStanding" $API/src/modules/attendance/scan.service.ts && grep -q "enrollmentStanding(tx, student.id, student.site.id" $API/src/modules/attendance/manual-attendance.service.ts && grep -q "endedAt: { gt: capturedAt }" $API/src/modules/attendance/enrollment-standing.ts && grep -q "STUDENT_NOT_ENROLLED" $API/src/modules/offline-sync/sync-rules.ts'
pass_if "web never offers a manual record for an unenrolled student (online and offline)" 'grep -q "case .STUDENT_NOT_ENROLLED.:" apps/web/src/lib/attendance/scan-outcome.ts && grep -q "standingToday" apps/web/src/lib/offline/evaluate.ts'
pass_if "debt emails: one per student and day, outbox only (no direct send), audit without addresses" 'grep -q "debt-reminder:\${studentId}:\${today}" $API/src/modules/billing/debt-reminders.service.ts && ! grep -q "provider.send\|fetch(" $API/src/modules/billing/debt-reminders.service.ts && grep -q "Never the address" $API/src/modules/billing/debt-reminders.service.ts'
pass_if "every raw query parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public unchanged (auth, health, local storage, cron controllers)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts " ]' "$pub"
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "web build"               pnpm --filter web build
rm -rf apps/web/.next
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
