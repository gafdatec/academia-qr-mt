#!/usr/bin/env bash
# =============================================================================
# F11 verification (report and audit screens on the existing API: /admin/reportes with four
# cards and Excel/CSV downloads through apiDownload, /admin/auditoria with filters and
# "Ver cambios"; decision 20: accessibility, Playwright and PWA polish move to F12), run by the
# HUMAN from the repo root:
#   bash scripts/verify-f11.sh 2>&1 | tee verify-f11.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), starts the built API on :4099 against the TEST database (mail
# provider `log`: nothing leaves the machine) and a production build of the web on :3099 that
# proxies /api to it (smoke data gets unique names). At the end it deletes apps/web/.next.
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

TEST_DB_URL="${VERIFY_TEST_DB_URL:-$(env_value TEST_DATABASE_URL "$DBP/.env")}"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
S=$WEB/src
A="$S/app/(admin)/admin"
LR=$S/lib/reports
LA=$S/lib/audit
R="$A/reportes"
AU="$A/auditoria"

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the B12 close commit (HEAD = feat(b12))" 'git log -1 --format=%s | grep -q "^feat(b12)"' "$(git log -1 --format=%s | cut -c1-60)"
fi

if want 2; then
section "2. F11 FILES"
for f in $LR/reports-api.ts $LR/report-filters.ts $LR/reports.spec.ts \
         $LA/audit-api.ts $LA/labels.ts $LA/changes.ts $LA/audit.spec.ts \
         "$R/page.tsx" "$R/reports-screen.tsx" "$R/report-cards.tsx" "$R/report-card.tsx" "$R/report-fields.tsx" "$R/reports-screen.spec.tsx" \
         "$AU/page.tsx" "$AU/audit-screen.tsx" "$AU/audit-filters.tsx" "$AU/audit-row.tsx" "$AU/audit-detail.tsx" "$AU/audit-screen.spec.tsx" \
         docs/modules/f11-reports-audit.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.15 (F11 changes, older notes kept, decision 20, F11/F12 split in the roadmap)" 'grep -q "Versión 2.15" docs/ARQUITECTURA.md && grep -q "Cambios v2.15 (F11)" docs/ARQUITECTURA.md && grep -q "Cambios v2.14 (B12)" docs/ARQUITECTURA.md && grep -q "Cambios v2.13 (F10)" docs/ARQUITECTURA.md && grep -q "Implementado en F11" docs/ARQUITECTURA.md && grep -q "20. \*\*Pantallas de reportes y auditoría\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*F11\*\* | Pantallas de reportes" docs/ARQUITECTURA.md && grep -q "^| \*\*F12\*\* | Accesibilidad" docs/ARQUITECTURA.md'
pass_if "B12 and F10 module docs closed; F11 module doc IN REVIEW" 'grep -q "Status: CLOSED" docs/modules/b12-search-reports.md && grep -q "Status: CLOSED" docs/modules/f10-notifications.md && grep -q "Status: IN REVIEW" docs/modules/f11-reports-audit.md'
pass_if "sidebar: no entry is Pronto any more; Reportes = reports.read, Auditoría = audit.read" '! grep -q "pendingTask: '"'"'" $S/lib/navigation/admin-nav.ts && grep -q "href: '"'"'/admin/reportes'"'"'" $S/lib/navigation/admin-nav.ts && grep -q "href: '"'"'/admin/auditoria'"'"'" $S/lib/navigation/admin-nav.ts'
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
if vitest_ok "$TMP/out" 436; then SUMMARY+=("PASS  web tests all passed, >= 436 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 436, all passed)"); fi
for f in reports.spec.ts audit.spec.ts reports-screen.spec.tsx audit-screen.spec.tsx client.spec.ts admin-nav.spec.ts admin-shell.spec.tsx; do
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
U_SYS="smokef11.sys.$TS@example.com"; U_SITE="smokef11.site.$TS@example.com"; U_GEN="smokef11.gen.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"
D="${TS: -7}"
DNI="1$D"
TODAY="$(TZ=America/Lima date +%F)"
PAST="$(TZ=America/Lima date -d "$TODAY -30 days" +%F)"
MONTH1="${TODAY:0:8}01"
NEXT="$(date -d "$TODAY +1 day" +%F)"
WD="$(TZ=America/Lima LC_ALL=C date +%A | tr '[:lower:]' '[:upper:]')"
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
dl() {  # dl <path> [x-site-id] -> status; body $TMP/dl.bin, headers $TMP/dl.h (like apiDownload)
  local args=(-s -D "$TMP/dl.h" -o "$TMP/dl.bin" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -H "Origin: $ORIGIN" -H "accept: application/json")
  [ -n "${2:-}" ] && args+=(-H "x-site-id: $2")
  curl "${args[@]}" "$BASE$1"
}
hdr() { grep -i "^$1:" "$TMP/dl.h" | tail -1 | tr -d '\r'; }
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login_as() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$2\"}"; }
uuid7() { node -e 'const t=Date.now();const b=require("crypto").randomBytes(16);b.writeUIntBE(t,0,6);b[6]=0x70|(b[6]&15);b[8]=0x80|(b[8]&63);const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
# Same query string as lib/audit/audit-api.ts auditLogsPath (Lima midnights, "Hasta" inclusive)
enc() { node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$1"; }
AFROM="$(enc "${TODAY}T00:00:00-05:00")"; ATO="$(enc "${NEXT}T00:00:00-05:00")"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  ins_site() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', :'n', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="$1" -v n="$2"; }
  S1="$(ins_site "R${L}-01" "Smoke F11 Uno")"; S2="$(ins_site "R${L}-02" "Smoke F11 Dos")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Once', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
  ID_SYS="$(ins_user "$U_SYS" SYSTEM_ADMIN)"; ID_SITE="$(ins_user "$U_SITE" SITE_ADMIN)"; ID_GEN="$(ins_user "$U_GEN" GENERAL_ADMIN)"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: 2 temp sites, SYSTEM/GENERAL/SITE admins inserted (test db)" '[ -n "$S1" ] && [ -n "$S2" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ] && [ -n "$ID_GEN" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" MAIL_PROVIDER=log MAILTRAP_API_TOKEN= \
     EMAIL_ENABLED_TEMPLATES=ATTENDANCE_CONFIRMATION,PASSWORD_RESET MAIL_AUTO_DISPATCH=true \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 40 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: /admin/reportes and /admin/auditoria static; F9/F10 pages and /serwist/sw.js still there" 'for r in /admin/reportes /admin/auditoria /admin/correos /admin/notificaciones /portal /portal/qr /admin/escaner /admin/sincronizacion /~offline; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F11 screens in Spanish" 'grep -rlq "Descargar Excel" $chunks && grep -rlq "Padrón de alumnos" $chunks && grep -rlq "El rango puede cubrir como m" $chunks && grep -rlq "Historial de este registro" $chunks && grep -rlq "Mostrar también los campos sin cambios" $chunks && grep -rlq "DNI de menores" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  ok=1; for p in /admin/reportes /admin/auditoria; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html"; } || ok=0; done
  pass_if "pages admin/reportes and admin/auditoria: 200 static shells without data" '[ "$ok" = "1" ] && ! grep -q "Smoke F11" "$TMP/page.html"'
  c="$(curl -s -o "$TMP/sw.js" -w '%{http_code}' "$ORIGIN/serwist/sw.js")"
  pass_if "SW precache unchanged: reports and audit need Internet (never precached), never /api" '[ "$c" = "200" ] && grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && ! grep -q "reportes" "$TMP/sw.js" && ! grep -q "auditoria" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js"' "got $c"

  # ---- SYSTEM_ADMIN: data for the reports (plan, group with a class today, student, attendance)
  c="$(login_as "$U_SYS" "$PW")"; pass_if "login SYSTEM_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef11 Mensualidad $TS\",\"amount\":\"170\",\"billingMode\":\"ENROLLMENT_CYCLE\",\"dueDay\":null,\"sessionsPerCycle\":null}" >/dev/null; PLAN="$(jget id)"
  req POST /groups "{\"siteId\":\"$S1\",\"name\":\"Smokef11 Grupo $TS\",\"capacity\":20,\"schedules\":[{\"weekday\":\"$WD\",\"startTime\":\"06:00\",\"endTime\":\"07:00\",\"location\":null}]}" >/dev/null; GR="$(jget id)"
  req POST /groups "{\"siteId\":\"$S2\",\"name\":\"Smokef11 Otro $TS\",\"capacity\":20,\"schedules\":[{\"weekday\":\"$WD\",\"startTime\":\"06:00\",\"endTime\":\"07:00\",\"location\":null}]}" >/dev/null; GR2="$(jget id)"
  req POST /students "{\"siteId\":\"$S1\",\"firstName\":\"Mateo\",\"lastName\":\"Smokef11 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"$DNI\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$PAST\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef11\",\"documentType\":\"DNI\",\"documentNumber\":\"4$D\",\"phone\":\"964123456\",\"email\":\"rosa11.1$D@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}" >/dev/null
  ST="$(jget id)"
  c1="$(req POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"startDate\":\"$PAST\"}")"
  c2="$(req POST /attendance "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"status\":\"PRESENT\",\"notes\":\"Registro manual smokef11\",\"clientRef\":\"$(uuid7)\"}")"
  pass_if "setup: plan, 2 groups, Mateo enrolled in S1, manual attendance today" '[ -n "$PLAN" ] && [ -n "$GR" ] && [ -n "$GR2" ] && [ -n "$ST" ] && [ "$c1$c2" = "201201" ]' "codes=$c1/$c2 $(jget code)"
  c="$(req GET "/audit-logs?page=1&pageSize=25&entity=student&entityId=$ST")"
  pass_if "audit 'Historial de este registro' (entity + entityId): the student CREATE, DNI masked in the snapshot, actor name" '[ "$c" = "200" ] && [ "$(jget total)" -ge 1 ] && [ "$(jget items.0.action)" = "CREATE" ] && [ "$(jget items.0.actor.firstName)" = "Smoke" ] && ! grep -q "$DNI" "$TMP/res.json" && grep -q "\*\*\*\*${DNI: -3}" "$TMP/res.json"' "got $c total=$(jget total) $(head -c 300 "$TMP/res.json")"
  req POST /auth/logout >/dev/null

  # ---- SITE_ADMIN: downloads exactly like lib/reports/reports-api.ts (apiDownload through the web)
  login_as "$U_SITE" "$PW" >/dev/null
  c="$(dl "/reports/students?format=csv" "$S1")"
  pass_if "roster CSV through the web proxy: 200, attachment name kept, no-store, BOM, the student's DNI" '[ "$c" = "200" ] && hdr content-disposition | grep -qE "attachment; filename=\"padron-alumnos-[0-9-]+\.csv\"" && hdr cache-control | grep -q "no-store" && [ "$(head -c 3 "$TMP/dl.bin" | od -An -tx1 | tr -d " ")" = "efbbbf" ] && grep -q "$DNI" "$TMP/dl.bin" && ! grep -q "rosa11" "$TMP/dl.bin"' "got $c $(hdr content-disposition)"
  c="$(dl "/reports/students?format=xlsx&status=all&groupId=$GR" "$S1")"
  pass_if "roster XLSX filtered by group (status=all&groupId): 200, a zip (PK) named .xlsx" '[ "$c" = "200" ] && [ "$(head -c 2 "$TMP/dl.bin")" = "PK" ] && hdr content-disposition | grep -q "\.xlsx\""' "got $c"
  c="$(dl "/reports/attendance?format=xlsx&from=$MONTH1&to=$TODAY&view=summary&groupId=$GR" "$S1")"
  pass_if "attendance summary of this month (the default range of the card) -> 200 XLSX" '[ "$c" = "200" ] && [ "$(head -c 2 "$TMP/dl.bin")" = "PK" ]' "got $c"
  c="$(dl "/reports/payments?format=csv&from=$MONTH1&to=$TODAY&method=YAPE&includeVoided=true" "$S1")"
  c2="$(dl "/reports/overdue?format=xlsx" "$S1")"
  pass_if "payments CSV (method + voided) and overdue XLSX -> 200" '[ "$c$c2" = "200200" ]' "got $c $c2"
  c="$(dl "/reports/attendance?format=csv&from=2026-01-01&to=2026-06-01&view=detail" "$S1")"; k="$(node -e 'try{process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).code)}catch{}' "$TMP/dl.bin")"
  c2="$(dl "/reports/students?format=csv&groupId=$GR2" "$S1")"
  c3="$(dl "/reports/overdue?format=csv" "$S2")"
  pass_if "range > 92 days -> 400 problem+json (the card blocks it first); group of another site -> 404; other site -> 403" '[ "$c" = "400" ] && [ "$k" = "VALIDATION_FAILED" ] && [ "$c2" = "404" ] && [ "$c3" = "403" ]' "got $c $k $c2 $c3"
  c="$(req GET /audit-logs)"
  pass_if "SITE_ADMIN: Auditoría hidden and GET /audit-logs -> 403" '[ "$c" = "403" ]' "got $c"
  req POST /auth/logout >/dev/null

  # ---- GENERAL_ADMIN: exports too (a read) and reads the audit trail like the screen
  login_as "$U_GEN" "$PW" >/dev/null
  c="$(dl "/reports/overdue?format=csv")"
  pass_if "GENERAL_ADMIN exports (all sites, no header) -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req GET "/audit-logs?page=1&pageSize=25&action=EXPORT&actorId=$ID_SITE&from=$AFROM&to=$ATO")"
  pass_if "audit screen query (action=EXPORT, 'Solo este usuario', Lima day range): the 5 site-admin exports, no personal data" '[ "$c" = "200" ] && [ "$(jget total)" = "5" ] && [ "$(jget items.0.entity)" = "report" ] && [ "$(jget items.0.actorRole)" = "SITE_ADMIN" ] && ! grep -qE "$DNI|rosa11|964123456" "$TMP/res.json"' "got $c total=$(jget total)"
  c="$(req GET "/audit-logs?page=1&pageSize=25&siteId=$S1&from=$AFROM&to=$ATO")"
  pass_if "audit 'Local' filter (siteId S1) -> rows of S1 only" '[ "$c" = "200" ] && [ "$(jget total)" -ge 1 ] && [ "$(node -e "const r=JSON.parse(require(\"fs\").readFileSync(process.argv[1],\"utf8\"));process.stdout.write(String(r.items.every(i=>i.siteId===process.argv[2])))" "$TMP/res.json" "$S1")" = "true" ]' "got $c total=$(jget total)"
  c="$(req GET "/audit-logs?page=1&pageSize=25&action=LOGIN&actorId=$ID_GEN")"
  pass_if "audit rows never carry secrets (no password/token/hash keys)" '[ "$c" = "200" ] && ! grep -qiE "\"[a-z]*(password|token|hash|secret)[a-z]*\":" "$TMP/res.json"' "got $c"
  c1="$(req GET "/audit-logs?entity=Student%3B")"; c2="$(req GET "/audit-logs?siteId=x")"
  pass_if "values the screen never sends are rejected by the API (400)" '[ "$c1$c2" = "400400" ]' "got $c1 $c2"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  leak=0
  for s in "$PW" "$DNI" "rosa11" "964123456" "alq_at=" "alq_rt="; do grep -qF "$s" "$TMP/api.log" && { echo "!! api log contains $s"; leak=1; }; done
  pass_if "smoke: API log contains no passwords, DNI, emails, phones or cookies" '[ "$leak" = "0" ]'

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE users SET status = 'INACTIVE', deleted_at = now() WHERE username IN (:'a', :'b', :'c');" -v a="$U_SYS" -v b="$U_SITE" -v c="$U_GEN" >/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef11%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef11%';" >/dev/null
  sql "UPDATE fee_plans SET is_active = false WHERE name LIKE 'Smokef11%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef11%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id IN (:'a', :'b');" -v a="$S1" -v b="$S2" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() (downloads go through apiDownload)" '[ "$fetchers" = "$S/lib/api/client.ts " ] && grep -q "export async function apiDownload" $S/lib/api/client.ts && grep -q "apiDownload(" $LR/reports-api.ts'
pass_if "download name sanitized ([A-Za-z0-9._-], no leading dot, <= 120) and object URL revoked" 'grep -qF "replace(/[^A-Za-z0-9._-]/g, '"'"'_'"'"')" $S/lib/api/client.ts && grep -q "URL.revokeObjectURL" $S/lib/browser.ts'
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function / innerHTML" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
pass_if "reports: staff gate (reports.read) before any request; x-site-id only from the site selector" 'grep -q "can(me.role, '"'"'reports'"'"', '"'"'read'"'"')" "$R/reports-screen.tsx" && grep -q "siteId: siteId ?? undefined" $LR/reports-api.ts'
pass_if "reports: ranges checked before the request (92 / 366 days, like the API)" 'grep -q "ATTENDANCE_REPORT_MAX_DAYS" "$R/report-cards.tsx" && grep -q "PAYMENTS_REPORT_MAX_DAYS" "$R/report-cards.tsx" && grep -q "reportRangeDays" $LR/report-filters.ts'
pass_if "audit: audit.read gate before any request; never x-site-id (admin data)" 'grep -q "can(me.role, '"'"'audit'"'"', '"'"'read'"'"')" "$AU/audit-screen.tsx" && grep -q "apiFetch<Page<AuditLogItem>>(auditLogsPath(params), { signal })" $LA/audit-api.ts'
pass_if "audit: snapshot values rendered as text (formatAuditValue), fields from fixed lists" 'grep -q "formatAuditValue(" "$AU/audit-detail.tsx" && grep -q "AUDIT_ACTIONS.map" "$AU/audit-filters.tsx" && grep -q "Object.entries(ENTITY_LABELS)" "$AU/audit-filters.tsx"'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
ALLOWED='^(apps/web/|docs/|scripts/verify-f11\.sh$|verify-f11\.log$|apply-f11\.sh$)'
pass_if "changes only in apps/web, docs and scripts/verify-f11.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "API, shared, database, email, root config, web package.json, lockfile and next.config untouched (no new deps)" 'git diff --quiet HEAD -- apps/api packages package.json pnpm-lock.yaml pnpm-workspace.yaml biome.json turbo.json apps/web/package.json apps/web/next.config.ts'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
