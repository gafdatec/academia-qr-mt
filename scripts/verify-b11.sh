#!/usr/bin/env bash
# =============================================================================
# B11 verification (email outbox delivered by the dispatcher with the log provider, Mailtrap
# adapter, React Email templates in @alq/email, one attendance email per student and day to the
# primary guardian, in-app notifications API, fee reminders, maintenance and support view),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b11.sh 2>&1 | tee verify-b11.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite
# on the TEST database and starts the built API on :4098 against the TEST database with the
# `local` storage driver and the `log` mail provider (nothing leaves the machine; smoke data
# gets unique names, never the dev DB).
# Section 3 deletes node_modules and reinstalls (frozen lockfile).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SMOKE_PORT=4097
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN_OK="http://localhost:3000"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b11.sh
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
section "2. B11 FILES"
NO=$API/src/modules/notifications; MA=$API/src/infra/mail; EM=packages/email
for f in $EM/package.json $EM/tsconfig.json $EM/tsup.config.ts $EM/vitest.config.ts $EM/src/index.ts $EM/src/layout.tsx \
         $EM/src/payloads.ts $EM/src/render.tsx $EM/src/render.spec.ts $EM/src/templates/attendance.tsx \
         $EM/src/templates/password-reset.tsx $EM/src/templates/payment-receipt.tsx $EM/src/templates/class-cancelled.tsx \
         $MA/mail.module.ts $MA/mail.service.ts $MA/mail-dispatcher.service.ts $MA/mail-provider.ts $MA/log-provider.ts \
         $MA/mailtrap-provider.ts $MA/email-gate.ts $MA/outbox.db.ts $MA/mail.spec.ts \
         $NO/notifications.module.ts $NO/notifications.controller.ts $NO/notifications.service.ts $NO/notifications.mapper.ts \
         $NO/reminders.service.ts $NO/maintenance.service.ts $NO/email-outbox.service.ts \
         $API/src/common/auth/cron-auth.ts $API/src/modules/people/notice-recipients.ts \
         packages/shared/src/notifications.ts packages/shared/src/notifications.spec.ts \
         $DBP/prisma/migrations/20261113000000_b11_notifications/migration.sql $DBP/test/notifications-checks.int.spec.ts \
         $API/test/notifications.e2e-spec.ts $API/test/notifications-email.e2e-spec.ts \
         $API/test/notifications-jobs.e2e-spec.ts $API/test/notifications-templates.e2e-spec.ts docs/modules/b11-notifications.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.12 (B11, Mailtrap, decision 17; older notes kept)" 'grep -q "Versión 2.12" docs/ARQUITECTURA.md && grep -q "Cambios v2.12 (B11)" docs/ARQUITECTURA.md && grep -q "Cambios v2.11 (F9)" docs/ARQUITECTURA.md && grep -q "Cambios v2.6 (B10 + hosting)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en B11" docs/ARQUITECTURA.md && grep -q "^17\. \*\*Correo\*\*" docs/ARQUITECTURA.md && grep -q "Mailtrap" docs/ARQUITECTURA.md'
pass_if "api .env.example documents the B11 mail variables once (B1 Resend lines removed)" '[ "$(grep -c "^MAIL_PROVIDER=" $API/.env.example)" = "1" ] && [ "$(grep -c "^MAIL_FROM=" $API/.env.example)" = "1" ] && ! grep -qE "^(RESEND_API_KEY|MAIL_DRIVER)=" $API/.env.example && [ "$(grep -c "^EMAIL_ENABLED_TEMPLATES=" $API/.env.example)" = "1" ] && grep -q "^MAILTRAP_API_TOKEN=" $API/.env.example && grep -q "B11 · email" $API/.env.example && [ "$(grep -c "^CRON_SECRET=" $API/.env.example)" = "1" ]'
pass_if "AGENTS.md: Mailtrap + MailService.isEnabled/kick" 'grep -q "Mailtrap" AGENTS.md && grep -q "MailService.isEnabled" AGENTS.md && ! grep -q "Resend, one email per attendance" AGENTS.md'
big="$(find $API/src $API/test packages/shared/src packages/email/src $DBP/test \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/notifications*.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B11 e2e specs have >= 17 tests" '[ "${n_it:-0}" -ge 17 ]' "found ${n_it:-0}"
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
pass_if "unit tests ran @alq/email (render.spec)" 'nocolor "$TMP/out" | grep -q "@alq/email"'
step "build (root)"            pnpm build
pass_if "@alq/email built (dist/index.js)" '[ -f packages/email/dist/index.js ]'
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
if vitest_ok "$TMP/out" 46; then SUMMARY+=("PASS  test:int all passed, >= 46 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 46, all passed)"); fi
pass_if "test:int ran notifications-checks, seed and security (RLS)" 'nocolor "$TMP/out" | grep -q "notifications-checks" && nocolor "$TMP/out" | grep -q "seed" && nocolor "$TMP/out" | grep -q "security"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 229; then SUMMARY+=("PASS  e2e all passed, >= 229 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 229, all passed)"); fi
for f in notifications.e2e-spec.ts notifications-email.e2e-spec.ts notifications-jobs.e2e-spec.ts notifications-templates.e2e-spec.ts \
         attendance-scan.e2e-spec.ts attendance-scan-effects.e2e-spec.ts attendance-manual.e2e-spec.ts billing.e2e-spec.ts \
         class-cancellations.e2e-spec.ts offline-sync.e2e-spec.ts auth.e2e-spec.ts; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
fi

if want 8; then
section "8. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database, log mail provider)"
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
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bonce', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
mksite() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke Bonce', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="$1"; }
login() { curl -s -o "$TMP/login.json" -w '%{http_code}' -c "$3" -H "$J" -H "Origin: $ORIGIN_OK" \
            -d "{\"username\":\"$1\",\"password\":\"$2\"}" "$BASE/auth/login"; }
req() {  # req <jar> <METHOD> <path> [json]  -> status; body in $TMP/res.json, headers in $TMP/res.h
  if [ -n "${4:-}" ]; then
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "$J" -H "Origin: $ORIGIN_OK" -d "$4" "$BASE$3"
  else
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "Origin: $ORIGIN_OK" "$BASE$3"
  fi
}
cron() { curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer $2" "$BASE/cron/$1"; }
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
errcode() { jget code; }
dni() { printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 90000000 + 10000000 )); }
v7() { node -e 'const b=require("node:crypto").randomBytes(16);let t=BigInt(Date.now());for(let i=5;i>=0;i--){b[i]=Number(t&255n);t>>=8n}b[6]=(b[6]&15)|112;b[8]=(b[8]&63)|128;const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
# wait_sql <expected> <sql> [psql vars...]: polls up to 10 s (the API sends in the background)
wait_sql() { local want="$1" q="$2"; shift 2; local got=""; for _ in $(seq 1 20); do got="$(sql "$q" "$@")"; [ "$got" = "$want" ] && break; sleep 0.5; done; printf '%s' "$got"; }

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  SMOKE_QR_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  CRON="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  # Everything in the TEST database is fair game for the dispatcher: e2e leftovers get sent
  # (log provider) or fail on their fake payloads. Nothing leaves the machine.
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" QR_SIGNING_PRIVATE_KEY="$SMOKE_QR_KEY" \
     CRON_SECRET="$CRON" MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=true MAILTRAP_API_TOKEN= \
     MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= MAIL_FROM_NAME= MAIL_REPLY_TO= \
     EMAIL_ENABLED_TEMPLATES= exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_A="$(mksite "ZU-$((RANDOM % 900 + 100))")"
  SYS_U="smoke11.sys.$TS@example.com"; SA_U="smoke11.sa.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; SA_ID="$(mkuser "$SA_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  pass_if "smoke: fixture site/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SYS_ID" ] && [ -n "$SA_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in SYS SA; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  TODAY="$(TZ=America/Lima date +%F)"
  c1="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B11 uno $TS\",\"schedules\":[{\"weekday\":\"MONDAY\",\"startTime\":\"16:00\",\"endTime\":\"17:00\"}]}")"; G1="$(jget id)"
  c2="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B11 dos $TS\",\"schedules\":[{\"weekday\":\"MONDAY\",\"startTime\":\"17:00\",\"endTime\":\"18:00\"}]}")"; G2="$(jget id)"
  P1_MAIL="smoke11.rosa.$RANDOM.$TS@example.com"
  c3="$(req "$TMP/SA" POST /students "{\"firstName\":\"Mateo\",\"lastName\":\"Smoke Bonce\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smoke Bonce\",\"documentNumber\":\"$(dni)\",\"phone\":\"987654321\",\"email\":\"$P1_MAIL\",\"dataConsent\":true}}]}")"
  ST="$(jget id)"; GU1="$(jget guardians.0.guardianId)"
  GU2="$(sql "INSERT INTO guardians (id, first_name, last_name, document_number, phone, email, data_consent_at, updated_at) VALUES (gen_random_uuid(), 'Pedro', 'Smoke Bonce', :'d', '987000111', :'e', now(), now()) RETURNING id;" -v d="$(dni)" -v e="smoke11.pedro.$TS@example.com")"
  sql "INSERT INTO student_guardians (student_id, guardian_id, relationship, is_primary) VALUES (:'s', :'g', 'FATHER', false);" -v s="$ST" -v g="$GU2"
  c4="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$G1\",\"startDate\":\"$TODAY\"}")"
  c5="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$G2\",\"startDate\":\"$TODAY\"}")"
  pass_if "setup: 2 groups, student with primary mother + second guardian, 2 enrollments" '[ "$c1$c2$c3$c4$c5" = "201201201201201" ] && [ -n "$GU1" ] && [ -n "$GU2" ]' "got $c1 $c2 $c3 $c4 $c5"

  # ---- Attendance email: one per student and day, primary guardian only, sent after the commit
  KEY="attendance-day:$ST:$TODAY"
  c1="$(req "$TMP/SA" POST /attendance "{\"studentId\":\"$ST\",\"groupId\":\"$G1\",\"sessionDate\":\"$TODAY\",\"status\":\"PRESENT\",\"notes\":\"Registro smoke b11\",\"clientRef\":\"$(v7)\"}")"
  st1="$(wait_sql "SENT" "SELECT status FROM email_outbox WHERE idempotency_key = :'k';" -v k="$KEY")"
  row="$(sql "SELECT to_email, template, attempts, provider_message_id LIKE 'log-%' FROM email_outbox WHERE idempotency_key = :'k';" -v k="$KEY")"
  pass_if "attendance: 201, email SENT right after the commit (no cron), to the primary guardian" '[ "$c1" = "201" ] && [ "$st1" = "SENT" ] && [ "$row" = "$P1_MAIL|ATTENDANCE_CONFIRMATION|1|t" ]' "got $c1 status=$st1 row=$row"
  c2="$(req "$TMP/SA" POST /attendance "{\"studentId\":\"$ST\",\"groupId\":\"$G2\",\"sessionDate\":\"$TODAY\",\"status\":\"PRESENT\",\"notes\":\"Registro smoke b11\",\"clientRef\":\"$(v7)\"}")"
  sleep 1
  n="$(sql "SELECT count(*) FROM email_outbox WHERE payload->>'studentFirstName' = 'Mateo' AND idempotency_key LIKE :'k';" -v k="attendance-day:$ST:%")"
  n2="$(sql "SELECT count(*) FROM email_outbox WHERE to_email = :'e';" -v e="smoke11.pedro.$TS@example.com")"
  pass_if "attendance: second group the same day = no second email; second guardian never emailed" '[ "$c2" = "201" ] && [ "$n" = "1" ] && [ "$n2" = "0" ]' "got $c2 emails=$n pedro=$n2"

  # ---- In-app notifications (guardian portal account + staff)
  c="$(req "$TMP/SA" POST "/guardians/$GU1/account")"; GUSER="$(jget account.username)"; GTPW="$(jget temporaryPassword)"
  login "$GUSER" "$GTPW" "$TMP/GU" >/dev/null
  # the notice of the attendance above was written before the account existed: create one now
  c1="$(req "$TMP/SA" POST /payments "{\"studentId\":\"$ST\",\"amount\":\"20.00\",\"method\":\"YAPE\",\"clientRef\":\"$(v7)\"}")"; PAY="$(jget payment.id)"
  c2="$(req "$TMP/GU" GET /notifications)"; nt="$(jget items.0.type)"; NID="$(jget items.0.id)"; un="$(jget unread)"
  ob="$(sql "SELECT count(*) FROM email_outbox WHERE related_id = :'p';" -v p="$PAY")"
  pass_if "payment: in-app PAYMENT_RECEIVED for the guardian, NO receipt email (off by default)" '[ "$c1$c2" = "201200" ] && [ "$nt" = "PAYMENT_RECEIVED" ] && [ "$un" = "1" ] && [ "$ob" = "0" ]' "got $c1 $c2 type=$nt unread=$un outbox=$ob"
  c1="$(req "$TMP/SA" POST "/notifications/$NID/read")"; e1="$(errcode)"
  c2="$(req "$TMP/GU" POST "/notifications/$NID/read")"
  c3="$(req "$TMP/GU" GET /notifications/unread-count)"; u3="$(jget unread)"
  pass_if "notifications: someone else's -> 404; own read -> 204; unread 0" '[ "$c1$e1" = "404NOT_FOUND" ] && [ "$c2" = "204" ] && [ "$c3$u3" = "2000" ]' "got $c1 $e1 / $c2 / $c3 $u3"
  c1="$(req "$TMP/GU" GET "/notifications?pageSize=51")"; c2="$(req "$TMP/SA" GET /notifications)"; c3="$(req "$TMP/SA" POST /notifications/read-all)"
  pass_if "notifications: pageSize 51 -> 400; staff list 200; read-all 204" '[ "$c1$c2$c3" = "400200204" ]' "got $c1 $c2 $c3"

  # ---- Fee reminders (in-app only) and cron auth
  sql "INSERT INTO charges (id, student_id, site_id, description, amount, due_date, concept, updated_at) VALUES (gen_random_uuid(), :'s', :'t', 'Mensualidad smoke', 170, (now() AT TIME ZONE 'America/Lima')::date - 10, 'MONTHLY_FEE', now());" -v s="$ST" -v t="$SITE_A"
  c1="$(cron reminders wrong-secret)"; c2="$(cron reminders "$CRON")"; td="$(jget today)"
  GUID="$(sql "SELECT user_id FROM guardians WHERE id = :'g';" -v g="$GU1")"
  r1="$(sql "SELECT count(*) FROM notifications WHERE user_id = :'u' AND type = 'PAYMENT_OVERDUE';" -v u="$GUID")"
  s1="$(sql "SELECT count(*) FROM notifications WHERE user_id = :'u' AND title = 'Resumen de cuotas';" -v u="$SA_ID")"
  cron reminders "$CRON" >/dev/null
  r2="$(sql "SELECT count(*) FROM notifications WHERE user_id = :'u' AND type = 'PAYMENT_OVERDUE';" -v u="$GUID")"
  pass_if "reminders: 401 wrong secret; overdue notice + site summary once (2nd run adds nothing)" '[ "$c1$c2" = "401200" ] && [ "$td" = "$TODAY" ] && [ "$r1" = "1" ] && [ "$s1" = "1" ] && [ "$r2" = "1" ]' "got $c1 $c2 today=$td overdue=$r1/$r2 summary=$s1"
  oe="$(sql "SELECT count(*) FROM email_outbox WHERE to_email = :'e' AND template <> 'ATTENDANCE_CONFIRMATION';" -v e="$P1_MAIL")"
  pass_if "reminders: no reminder email (in-app only)" '[ "$oe" = "0" ]' "got $oe"

  # ---- Password reset email: sent, then the link is wiped by maintenance
  curl -s -o /dev/null -X POST -H "$J" -H "Origin: $ORIGIN_OK" -d "{\"email\":\"$SA_U\"}" "$BASE/auth/password/forgot"
  rs="$(wait_sql "SENT" "SELECT status FROM email_outbox WHERE related_id = :'u' AND template = 'PASSWORD_RESET';" -v u="$SA_ID")"
  c="$(cron maintenance "$CRON")"; cl="$(jget resetLinksCleared)"
  ru="$(sql "SELECT count(*) FROM email_outbox WHERE related_id = :'u' AND template = 'PASSWORD_RESET' AND payload ? 'resetUrl';" -v u="$SA_ID")"
  pass_if "reset email SENT; maintenance 200 removes its link from the outbox" '[ "$rs" = "SENT" ] && [ "$c" = "200" ] && [ "${cl:-0}" -ge 1 ] && [ "$ru" = "0" ]' "got status=$rs $c cleared=$cl left=$ru"
  c1="$(cron email "$CRON")"; cs="$(jget claimed)"
  pass_if "cron/email: 200 with a dispatch summary" '[ "$c1" = "200" ] && [ -n "$cs" ]' "got $c1 claimed=$cs"

  # ---- Support view (SYSTEM_ADMIN only)
  c1="$(req "$TMP/SA" GET /email-outbox)"; c2="$(req "$TMP/SYS" GET "/email-outbox?template=ATTENDANCE_CONFIRMATION&status=SENT&pageSize=100")"
  masked="$(node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(String(b.items.length>0&&b.items.every(i=>/\*\*\*@/.test(i.toEmail)&&!("payload" in i))))' "$TMP/res.json")"
  c3="$(req "$TMP/SYS" GET /email-outbox/stats)"; pv="$(jget provider)"; sd="$(jget sentToday)"; en="$(jget enabledTemplates)"
  pass_if "support: SITE_ADMIN 403; SYSTEM_ADMIN list masked without payload; stats (log, sent today >= 2, defaults)" '[ "$c1$c2$c3" = "403200200" ] && [ "$masked" = "true" ] && [ "$pv" = "log" ] && [ "${sd:-0}" -ge 2 ] && [ "$en" = "[\"ATTENDANCE_CONFIRMATION\",\"PASSWORD_RESET\"]" ]' "got $c1 $c2 $c3 masked=$masked provider=$pv sent=$sd enabled=$en"
  FID="$(sql "INSERT INTO email_outbox (id, template, to_email, subject, payload, idempotency_key, status, attempts, last_error, updated_at) VALUES (gen_random_uuid(), 'ATTENDANCE_CONFIRMATION', 'nadie@example.com', 'Smoke', '{}', :'k', 'FAILED', 5, 'HTTP 429', now()) RETURNING id;" -v k="smoke11:$TS")"
  c1="$(req "$TMP/SYS" POST "/email-outbox/$FID/retry")"; st="$(jget status)"
  fin="$(wait_sql "FAILED" "SELECT status FROM email_outbox WHERE id = :'i';" -v i="$FID")"; le="$(sql "SELECT last_error FROM email_outbox WHERE id = :'i';" -v i="$FID")"
  c2="$(req "$TMP/SYS" POST "/email-outbox/$FID/retry")"
  au="$(sql "SELECT count(*) FROM audit_logs WHERE entity = 'email_outbox' AND entity_id = :'i';" -v i="$FID")"
  pass_if "retry: 200 PENDING, audited; its bad payload then fails for good (PAYLOAD_INVALID)" '[ "$c1$st" = "200PENDING" ] && [ "$fin" = "FAILED" ] && [[ $le == PAYLOAD_INVALID* ]] && [ "$c2" = "200" ] && [ "$au" -ge 1 ]' "got $c1 $st -> $fin ($le) again=$c2 audit=$au"
  bad="$(sql "SELECT count(*) FROM email_outbox WHERE status = 'PROCESSING' AND next_attempt_at < now() - interval '5 minutes';")"
  pass_if "db: no abandoned PROCESSING claims" '[ "$bad" = "0" ]' "got $bad"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$GTPW" "$SA_U" "$SYS_U" "$P1_MAIL" "$SMOKE_QR_KEY" "$CRON" "alq_at=" "alq_rt=" "Smoke Bonce" "token="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails, names, keys, cron secret, cookies or reset tokens" '[ "$leak" = "0" ]'
  pass_if "smoke: the log provider logged deliveries (ids only)" 'grep -q "\"sent\" by the log provider" "$TMP/api.log"'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
NC=$API/src/modules/notifications/notifications.controller.ts
routes="$(grep -cE '@(Get|Post|Patch|Put|Delete)\(' "$NC")"
self="$(grep -c '@SelfService()' "$NC")"; manage="$(grep -c "@Permission('notifications', 'manage')" "$NC")"; pub="$(grep -c '@Public()' "$NC")"
pass_if "notifications routes: 4 @SelfService, 3 manage (SYSTEM_ADMIN), 3 @Public cron routes = all" '[ "$routes" = "10" ] && [ "$self" = "4" ] && [ "$manage" = "3" ] && [ "$pub" = "3" ] && [ "$(grep -c "assertCronSecret" "$NC")" = "4" ]' "routes=$routes self=$self manage=$manage public=$pub"
pass_if "cron secret compared in constant time (shared helper, billing uses it too)" 'grep -q "timingSafeEqual" $API/src/common/auth/cron-auth.ts && grep -q "assertCronSecret" $API/src/modules/billing/billing.controller.ts'
pass_if "notifications.manage = SYSTEM_ADMIN only" 'grep -q "notifications: { read: EVERYONE, write: MANAGERS, manage: \[.SYSTEM_ADMIN.\] }" packages/shared/src/permissions.ts'
pass_if "own notifications only (userId = ctx.userId in every query)" '[ "$(grep -c "userId: ctx.userId" $API/src/modules/notifications/notifications.service.ts $API/src/modules/notifications/notifications.mapper.ts | awk -F: "{s+=\$2} END {print s}")" -ge 3 ]'
pass_if "claim uses FOR UPDATE SKIP LOCKED; closing a row checks the claim (status + attempts)" 'grep -q "FOR UPDATE SKIP LOCKED" $API/src/infra/mail/outbox.db.ts && [ "$(grep -c "status = .PROCESSING. AND attempts = " $API/src/infra/mail/outbox.db.ts)" = "3" ]'
pass_if "emails only via the outbox: no mail client outside infra/mail; no SDK dependency" '! grep -rniE "nodemailer|from .resend.|from .mailtrap.|sendMail" $API/src --include=*.ts && ! grep -qE "\"(mailtrap|resend|nodemailer)\"" apps/api/package.json packages/email/package.json && [ "$(grep -rl --exclude="*.spec.ts" "api.mailtrap.io" $API/src | tr "\n" " ")" = "$API/src/infra/mail/mailtrap-provider.ts " ]'
pass_if "outbox rows only for enabled templates (isEnabled in every producer)" 'grep -q "gate.isEnabled(.ATTENDANCE_CONFIRMATION.)" $API/src/modules/attendance/attendance-notices.ts && grep -q "gate.isEnabled(n.template)" $API/src/modules/billing/family-notices.ts && grep -q "isEnabled(.PASSWORD_RESET.)" $API/src/modules/auth/password.service.ts'
pass_if "kick() after the commit in every producer" 'grep -q "this.mail.kick()" $API/src/modules/attendance/scan.service.ts && grep -q "this.mail.kick()" $API/src/modules/attendance/manual-attendance.service.ts && grep -q "this.mail.kick()" $API/src/modules/billing/payments.service.ts && grep -q "this.mail.kick()" $API/src/modules/class-cancellations/class-cancellations.service.ts && grep -q "this.mail.kick()" $API/src/modules/auth/password.service.ts'
pass_if "attendance email key = one per student and day" 'grep -q "attendance-day:\${studentId}:\${sessionDate}" $API/src/modules/attendance/attendance-notices.ts'
pass_if "templates: React escaping only (no dangerouslySetInnerHTML), reset link pinned to APP_URL" '! grep -rn "dangerouslySetInnerHTML" packages/email/src && grep -q "sameOrigin(p.resetUrl, opts.appUrl)" packages/email/src/render.tsx'
pass_if "production requires Mailtrap (env schema)" 'grep -q "must be mailtrap in production" $API/src/infra/config/env.schema.ts'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public only on auth, health, local storage and the cron controllers" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts " ]' "$pub"
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in the API" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
MIG=$DBP/prisma/migrations/20261113000000_b11_notifications/migration.sql
pass_if "migration: dedupe_key unique + outbox CHECKs; no new tables (RLS unchanged)" 'grep -q "notifications_dedupe_key_key" $MIG && grep -q "email_outbox_processing_attempt_chk" $MIG && ! grep -q "CREATE TABLE" $MIG'
newmig="$(git ls-files -o --exclude-standard $DBP/prisma/migrations | tr '\n' ' ')"
pass_if "only the B11 migration is new; applied migrations untouched" '[ "$newmig" = "$MIG " ] && git diff --quiet HEAD -- $DBP/prisma/migrations' "$newmig"
dep="$(git diff HEAD -- apps/api/package.json | grep -E '^[+-] ' | tr -s ' ' | tr '\n' ' ')"
pass_if "dependencies: api only adds @alq/email; web/shared/database package.json untouched" '[ "$dep" = "+ \"@alq/email\": \"workspace:*\", " ] && git diff --quiet HEAD -- package.json apps/web/package.json packages/shared/package.json packages/database/package.json' "$dep"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "web typecheck (shared changes)" pnpm --filter web typecheck
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
