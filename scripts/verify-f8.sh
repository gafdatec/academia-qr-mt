#!/usr/bin/env bash
# =============================================================================
# F8 verification (fees and payments on the B10 API: /admin/pagos, printable receipt
# /admin/pagos/recibo, student account + makeup classes in the student record, manual charges,
# waive/void with reason, pago adelantado, class cancellations /admin/clases-canceladas + group
# record, offline payments from the scanner with a provisional receipt), run by the HUMAN from
# the repo root:
#   bash scripts/verify-f8.sh 2>&1 | tee verify-f8.log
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

LB=$S/lib/billing
CB=$S/components/billing

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short
pass_if "base is F7 (306c8f8)" 'git merge-base --is-ancestor 306c8f8 HEAD'
fi

if want 2; then
section "2. F8 FILES"
for f in $LB/labels.ts $LB/billing-api.ts $LB/cancellations-api.ts $LB/payment-form.ts $LB/billing-forms.ts $LB/billing.spec.ts \
         $CB/student-picker.tsx $CB/payment-dialog.tsx $CB/payment-allocation.tsx $CB/charge-dialog.tsx $CB/reason-dialog.tsx \
         $CB/receipt.tsx $CB/billing-rows.tsx $CB/billing-actions.tsx $S/components/catalog/cancel-class-dialog.tsx \
         $S/components/offline/offline-payment-dialog.tsx $S/components/offline/roster-student-search.tsx \
         $LO/capture-payment.ts $LO/payment-offline.spec.ts $S/test/billing-fixtures.ts \
         "$A/pagos/page.tsx" "$A/pagos/billing-screen.tsx" "$A/pagos/charges-panel.tsx" "$A/pagos/payments-panel.tsx" \
         "$A/pagos/billing-screen.spec.tsx" "$A/pagos/recibo/page.tsx" "$A/pagos/recibo/receipt-screen.tsx" \
         "$A/pagos/recibo/receipt-screen.spec.tsx" "$A/alumnos/ficha/student-billing.tsx" "$A/alumnos/ficha/student-credits.tsx" \
         "$A/alumnos/ficha/student-billing.spec.tsx" "$A/clases-canceladas/page.tsx" "$A/clases-canceladas/cancellations-screen.tsx" \
         "$A/clases-canceladas/cancellations.spec.tsx" "$A/escaner/scanner-header.tsx" "$A/escaner/scanner-payment.spec.tsx" \
         docs/modules/f8-billing.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.10 (F8 changes, older notes kept, decisions 14-15)" 'grep -q "Versión 2.10" docs/ARQUITECTURA.md && grep -q "Cambios v2.10 (F8)" docs/ARQUITECTURA.md && grep -q "Cambios v2.9 (F7)" docs/ARQUITECTURA.md && grep -q "Implementado en F8" docs/ARQUITECTURA.md && grep -q "14. \*\*Pagos en la web\*\*" docs/ARQUITECTURA.md && grep -q "15. \*\*Cancelación de clases\*\*" docs/ARQUITECTURA.md'
pass_if "F7 module doc closed (commit 306c8f8, CI run)" 'grep -q "Status: CLOSED" docs/modules/f7-offline.md && grep -q "306c8f8" docs/modules/f7-offline.md && grep -q "42754123087" docs/modules/f7-offline.md'
pass_if "F8 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f8-billing.md'
pass_if "sidebar: Cuotas y pagos no longer Pronto, Clases canceladas added (only F10 pending)" '! grep -q "pendingTask: '"'"'F8'"'"'" $S/lib/navigation/admin-nav.ts && grep -q "/admin/clases-canceladas" $S/lib/navigation/admin-nav.ts && [ "$(grep -c "pendingTask: '"'"'F10'"'"'" $S/lib/navigation/admin-nav.ts)" = "2" ]'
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
if vitest_ok "$TMP/out" 365; then SUMMARY+=("PASS  web tests all passed, >= 365 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 365, all passed)"); fi
for f in billing.spec.ts payment-offline.spec.ts billing-screen.spec.tsx receipt-screen.spec.tsx student-billing.spec.tsx \
         cancellations.spec.tsx scanner-payment.spec.tsx scanner-offline.spec.tsx offline-screens.spec.tsx admin-nav.spec.ts; do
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
U_SYS="smokef8.sys.$TS@example.com"; U_SITE="smokef8.site.$TS@example.com"; U_GEN="smokef8.gen.$TS@example.com"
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
  req POST /students "{\"siteId\":\"$1\",\"firstName\":\"$2\",\"lastName\":\"Smokef8 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"$3\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$PAST\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef8\",\"documentType\":\"DNI\",\"documentNumber\":\"$4\",\"phone\":\"964123456\",\"email\":\"rosa8.$3@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}" >/dev/null
  jget id
}

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F8 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="R${L}-01")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Ocho', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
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
  pass_if "build: pagos, pagos/recibo and clases-canceladas static; F7 shells and /serwist/sw.js still there" 'for r in /admin/pagos /admin/pagos/recibo /admin/clases-canceladas /admin/escaner /admin/sincronizacion /~offline; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F8 screens (Spanish)" 'grep -rlq "Registrar pago" $chunks && grep -rlq "Recibo provisional" $chunks && grep -rlq "Cobro sin conexión" $chunks && grep -rlq "Exonerar cuota" $chunks && grep -rlq "Cancelar la clase" $chunks && grep -rlq "No es un comprobante electrónico SUNAT" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- static shells of the F8 screens
  ok=1; for p in /admin/pagos /admin/pagos/recibo /admin/clases-canceladas; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html"; } || ok=0; done
  pass_if "pages pagos, pagos/recibo and clases-canceladas: 200 static shells" '[ "$ok" = "1" ]'
  c="$(curl -s -o "$TMP/sw.js" -w '%{http_code}' "$ORIGIN/serwist/sw.js")"
  pass_if "SW still precaches the scanner and the tray, never /api (offline payments live there)" '[ "$c" = "200" ] && grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && grep -q "url:\"/admin/sincronizacion\"" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js"' "got $c"

  # ---- SITE_ADMIN: plan, groups, students enrolled 30 days ago (two monthly fees issued)
  c="$(login "$U_SITE")"; pass_if "login SITE_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef8 Mensualidad $TS\",\"amount\":\"170\",\"billingMode\":\"ENROLLMENT_CYCLE\",\"dueDay\":null,\"sessionsPerCycle\":null}")"; PLAN="$(jget id)"
  pass_if "fee plan (F5 web payload) -> 201" '[ "$c" = "201" ] && [ -n "$PLAN" ]' "got $c $(jget code)"
  req POST /groups "$(group_body "$S1" "Smokef8 Ahora $TS" "$(slot "$WD" "$SLOT_START" "$SLOT_END")")" >/dev/null; GR="$(jget id)"
  req POST /groups "$(group_body "$S1" "Smokef8 Otro dia $TS" "$(slot "$OTHER_WD" 08:00 09:00)")" >/dev/null; GRX="$(jget id)"
  ST="$(new_student "$S1" Mateo "1$D" "4$D")"; ST2="$(new_student "$S1" Lucia "2$D" "5$D")"
  c1="$(req POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"discountAmount\":\"20.00\",\"discountPercent\":0,\"discountReason\":\"Hermanos\",\"startDate\":\"$PAST\"}")"; EN="$(jget id)"
  c2="$(req POST /enrollments "{\"studentId\":\"$ST2\",\"groupId\":\"$GR\",\"startDate\":\"$PAST\"}")"
  pass_if "setup: plan S/ 170, groups, Mateo enrolled with plan and S/ 20 discount, Lucía without plan" '[ -n "$GR" ] && [ -n "$GRX" ] && [ -n "$ST" ] && [ -n "$ST2" ] && [ "$c1$c2" = "201201" ] && [ -n "$EN" ]' "gr=$GR grx=$GRX enroll=$c1/$c2 $(jget code)"

  # ---- student account + lists exactly like lib/billing/billing-api.ts
  c="$(req GET "/students/$ST/billing")"
  pass_if "GET /students/:id/billing (no x-site-id) -> overdue first fee, net S/ 150.00, ACTIVE enrollment advanceable" '[ "$c" = "200" ] && [ "$(jget status)" = "OVERDUE" ] && [ "$(jget enrollments.0.netMonthlyFee)" = "150.00" ] && [ -n "$(jget enrollments.0.nextPeriodStart)" ] && [ "$(jget charges.0.netAmount)" = "150.00" ]' "got $c $(head -c 300 "$TMP/res.json")"
  OLD="$(node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1]));const o=a.charges.filter(c=>c.status==="PENDING").sort((x,y)=>x.dueDate.localeCompare(y.dueDate));process.stdout.write((o[0]||{}).id||"")' "$TMP/res.json")"
  NEXTC="$(node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1]));const o=a.charges.filter(c=>c.status==="PENDING").sort((x,y)=>x.dueDate.localeCompare(y.dueDate));process.stdout.write((o[1]||{}).id||"")' "$TMP/res.json")"
  c="$(req GET "/charges?page=1&pageSize=25&status=OVERDUE" "" "$S1")"
  pass_if "GET /charges?status=OVERDUE (x-site-id, default view of /admin/pagos) -> Mateo's fee" '[ "$c" = "200" ] && grep -q "$OLD" "$TMP/res.json"' "got $c $(jget total)"
  c="$(req GET "/charges?page=1&pageSize=25&status=OPEN&concept=MONTHLY_FEE" "" "$S1")"
  pass_if "GET /charges?status=OPEN&concept=MONTHLY_FEE -> 200" '[ "$c" = "200" ] && [ "$(jget total)" -ge 1 ]' "got $c"

  # ---- payments (web bodies: AUTO, replay, CHARGES, ADVANCE)
  REF="$(uuid7)"
  PAY_AUTO="{\"studentId\":\"$ST\",\"amount\":\"150.00\",\"method\":\"YAPE\",\"operationNumber\":\"0098\",\"clientRef\":\"$REF\"}"
  c="$(req POST /payments "$PAY_AUTO")"; P1="$(jget payment.id)"; R1="$(jget payment.receiptNumber)"
  pass_if "POST /payments AUTO (no x-site-id) -> 201, receipt <SITE>-NNNNNN, paid the OLDEST fee" '[ "$c" = "201" ] && [[ "$R1" =~ ^R${L}-01-[0-9]{6}$ ]] && [ "$(jget payment.allocations.0.chargeId)" = "$OLD" ] && [ "$(jget replayed)" = "false" ]' "got $c $R1 $(jget code)"
  c="$(req POST /payments "$PAY_AUTO")"
  pass_if "same clientRef again (retry after a network error) -> 200 replayed, same receipt" '[ "$c" = "200" ] && [ "$(jget replayed)" = "true" ] && [ "$(jget payment.id)" = "$P1" ]' "got $c $(jget replayed)"
  c="$(req POST /payments "{\"studentId\":\"$ST\",\"amount\":\"150.00\",\"method\":\"CASH\",\"chargeIds\":[\"$NEXTC\"],\"paidAt\":\"$(TZ=America/Lima date -d "$TODAY -2 days" +%F)T17:00:00.000Z\",\"clientRef\":\"$(uuid7)\"}")"; P2="$(jget payment.id)"
  pass_if "POST /payments CHARGES + a past paidAt (noon Lima) -> 201 paying the chosen fee" '[ "$c" = "201" ] && [ "$(jget payment.allocations.0.chargeId)" = "$NEXTC" ]' "got $c $(jget code) $(jget detail)"
  c="$(req POST /payments "{\"studentId\":\"$ST\",\"amount\":\"300.00\",\"method\":\"BANK_TRANSFER\",\"operationNumber\":\"OP-77\",\"enrollmentId\":\"$EN\",\"advancePeriods\":2,\"clientRef\":\"$(uuid7)\"}")"
  pass_if "POST /payments ADVANCE (pago adelantado, 2 months) -> 201, 2 fees issued and paid" '[ "$c" = "201" ] && [ "$(jget issuedChargeIds.length)" = "2" ] && [ "$(jget payment.allocations.length)" = "2" ] && [ "$(jget payment.unallocated)" = "0.00" ]' "got $c $(jget code) $(jget detail)"
  c="$(req POST /payments "{\"studentId\":\"$ST\",\"amount\":\"10\",\"method\":\"CASH\",\"chargeIds\":[\"$OLD\"],\"clientRef\":\"$(uuid7)\"}")"
  pass_if "paying a charge that is no longer open -> 409 CHARGE_NOT_OPEN (the dialog marks the charges)" '[ "$c" = "409" ] && [ "$(jget code)" = "CHARGE_NOT_OPEN" ]' "got $c $(jget code)"
  c="$(req GET "/payments/$P1")"
  pass_if "GET /payments/:id (receipt page, no header) -> 200 with allocations and registeredBy" '[ "$c" = "200" ] && [ "$(jget receiptNumber)" = "$R1" ] && [ -n "$(jget registeredBy.id)" ] && [ "$(jget allocations.length)" = "1" ]' "got $c"
  c="$(req GET "/payments?page=1&pageSize=25&status=VALID&method=YAPE" "" "$S1")"
  pass_if "GET /payments?status=VALID&method=YAPE (x-site-id) -> the Yape payment" '[ "$c" = "200" ] && grep -q "$P1" "$TMP/res.json"' "got $c"

  # ---- manual charge, waive, void
  c="$(req POST /charges "{\"studentId\":\"$ST2\",\"concept\":\"UNIFORM\",\"description\":\"Uniforme talla 10\",\"amount\":\"85\",\"dueDate\":\"$TODAY\"}")"; CH="$(jget id)"
  pass_if "POST /charges manual (uniforme, web payload) -> 201 PENDING S/ 85.00" '[ "$c" = "201" ] && [ "$(jget status)" = "PENDING" ] && [ "$(jget netAmount)" = "85.00" ]' "got $c $(jget code)"
  c="$(req POST "/charges/$CH/waive" '{"reason":"Donación del club"}')"
  pass_if "POST /charges/:id/waive {reason} -> 200 WAIVED" '[ "$c" = "200" ] && [ "$(jget status)" = "WAIVED" ] && [ "$(jget waivedReason)" = "Donación del club" ]' "got $c $(jget code)"
  c="$(req POST "/payments/$P2/void" '{"reason":"Error de digitación"}')"
  c2="$(req POST "/payments/$P2/void" '{"reason":"Error de digitación"}')"; e2="$(jget code)"
  pass_if "POST /payments/:id/void -> 200 VOIDED; again -> 409 PAYMENT_ALREADY_VOIDED" '[ "$c" = "200" ] && [ "$c2" = "409" ] && [ "$e2" = "PAYMENT_ALREADY_VOIDED" ]' "got $c $c2 $e2"

  # ---- offline payments exactly like lib/offline (capture-payment.ts + sync.ts toWire)
  DEV="$(uuid7)"
  c="$(req POST /devices "{\"id\":\"$DEV\",\"label\":\"Chrome · Android\",\"siteId\":\"$S1\"}")"
  pass_if "POST /devices (scanner phone) -> 200" '[ "$c" = "200" ]' "got $c $(jget code)"
  NOW="$(nowiso)"; OREF="$(uuid7)"; TAG="$(printf '%s' "$DEV" | tr -d '-' | tail -c 4 | tr '[:lower:]' '[:upper:]')"
  pay_cmd() {  # <clientRef> <amount> <provisional>
    printf '{"clientRef":"%s","type":"PAYMENT","capturedAt":"%s","payload":{"studentId":"%s","amount":"%s","method":"CASH","operationNumber":null,"notes":null,"provisionalNumber":"%s"}}' "$1" "$NOW" "$ST" "$2" "$3"
  }
  c="$(req POST /offline/sync "{\"deviceId\":\"$DEV\",\"deviceNow\":\"$(nowiso)\",\"commands\":[$(pay_cmd "$REF" 150.00 "P-$TAG-0001"),$(pay_cmd "$OREF" 40.00 "P-$TAG-0002")]}" "$S1")"
  pass_if "sync PAYMENT (web wire format): same clientRef as the online payment -> duplicate; new one -> applied" '[ "$c" = "200" ] && [ "$(jget results.0.outcome)" = "duplicate" ] && [ "$(jget results.0.payment.id)" = "$P1" ] && [ "$(jget results.1.outcome)" = "applied" ] && [ "$(jget results.1.payment.provisionalNumber)" = "P-$TAG-0002" ] && [ "$(jget results.1.payment.capturedOffline)" = "true" ]' "got $c $(head -c 400 "$TMP/res.json")"
  OR="$(jget results.1.payment.receiptNumber)"
  c="$(req POST /offline/sync "{\"deviceId\":\"$DEV\",\"deviceNow\":\"$(nowiso)\",\"commands\":[$(pay_cmd "$OREF" 40.00 "P-$TAG-0002")]}" "$S1")"
  pass_if "the same offline payment sent again -> duplicate with the same definitive receipt (never charged twice)" '[ "$c" = "200" ] && [ "$(jget results.0.outcome)" = "duplicate" ] && [ "$(jget results.0.payment.receiptNumber)" = "$OR" ] && [ -n "$OR" ]' "got $c $(jget results.0.outcome)"
  c="$(req GET "/students/$ST/billing")"
  op="$(node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1]));const p=a.payments.find(x=>x.receiptNumber===process.argv[2]);process.stdout.write(p&&p.capturedOffline&&p.provisionalNumber?"yes":"no")' "$TMP/res.json" "$OR" 2>/dev/null)"
  pass_if "student account lists the offline payment with its definitive receipt and provisional number" '[ "$c" = "200" ] && [ "$op" = "yes" ]' "got $c $op"

  # ---- class cancellations (group record + /admin/clases-canceladas)
  c="$(req POST /class-cancellations "{\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"groupScheduleId\":null,\"reason\":\"Lluvia intensa\"}")"; CAN="$(jget id)"
  pass_if "POST /class-cancellations whole day (web payload) -> 201, one makeup credit per ACTIVE enrollment" '[ "$c" = "201" ] && [ "$(jget creditsGranted)" = "2" ] && [ "$(jget slot)" = "" ]' "got $c $(jget code) granted=$(jget creditsGranted)"
  c="$(req POST /class-cancellations "{\"groupId\":\"$GRX\",\"sessionDate\":\"$TODAY\",\"groupScheduleId\":null,\"reason\":\"Lluvia intensa\"}")"; e="$(jget code)"
  pass_if "a group without class that day -> 409 NO_CLASS_ON_DATE (the dialog marks the date)" '[ "$c" = "409" ] && [ "$e" = "NO_CLASS_ON_DATE" ]' "got $c $e"
  c="$(req GET "/class-cancellations?page=1&pageSize=25" "" "$S1")"
  pass_if "GET /class-cancellations (x-site-id) -> the cancellation" '[ "$c" = "200" ] && grep -q "$CAN" "$TMP/res.json"' "got $c"
  c="$(req GET "/students/$ST/makeup-credits")"
  pass_if "GET /students/:id/makeup-credits -> AVAILABLE credit of that class" '[ "$c" = "200" ] && [ "$(jget 0.state)" = "AVAILABLE" ] && [ "$(jget 0.cancellation.id)" = "$CAN" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req POST "/class-cancellations/$CAN/revoke" '{"reason":"Al final sí hubo clase"}')"
  c2="$(req GET "/students/$ST/makeup-credits")"; st="$(jget 0.state)"
  pass_if "revoke {reason} -> 200; the unused credit becomes REVOKED" '[ "$c" = "200" ] && [ "$c2" = "200" ] && [ "$st" = "REVOKED" ]' "got $c $c2 $st"

  # ---- read-only role
  c="$(login "$U_GEN")"
  c1="$(req GET "/charges?page=1&pageSize=25&status=ALL" "" "$S1")"; c2="$(req GET "/students/$ST/billing")"
  c3="$(req POST /payments "{\"studentId\":\"$ST\",\"amount\":\"1\",\"method\":\"CASH\",\"clientRef\":\"$(uuid7)\"}")"
  c4="$(req POST /class-cancellations "{\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"groupScheduleId\":null,\"reason\":\"Prueba\"}")"
  c5="$(req POST "/charges/$OLD/waive" '{"reason":"Prueba"}')"
  pass_if "GENERAL_ADMIN reads charges and the account (200) but cannot pay, waive or cancel classes (403)" '[ "$c1$c2$c3$c4$c5" = "200200403403403" ]' "got $c1 $c2 $c3 $c4 $c5"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef8%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef8%';" >/dev/null
  sql "UPDATE fee_plans SET is_active = false WHERE name LIKE 'Smokef8%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef8%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id = :'a';" -v a="$S1" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch()" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function / innerHTML" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
idb="$(grep -rlE "indexedDB|from 'dexie'" $S | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "IndexedDB / Dexie only in lib/offline/db.ts" '[ "$idb" = "$LO/db.ts " ]' "$idb"
money="$(grep -rnE "parseFloat|toFixed\(|Number\((amount|data\.amount|.*\.balance|.*Amount)" $LB $CB "$A/pagos" "$A/alumnos/ficha/student-billing.tsx" $S/components/offline/offline-payment-dialog.tsx $LO/capture-payment.ts | grep -v '\.spec\.' || true)"
pass_if "money stays text / integer cents (no parseFloat, toFixed or Number(amount))" '[ -z "$money" ]' "$money"
pass_if "payments: one UUID v7 clientRef per dialog, reused on retry and by the offline fallback" '[ "$(grep -c "uuidv7()" $CB/payment-dialog.tsx)" = "2" ] && grep -q "toPaymentPayload(student.id, data, clientRef.current, today)" $CB/payment-dialog.tsx && grep -q "clientRef: clientRef.current," $CB/payment-dialog.tsx'
pass_if "offline fallback only on NETWORK_ERROR and only for roles with the offline queue" 'grep -q "create.error.code === '"'"'NETWORK_ERROR'"'"'" $CB/payment-dialog.tsx && grep -q "offline.enabled ?" $CB/payment-dialog.tsx'
pass_if "money writes never send x-site-id (the student/group site applies); lists do" '[ "$(grep -c "siteId: siteId ?? undefined" $LB/billing-api.ts)" = "2" ] && ! grep -nE "method: '"'"'POST'"'"'.*siteId" $LB/billing-api.ts $LB/cancellations-api.ts && [ "$(grep -c "siteId: siteId ?? undefined" $LB/cancellations-api.ts)" = "1" ]'
pass_if "write buttons gated: billing.write (pagos, ficha, scanner) and attendance.write (cancellations)" 'grep -q "can(me.role, '"'"'billing'"'"', '"'"'write'"'"')" "$A/pagos/billing-screen.tsx" && grep -q "can(me.role, '"'"'billing'"'"', '"'"'write'"'"')" "$A/alumnos/ficha/student-billing.tsx" && grep -q "can(me.role, '"'"'billing'"'"', '"'"'write'"'"')" "$A/escaner/scanner.tsx" && grep -q "can(me.role, '"'"'attendance'"'"', '"'"'write'"'"')" "$A/clases-canceladas/cancellations-screen.tsx" && grep -q "can(me.role, '"'"'attendance'"'"', '"'"'write'"'"')" "$A/grupos/ficha/group-record.tsx"'
pass_if "the receipt never prints the internal note; print CSS prints only .print-receipt" '! grep -qE "payment\.notes|data\.notes" $CB/receipt.tsx && grep -q "body:has(.print-receipt) \* {" $S/app/globals.css && grep -q "body:has(.print-receipt) .print-receipt," $S/app/globals.css'
pass_if "offline payment: provisional P-<device>-<n> from an atomic per-user counter; revoked devices refused" 'grep -q "db.transaction('"'"'rw'"'"', db.devices" $LO/capture-payment.ts && grep -q "if (device?.revokedAt) return { kind: '"'"'revoked'"'"' }" $LO/capture-payment.ts && grep -q "type: '"'"'PAYMENT'"'"'" $LO/capture-payment.ts'
pass_if "a queued payment never counts as an attendance capture (scanner \"ya se registró\")" 'grep -q "c.type !== '"'"'PAYMENT'"'"'" $LO/evaluate.ts'
pass_if "offline routes unchanged: only the scanner and the sync tray" 'grep -q "OFFLINE_ROUTES = \[.*/admin/escaner.*/admin/sincronizacion.*\]" $LO/session-cache.ts'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
ALLOWED='^(apps/web/|docs/|scripts/verify-f8\.sh$|verify-f8\.log$|apply-f8\.sh$)'
pass_if "changes only in apps/web, docs and scripts/verify-f8.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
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
