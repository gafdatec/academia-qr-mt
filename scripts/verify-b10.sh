#!/usr/bin/env bash
# =============================================================================
# B10 verification (monthly fees anchored to the enrollment day, % / S/ discounts, manual
# charges, waivers, payments with receipts, credit, advance periods, voids, offline PAYMENT,
# billing cron, class cancellations and makeup credits), run by the HUMAN from the repo root:
#   bash scripts/verify-b10.sh 2>&1 | tee verify-b10.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite
# on the TEST database and starts the built API on :4098 against the TEST database with the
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
SMOKE_PORT=4098
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN_OK="http://localhost:3000"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b10.sh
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
section "2. B10 FILES"
BI=$API/src/modules/billing; CC=$API/src/modules/class-cancellations
for f in packages/shared/src/billing.ts packages/shared/src/billing.spec.ts packages/shared/src/class-cancellations.ts \
         $BI/billing.db.ts $BI/billing.mapper.ts $BI/billing.controller.ts $BI/billing.module.ts \
         $BI/billing-cron.service.ts $BI/billing-query.service.ts $BI/charges.service.ts \
         $BI/payments.service.ts $BI/student-account.service.ts $BI/family-notices.ts \
         $CC/class-cancellations.controller.ts $CC/class-cancellations.mapper.ts \
         $CC/class-cancellations.module.ts $CC/class-cancellations.service.ts $CC/makeup.db.ts \
         $DBP/prisma/migrations/20261112000000_b10_billing/migration.sql $DBP/test/billing-checks.int.spec.ts \
         $API/test/billing.e2e-spec.ts $API/test/billing-access.e2e-spec.ts $API/test/class-cancellations.e2e-spec.ts \
         $BI/payment-rules.ts packages/shared/src/billing-dto.ts docs/modules/b10-billing.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.6 (B10 + Railway; older notes and F1-F4 kept)" 'grep -q "Versión 2.6" docs/ARQUITECTURA.md && grep -q "Cambios v2.6 (B10 + hosting)" docs/ARQUITECTURA.md && grep -q "Cambios v2.5 (F4)" docs/ARQUITECTURA.md && grep -q "Cambios v2.1 (B9)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en B10" docs/ARQUITECTURA.md && [ "$(grep -c "Implementado en F" docs/ARQUITECTURA.md)" = "4" ] && grep -q "Railway" docs/ARQUITECTURA.md'
pass_if "api .env.example documents CRON_SECRET once (B10 section)" '[ "$(grep -c "^CRON_SECRET=" $API/.env.example)" = "1" ] && grep -q "B10 · scheduled jobs" $API/.env.example'
pass_if "AGENTS.md: Railway hosting, no waitUntil" 'grep -q "Railway" AGENTS.md && ! grep -q "waitUntil" AGENTS.md'
big="$(find $API/src $API/test packages/shared/src $DBP/test -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/billing.e2e-spec.ts $API/test/billing-access.e2e-spec.ts $API/test/class-cancellations.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B10 e2e specs have >= 17 tests" '[ "${n_it:-0}" -ge 17 ]' "found ${n_it:-0}"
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
if vitest_ok "$TMP/out" 44; then SUMMARY+=("PASS  test:int all passed, >= 44 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 44, all passed)"); fi
pass_if "test:int ran billing-checks, seed and security (RLS)" 'nocolor "$TMP/out" | grep -q "billing-checks" && nocolor "$TMP/out" | grep -q "seed" && nocolor "$TMP/out" | grep -q "security"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 212; then SUMMARY+=("PASS  e2e all passed, >= 212 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 212, all passed)"); fi
for f in billing.e2e-spec.ts billing-access.e2e-spec.ts class-cancellations.e2e-spec.ts fee-plans.e2e-spec.ts enrollments.e2e-spec.ts \
         offline-sync.e2e-spec.ts attendance-manual.e2e-spec.ts attendance-scan.e2e-spec.ts students-lifecycle.e2e-spec.ts; do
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

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  SMOKE_QR_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  CRON="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" QR_SIGNING_PRIVATE_KEY="$SMOKE_QR_KEY" \
     CRON_SECRET="$CRON" exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_A="$(mksite "ZS-$((RANDOM % 900 + 100))")"; SITE_B="$(mksite "ZT-$((RANDOM % 900 + 100))")"
  CODE_A="$(sql "SELECT code FROM sites WHERE id = :'s';" -v s="$SITE_A")"
  GEN_U="smoke10.gen.$TS@example.com"; SA_U="smoke10.sa.$TS@example.com"; SB_U="smoke10.sb.$TS@example.com"
  GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"; SA_ID="$(mkuser "$SA_U" SITE_ADMIN)"; SB_ID="$(mkuser "$SB_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SB_ID" -v s="$SITE_B"
  pass_if "smoke: fixture sites/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SITE_B" ] && [ -n "$SA_ID" ] && [ -n "$SB_ID" ] && [ -n "$GEN_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in GEN SA SB; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  TODAY="$(TZ=America/Lima date +%F)"
  NEXT="$(node -e 'const [y,m,d]=process.argv[1].split("-").map(Number);const i=y*12+m;const Y=Math.floor(i/12),M=i%12+1;const L=new Date(Date.UTC(Y,M,0)).getUTCDate();process.stdout.write(`${Y}-${String(M).padStart(2,"0")}-${String(Math.min(d,L)).padStart(2,"0")}`)' "$TODAY")"
  c="$(req "$TMP/SA" POST /fee-plans "{\"name\":\"Mensualidad Smoke $TS\",\"amount\":\"170.00\"}")"; PLAN="$(jget id)"; cd_="$(jget cycleDays)"
  c2="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B10 $TS\",\"schedules\":[{\"weekday\":\"MONDAY\",\"startTime\":\"16:00\",\"endTime\":\"17:30\"}]}")"; GR="$(jget id)"
  SCHED="$(jget schedules.0.id)"
  pass_if "setup: monthly plan (no cycle days) and group" '[ "$c$c2" = "201201" ] && [ -n "$PLAN" ] && [ -z "$cd_" ] && [ -n "$GR" ]' "got $c $c2 cycleDays=$cd_"
  mkst() { req "$TMP/SA" POST /students "{\"firstName\":\"Mateo\",\"lastName\":\"Smoke Bocho\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smoke Bocho\",\"documentNumber\":\"$(dni)\",\"phone\":\"987654321\",\"email\":\"smoke10.$RANDOM$RANDOM.$TS@example.com\",\"dataConsent\":true}}]}" >/dev/null; jget id; }
  ST1="$(mkst)"
  c="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST1\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"startDate\":\"$TODAY\",\"discountPercent\":20,\"discountReason\":\"Hermanos\"}")"
  EN="$(jget id)"; nps="$(jget nextPeriodStart)"; anc="$(jget billingAnchorDate)"
  pass_if "enroll: 201, anchor = start day, next period = same day next month" '[ "$c" = "201" ] && [ "$anc" = "$TODAY" ] && [ "$nps" = "$NEXT" ]' "got $c anchor=$anc next=$nps (expected $TODAY / $NEXT)"
  row="$(sql "SELECT concept, amount, discount, status, due_date::text, period_start::text FROM charges WHERE enrollment_id = :'e';" -v e="$EN")"
  pass_if "db: first monthly fee issued (170 - 20 % = 136, due today)" '[ "$row" = "MONTHLY_FEE|170.00|34.00|PENDING|$TODAY|$TODAY" ]' "got $row"

  REF="$(v7)"
  c="$(req "$TMP/SA" POST /payments "{\"studentId\":\"$ST1\",\"amount\":\"200\",\"method\":\"YAPE\",\"clientRef\":\"$REF\"}")"
  PAY="$(jget payment.id)"; rc="$(jget payment.receiptNumber)"; un="$(jget payment.unallocated)"
  pass_if "payment: 201, receipt $CODE_A-000001, S/ 64 left as credit" '[ "$c" = "201" ] && [ "$rc" = "$CODE_A-000001" ] && [ "$un" = "64.00" ]' "got $c $rc unallocated=$un"
  c="$(req "$TMP/SA" POST /payments "{\"studentId\":\"$ST1\",\"amount\":\"200\",\"method\":\"YAPE\",\"clientRef\":\"$REF\"}")"; rp="$(jget replayed)"
  n="$(sql "SELECT count(*) FROM payments WHERE student_id = :'s';" -v s="$ST1")"
  pass_if "payment: same clientRef = 200 replayed, still one row" '[ "$c$rp" = "200true" ] && [ "$n" = "1" ]' "got $c $rp rows=$n"
  c="$(req "$TMP/SA" GET "/students/$ST1/billing")"; st="$(jget status)"; cr="$(jget creditBalance)"; nd="$(jget nextDueDate)"
  pass_if "account: UP_TO_DATE, credit 64.00, next payment = same day next month" '[ "$c$st$cr" = "200UP_TO_DATE64.00" ] && [ "$nd" = "$NEXT" ]' "got $c $st $cr $nd"
  c="$(req "$TMP/SA" POST /charges "{\"studentId\":\"$ST1\",\"concept\":\"UNIFORM\",\"description\":\"Uniforme\",\"amount\":\"80\"}")"
  UNI="$(jget id)"; us="$(jget status)"; ub="$(jget balance)"
  pass_if "manual charge: credit applied right away (PARTIALLY_PAID, owes 16.00)" '[ "$c$us$ub" = "201PARTIALLY_PAID16.00" ]' "got $c $us $ub"
  c="$(req "$TMP/SA" POST "/payments/$PAY/void" '{"reason":"Error de digitación"}')"; vs="$(jget payment.status)"
  st="$(sql "SELECT string_agg(status::text, ',' ORDER BY due_date, concept) FROM charges WHERE student_id = :'s';" -v s="$ST1")"
  pass_if "void: payment VOIDED, both charges reopen" '[ "$c$vs" = "200VOIDED" ] && [ "$st" = "PENDING,PENDING" ]' "got $c $vs charges=$st"
  c="$(req "$TMP/SA" POST "/charges/$UNI/waive" '{"reason":"Donación"}')"; ws="$(jget status)"
  au="$(sql "SELECT string_agg(action::text, ',' ORDER BY created_at) FROM audit_logs WHERE entity_id IN (:'p', :'u');" -v p="$PAY" -v u="$UNI")"
  pass_if "waive: WAIVED; audit CREATE/PAYMENT_VOIDED/CHARGE_WAIVED" '[ "$c$ws" = "200WAIVED" ] && [[ $au == *PAYMENT_VOIDED* ]] && [[ $au == *CHARGE_WAIVED* ]]' "got $c $ws audit=$au"
  c="$(req "$TMP/SB" GET "/students/$ST1/billing")"; c2="$(req "$TMP/SB" GET "/payments/$PAY")"
  c3="$(req "$TMP/GEN" POST /payments "{\"studentId\":\"$ST1\",\"amount\":\"1\",\"method\":\"CASH\",\"clientRef\":\"$(v7)\"}")"; e3="$(errcode)"
  pass_if "scope: other site 404; GENERAL_ADMIN 403 READ_ONLY_ROLE" '[ "$c$c2" = "404404" ] && [ "$c3$e3" = "403READ_ONLY_ROLE" ]' "got $c $c2 $c3 $e3"
  al="$(sql "SELECT count(*) FROM payments p JOIN payment_allocations a ON a.payment_id = p.id GROUP BY p.id HAVING sum(a.amount) > p.amount;")"
  pass_if "db: no payment over-allocated" '[ -z "$al" ]' "got $al"

  c="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer wrong" "$BASE/cron/billing")"
  c2="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer $CRON" "$BASE/cron/billing")"; fl="$(jget failures)"; td="$(jget today)"
  pass_if "cron: wrong secret 401, right secret 200 (no failures, today = Lima)" '[ "$c$c2$fl" = "4012000" ] && [ "$td" = "$TODAY" ]' "got $c $c2 failures=$fl today=$td"
  n1="$(sql "SELECT count(*) FROM charges WHERE enrollment_id = :'e';" -v e="$EN")"
  curl -s -o /dev/null -X POST -H "Authorization: Bearer $CRON" "$BASE/cron/billing"
  n2="$(sql "SELECT count(*) FROM charges WHERE enrollment_id = :'e';" -v e="$EN")"
  pass_if "cron: idempotent (second run issues nothing new)" '[ "$n1" = "$n2" ]' "got $n1 then $n2"

  # ---- Class cancellation on the next Monday (credits for ACTIVE enrollments)
  MON="$(node -e 'let d=new Date(process.argv[1]+"T00:00:00Z");do{d.setUTCDate(d.getUTCDate()+1)}while(d.getUTCDay()!==1);process.stdout.write(d.toISOString().slice(0,10))' "$TODAY")"
  c="$(req "$TMP/SA" POST /class-cancellations "{\"groupId\":\"$GR\",\"sessionDate\":\"$MON\",\"reason\":\"Lluvia intensa\"}")"; CAN="$(jget id)"; cg="$(jget creditsGranted)"
  c2="$(req "$TMP/SA" POST /class-cancellations "{\"groupId\":\"$GR\",\"sessionDate\":\"$MON\",\"groupScheduleId\":\"$SCHED\",\"reason\":\"Lluvia\"}")"; e2="$(errcode)"
  pass_if "cancellation: 201 with 1 credit; again (slot) 409 CLASS_ALREADY_CANCELLED" '[ "$c$cg" = "2011" ] && [ "$c2$e2" = "409CLASS_ALREADY_CANCELLED" ]' "got $c $cg / $c2 $e2"
  c="$(req "$TMP/SA" GET "/students/$ST1/makeup-credits")"; cs="$(jget 0.state)"
  ob="$(sql "SELECT count(*) FROM email_outbox WHERE related_id = :'c' AND template = 'CLASS_CANCELLED';" -v c="$CAN")"
  pass_if "credits: AVAILABLE for the student; guardian email queued" '[ "$c$cs" = "200AVAILABLE" ] && [ "$ob" = "1" ]' "got $c $cs outbox=$ob"
  c="$(req "$TMP/SA" POST "/class-cancellations/$CAN/revoke" '{"reason":"Se pudo jugar"}')"
  rv="$(sql "SELECT count(*) FROM makeup_credits WHERE cancellation_id = :'c' AND revoked_at IS NOT NULL;" -v c="$CAN")"
  pass_if "revoke: 200, unused credit revoked" '[ "$c" = "200" ] && [ "$rv" = "1" ]' "got $c revoked=$rv"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$SA_U" "$GEN_U" "$SMOKE_QR_KEY" "$CRON" "alq_at=" "alq_rt=" "Smoke Bocho"; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails, names, keys, cron secret or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
BC=$API/src/modules/billing/billing.controller.ts; CCC=$API/src/modules/class-cancellations/class-cancellations.controller.ts
routes="$(cat "$BC" "$CCC" | grep -cE '@(Get|Post|Patch|Put|Delete)\(')"
perms="$(cat "$BC" "$CCC" | grep -cE "@Permission\('(billing|attendance)', '(read|write)'\)")"
pub="$(grep -c '@Public()' "$BC")"
pass_if "billing + cancellation routes: @Permission on all but the cron route (@Public + secret)" '[ "$routes" = "$((perms + 1))" ] && [ "$pub" = "1" ] && grep -q "timingSafeEqual" "$BC"' "routes=$routes permissions=$perms public=$pub"
pass_if "money writes serialized per student (lockBilling in payments, charges, cron, enrollments)" 'grep -q "lockBilling(tx" $API/src/modules/billing/payments.service.ts && grep -q "lockBilling(tx" $API/src/modules/billing/charges.service.ts && grep -q "lockBilling(tx" $API/src/modules/billing/billing-cron.service.ts && grep -q "lockBilling(tx" $API/src/modules/enrollments/enrollments.service.ts && grep -q "lockBilling(tx" $API/src/modules/enrollments/enrollment-changes.service.ts'
pass_if "staff queries scoped (scopeWhere) and families via studentVisibleWhere" '[ "$(grep -c "scopeWhere(ctx)" $API/src/modules/billing/payments.service.ts)" -ge 2 ] && grep -q "scopeWhere(ctx)" $API/src/modules/billing/charges.service.ts && grep -q "studentVisibleWhere(ctx)" $API/src/modules/billing/student-account.service.ts'
MIG=$DBP/prisma/migrations/20261112000000_b10_billing/migration.sql
pass_if "migration: allocation guard trigger, RLS on new tables, live-cancellation unique, charge status CHECKs" 'grep -q "CREATE TRIGGER payment_allocations_guard" $MIG && grep -q "class_cancellations ENABLE ROW LEVEL SECURITY" $MIG && grep -q "makeup_credits ENABLE ROW LEVEL SECURITY" $MIG && grep -q "class_cancellations_live_key" $MIG && grep -q "charges_status_paid_chk" $MIG'
pass_if "money never as JS floats in billing (no parseFloat/Number(amount))" '! grep -rnE "parseFloat|Number\(.*(amount|discount)" $API/src/modules/billing'
pass_if "emails only through email_outbox (no mail client in B10)" '! grep -rniE "resend|nodemailer|sendMail" $API/src/modules/billing $API/src/modules/class-cancellations'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public only on auth, health, local storage and the cron controller" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts " ]' "$pub"
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in the API" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pass_if "no dependency changes in B10" 'git diff --quiet HEAD -- package.json apps/api/package.json apps/web/package.json packages/shared/package.json packages/database/package.json pnpm-lock.yaml'
newmig="$(git ls-files -o --exclude-standard $DBP/prisma/migrations | tr '\n' ' ')"
pass_if "only the B10 migration is new; applied migrations untouched" '[ "$newmig" = "$MIG " ] && git diff --quiet HEAD -- $DBP/prisma/migrations' "$newmig"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "web typecheck (shared DTO changes)" pnpm --filter web typecheck
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
