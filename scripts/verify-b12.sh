#!/usr/bin/env bash
# =============================================================================
# B12 verification (smart search GET /search, dashboard GET /dashboard, reports and exports
# GET /reports/* in CSV/XLSX with EXPORT audit, web wired to the API and lib/mocks deleted),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b12.sh 2>&1 | tee verify-b12.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database (B12 adds none), RESETS the TEST database (via test:int), runs
# the e2e suite on the TEST database and starts the built API on :4096 against the TEST database
# with the `local` storage driver and the `log` mail provider (smoke data gets unique names,
# never the dev DB). Exported files are written to a temp dir and deleted at the end.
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
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b12.sh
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
section "2. B12 FILES"
SE=$API/src/modules/search; DA=$API/src/modules/dashboard; RE=$API/src/modules/reports; EX=$API/src/infra/export
for f in packages/shared/src/search.ts packages/shared/src/dashboard.ts packages/shared/src/reports.ts packages/shared/src/search.spec.ts \
         $API/src/common/auth/scope-sql.ts $API/src/common/sql/class-days.ts \
         $SE/search.module.ts $SE/search.controller.ts $SE/search.service.ts $SE/search-sql.ts $SE/search.spec.ts \
         $DA/dashboard.module.ts $DA/dashboard.controller.ts $DA/dashboard.service.ts \
         $RE/reports.module.ts $RE/reports.controller.ts $RE/reports.service.ts $RE/report-context.ts $RE/report-labels.ts \
         $RE/students-report.ts $RE/attendance-report.ts $RE/payments-report.ts $RE/overdue-report.ts \
         $EX/table.ts $EX/csv.ts $EX/xlsx.ts $EX/export.spec.ts \
         $API/test/search.e2e-spec.ts $API/test/dashboard.e2e-spec.ts $API/test/reports.e2e-spec.ts \
         $API/test/reports-access.e2e-spec.ts $API/test/support/insights.ts docs/modules/b12-search-reports.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
gone="$(ls -d apps/web/src/lib/mocks apps/web/src/components/demo-data-notice.tsx apps/web/src/lib/data-source.ts apps/web/src/lib/search/types.ts apps/web/src/lib/dashboard/types.ts 2>/dev/null | tr '\n' ' ')"
pass_if "web: lib/mocks, demo notice, data-source and local search/dashboard types deleted" '[ -z "$gone" ]' "$gone"
pass_if "web: no import of mocks or demo data left" '! grep -rnE "lib/mocks|demo-data-notice|data-source|DemoDataNotice|source: .demo." apps/web/src'
pass_if "web hooks call the API (apiFetch /search and /dashboard)" 'grep -q "apiFetch<SearchResponse>" apps/web/src/lib/search/search-api.ts && grep -q "apiFetch<DashboardSummary>(\`/dashboard?date=" apps/web/src/lib/dashboard/dashboard-api.ts'
pass_if "ARQUITECTURA bumped to v2.14 (B12, decision 19; older notes kept)" 'grep -q "Versión 2.14" docs/ARQUITECTURA.md && grep -q "Cambios v2.14 (B12)" docs/ARQUITECTURA.md && grep -q "Cambios v2.13 (F10)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "^19\. \*\*Reportes\*\*" docs/ARQUITECTURA.md && grep -q "Implementado en B12" docs/ARQUITECTURA.md && grep -q "rl:report-export" docs/ARQUITECTURA.md'
big="$(find $API/src $API/test packages/shared/src apps/web/src \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/search.e2e-spec.ts $API/test/dashboard.e2e-spec.ts $API/test/reports*.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B12 e2e specs have >= 26 tests (B12.1 adds the two-site guardian)" '[ "${n_it:-0}" -ge 26 ]' "found ${n_it:-0}"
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
for pair in "@alq/api:145" "@alq/shared:147" "@alq/web:407"; do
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
section "5. MIGRATIONS (dev DB): deploy + drift (B12 adds none)"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or up to date" 'grep -qE "successfully applied|No pending migrations" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 6; then
section "6. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 46; then SUMMARY+=("PASS  test:int all passed, >= 46 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 46, all passed)"); fi
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 255; then SUMMARY+=("PASS  e2e all passed, >= 255 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 255, all passed)"); fi
for f in search.e2e-spec.ts dashboard.e2e-spec.ts reports.e2e-spec.ts reports-access.e2e-spec.ts \
         billing.e2e-spec.ts attendance-scan.e2e-spec.ts notifications.e2e-spec.ts rbac.e2e-spec.ts; do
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

  SITE_A="$(mksite "ZD-$((RANDOM % 900 + 100))" "Smoke Doce A")"; SITE_B="$(mksite "ZE-$((RANDOM % 900 + 100))" "Smoke Doce B")"
  SYS_U="smoke12.sys.$TS@example.com"; GEN_U="smoke12.gen.$TS@example.com"; SA_U="smoke12.sa.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"; SA_ID="$(mkuser "$SA_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  pass_if "smoke: fixture sites/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SITE_B" ] && [ -n "$SYS_ID" ] && [ -n "$GEN_ID" ] && [ -n "$SA_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in SYS GEN SA; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  TODAY="$(TZ=America/Lima date +%F)"
  ST_DNI="$(dni)"; G_MAIL="smoke12.rosa.$RANDOM.$TS@example.com"; G_PHONE="9$(printf '%08d' $((RANDOM * 3 + TS % 10000)))"
  c1="$(req "$TMP/SA" POST /groups "{\"name\":\"Smoke B12 $TS\",\"schedules\":[{\"weekday\":\"MONDAY\",\"startTime\":\"16:00\",\"endTime\":\"17:00\"}]}")"; G1="$(jget id)"
  c2="$(req "$TMP/SA" POST /students "{\"firstName\":\"José\",\"lastName\":\"Cárdenas Bdoce\",\"documentNumber\":\"$ST_DNI\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"isPrimary\":true,\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Bdoce\",\"documentNumber\":\"$(dni)\",\"phone\":\"$G_PHONE\",\"email\":\"$G_MAIL\",\"dataConsent\":true}}]}")"
  ST="$(jget id)"
  c3="$(req "$TMP/SA" POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$G1\",\"startDate\":\"$TODAY\"}")"
  c4="$(req "$TMP/SA" POST /payments "{\"studentId\":\"$ST\",\"amount\":\"35.00\",\"method\":\"YAPE\",\"operationNumber\":\"=1+2\",\"clientRef\":\"$(v7)\"}")"
  sql "INSERT INTO charges (id, student_id, site_id, description, amount, due_date, concept, updated_at) VALUES (gen_random_uuid(), :'s', :'t', 'Cargo smoke b12', 90, (now() AT TIME ZONE 'America/Lima')::date - 5, 'OTHER', now());" -v s="$ST" -v t="$SITE_A"
  pass_if "setup: group, student with primary guardian, enrollment, payment with '=1+2', overdue charge" '[ "$c1$c2$c3$c4" = "201201201201" ]' "got $c1 $c2 $c3 $c4"

  # ---- Search
  c1="$(req "$TMP/SA" GET "/search?q=$ST_DNI")"; first="$(jget items.0.id)"; ov="$(jget items.0.overdue)"
  c2="$(req "$TMP/SA" GET "/search?q=jose%20cardenas%20bdoce&kind=students")"; f2="$(jget items.0.id)"; src="$(jget source)"
  c3="$(req "$TMP/SA" GET "/search?q=${G_PHONE: -6}&kind=guardians")"; gd="$(jget items.0.detail)"
  pass_if "search: exact DNI first (overdue flag), no accents, guardian by phone with children" '[ "$c1$c2$c3" = "200200200" ] && [ "$first" = "$ST" ] && [ "$ov" = "true" ] && [ "$f2" = "$ST" ] && [ -z "$src" ] && [ "$gd" = "Apoderado de José" ]' "got $c1 $c2 $c3 first=$first overdue=$ov f2=$f2 detail=$gd"
  c1="$(req "$TMP/SA" GET "/search?q=a")"; c2="$(req "$TMP/SA" GET "/search?q=jose" "" "$SITE_B")"; c3="$(req "$TMP/GEN" GET "/search?q=$ST_DNI" "" "$SITE_B")"; nb="$(jget total)"
  pass_if "search: q too short 400; other site 403; GENERAL_ADMIN narrowed to site B finds nothing" '[ "$c1$c2$c3" = "400403200" ] && [ "$nb" = "0" ]' "got $c1 $c2 $c3 total=$nb"

  # ---- Dashboard
  c1="$(req "$TMP/SA" GET /dashboard)"; dd="$(jget date)"; act="$(jget activeStudents)"; ods="$(jget overdue.students)"; inc="$(jget monthIncome.amount)"; wk="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1])).week.length))' "$TMP/res.json")"
  c2="$(req "$TMP/SA" GET "/dashboard?date=2099-01-01")"
  pass_if "dashboard: today (Lima), 1 active, 1 overdue, income 35.00, 7 days; future date 400" '[ "$c1$c2" = "200400" ] && [ "$dd" = "$TODAY" ] && [ "$act" = "1" ] && [ "$ods" = "1" ] && [ "$inc" = "35.00" ] && [ "$wk" = "7" ]' "got $c1 $c2 date=$dd active=$act overdue=$ods income=$inc week=$wk"

  # ---- Reports
  c1="$(curl -s -D "$TMP/res.h" -o "$TMP/students.csv" -w '%{http_code}' -b "$TMP/SA" -H "Origin: $ORIGIN_OK" "$BASE/reports/students?format=csv")"
  ct="$(hdr content-type)"; cd="$(hdr content-disposition)"; cc="$(hdr cache-control)"; bom="$(head -c3 "$TMP/students.csv" | od -An -tx1 | tr -d ' \n')"
  pass_if "report students CSV: 200 text/csv, attachment padron-alumnos-<today>.csv, no-store, BOM" '[ "$c1" = "200" ] && [ "$ct" = "text/csv; charset=utf-8" ] && [ "$cd" = "attachment; filename=\"padron-alumnos-$TODAY.csv\"" ] && [ "$cc" = "no-store" ] && [ "$bom" = "efbbbf" ]' "got $c1 '$ct' '$cd' '$cc' bom=$bom"
  pass_if "report students CSV: DNI, primary guardian and phone; never the guardian email" 'grep -qF "$ST_DNI" "$TMP/students.csv" && grep -qF "Bdoce, Rosa;$G_PHONE" "$TMP/students.csv" && ! grep -qF "$G_MAIL" "$TMP/students.csv" && grep -q $'"'"'\r$'"'"' "$TMP/students.csv"'
  c2="$(curl -s -o "$TMP/pagos.csv" -w '%{http_code}' -b "$TMP/SA" -H "Origin: $ORIGIN_OK" "$BASE/reports/payments?format=csv&from=$TODAY&to=$TODAY")"
  pass_if "report payments CSV: formula in the operation number neutralized ('=1+2)" '[ "$c2" = "200" ] && grep -qF ";Yape;'"'"'=1+2;35.00;" "$TMP/pagos.csv"' "got $c2"
  c3="$(curl -s -o "$TMP/morosidad.xlsx" -w '%{http_code}' -b "$TMP/SA" -H "Origin: $ORIGIN_OK" "$BASE/reports/overdue?format=xlsx")"
  pass_if "report overdue XLSX: valid workbook with the debtor, no formulas" '[ "$c3" = "200" ] && xlsx_has "$TMP/morosidad.xlsx" xl/worksheets/sheet1.xml "$ST_DNI" && xlsx_has "$TMP/morosidad.xlsx" xl/workbook.xml "Morosidad"' "got $c3"
  c4="$(curl -s -o "$TMP/asis.xlsx" -w '%{http_code}' -b "$TMP/SA" -H "Origin: $ORIGIN_OK" "$BASE/reports/attendance?format=xlsx&view=summary&from=$TODAY&to=$TODAY")"
  c5="$(req "$TMP/GEN" GET "/reports/students?format=csv&status=all" "" "$SITE_A")"
  c6="$(req "$TMP/SA" GET "/reports/students?groupId=$(v7)")"; e6="$(jget code)"
  c7="$(req "$TMP/SA" GET "/reports/attendance?from=2026-01-01&to=2026-06-01")"
  c8="$(req "$TMP/SA" GET "/reports/overdue" "" "$SITE_B")"
  pass_if "reports: attendance summary 200; GENERAL_ADMIN exports 200; unknown group 404; > 92 days 400; other site 403" '[ "$c4$c5$c6$e6$c7$c8" = "200200404NOT_FOUND400403" ]' "got $c4 $c5 $c6 $e6 $c7 $c8"
  n="$(sql "SELECT count(*) FROM audit_logs WHERE actor_id = :'u' AND action = 'EXPORT' AND entity = 'report';" -v u="$SA_ID")"
  leakaudit="$(sql "SELECT count(*) FROM audit_logs WHERE actor_id IN (:'u', :'g') AND action = 'EXPORT' AND (after::text LIKE '%' || :'d' || '%' OR after::text ILIKE '%bdoce%' OR after::text LIKE '%@%');" -v u="$SA_ID" -v g="$GEN_ID" -v d="$ST_DNI")"
  ga="$(sql "SELECT count(*) FROM audit_logs WHERE actor_id = :'g' AND action = 'EXPORT';" -v g="$GEN_ID")"
  pass_if "audit: 4 EXPORT rows of the site admin (failed exports not audited), 1 of GENERAL_ADMIN, no personal data" '[ "$n" = "4" ] && [ "$ga" = "1" ] && [ "$leakaudit" = "0" ]' "got sa=$n gen=$ga leak=$leakaudit"
  pass_if "families never reach these routes (permission matrix: search/reports = staff only)" 'grep -q "search: { read: STAFF_ROLES }" packages/shared/src/permissions.ts && grep -q "reports: { read: STAFF_ROLES }" packages/shared/src/permissions.ts'

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$SA_U" "$GEN_U" "$G_MAIL" "$ST_DNI" "$G_PHONE" "Cárdenas" "Bdoce" "$SMOKE_QR_KEY" "alq_at=" "alq_rt=" "q=jose"; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, emails, DNI, phones, names, search queries or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
SE=$API/src/modules/search; DA=$API/src/modules/dashboard; RE=$API/src/modules/reports
pass_if "search route: search.read + rl:search 300" 'grep -q "@Permission(.search., .read.)" $SE/search.controller.ts && grep -q "name: .search., limit: 300" $SE/search.controller.ts'
pass_if "dashboard route: reports.read + rl:dashboard" 'grep -q "@Permission(.reports., .read.)" $DA/dashboard.controller.ts && grep -q "name: .dashboard." $DA/dashboard.controller.ts'
routes="$(grep -cE '@Get\(' $RE/reports.controller.ts)"; perms="$(grep -c "@Permission('reports', 'read')" $RE/reports.controller.ts)"; rls="$(grep -c "@RateLimit(EXPORT_LIMIT)" $RE/reports.controller.ts)"
pass_if "reports: 4 GET routes, each reports.read + rl:report-export (30/15 min)" '[ "$routes$perms$rls" = "444" ] && grep -q "name: .report-export., limit: 30, windowSeconds: 900" $RE/reports.controller.ts' "routes=$routes perms=$perms rl=$rls"
pass_if "every B12 raw query is scoped (scopeSql) and parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src && [ "$(grep -c "scopeSql(" $SE/search.service.ts)" -ge 3 ] && grep -q "scopeSql" $DA/dashboard.service.ts && for f in students overdue payments attendance; do grep -q "scopeSql" $RE/$f-report.ts || exit 1; done'
pass_if "Prisma.raw only with code-written identifiers (no request values)" '! grep -rnE "Prisma\.raw\((q|query|params|body|req)" $API/src'
pass_if "reports never select guardian email or address" '! grep -rnE "gg\.email|g\.email|\.address" $RE/*.ts'
CSV_RX='[\s\u3000]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]'
pass_if "CSV neutralizes formulas (also after spaces and full-width, B12.1); XLSX writes no formulas" 'grep -qF "$CSV_RX" $API/src/infra/export/csv.ts && ! grep -vE "^\s*(\*|//)" $API/src/infra/export/xlsx.ts | grep -q "<f>"'
pass_if "export audited as EXPORT/report before the file is returned; 422 REPORT_TOO_LARGE cap" 'grep -q "action: .EXPORT." $RE/reports.service.ts && grep -q "entity: .report." $RE/reports.service.ts && grep -q "REPORT_TOO_LARGE" $RE/reports.service.ts && grep -q "REPORT_TOO_LARGE" packages/shared/src/errors.ts'
pass_if "downloads: attachment + Cache-Control no-store" 'grep -q "attachment; filename=" $RE/reports.controller.ts && grep -q "no-store" $RE/reports.controller.ts'
pass_if "search has no Redis cache; dashboard caches dash:{scope}:{date} 120 s with fallback" '! grep -q "redis" $SE/search.service.ts && grep -q "dash:\${scopeKey(ctx)}:\${date}" $DA/dashboard.service.ts && grep -q "TTL_SECONDS = 120" $DA/dashboard.service.ts'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public unchanged (auth, health, local storage, cron controllers)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts " ]' "$pub"
pass_if "permission matrix unchanged (search/reports = staff)" 'git diff --quiet HEAD -- packages/shared/src/permissions.ts'
newmig="$(git ls-files -o --exclude-standard $DBP/prisma/migrations | tr '\n' ' ')"
pass_if "no migration added; schema and applied migrations untouched" '[ -z "$newmig" ] && git diff --quiet HEAD -- $DBP/prisma' "$newmig"
dep="$(git diff HEAD -- apps/api/package.json | grep -E '^[+-] ' | tr -s ' ' | tr '\n' ' ')"
pass_if "dependencies: api only adds fflate 0.8.3; other package.json untouched" '[ "$dep" = "+ \"fflate\": \"0.8.3\", " ] && git diff --quiet HEAD -- package.json apps/web/package.json packages/shared/package.json packages/database/package.json packages/email/package.json pnpm-workspace.yaml' "$dep"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "web build (no demo data)" pnpm --filter web build
rm -rf apps/web/.next
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
