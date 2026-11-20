#!/usr/bin/env bash
# =============================================================================
# F10 verification (web notifications on the B11 API: admin bell and /admin/notificaciones with
# the real /notifications (demo data removed), portal bell and /portal/notificaciones (never
# x-site-id), "Recibir correos" text in Mi perfil (decision 17) and the SYSTEM_ADMIN email
# support view /admin/correos on /email-outbox), run by the HUMAN from the repo root:
#   bash scripts/verify-f10.sh 2>&1 | tee verify-f10.log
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
P="$S/app/(portal)/portal"
LP=$S/lib/portal
LN=$S/lib/notifications
LE=$S/lib/email-outbox
CN=$S/components/notifications

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the B11 close commit (HEAD = feat(b11))" 'git log -1 --format=%s | grep -q "^feat(b11)"' "$(git log -1 --format=%s | cut -c1-60)"
fi

if want 2; then
section "2. F10 FILES"
for f in $LN/types.ts $LN/notifications-api.ts $LN/links.ts $LN/scope.ts $LN/notifications.spec.ts \
         $CN/notification-row.tsx $CN/notifications-list.tsx $CN/notifications.spec.tsx \
         $S/components/shell/notifications-bell.tsx $S/components/shell/portal-shell.tsx \
         "$A/notificaciones/page.tsx" "$A/notificaciones/notifications-screen.tsx" \
         "$P/notificaciones/page.tsx" "$P/notificaciones/portal-notifications-screen.tsx" \
         $LE/email-outbox-api.ts $LE/labels.ts "$A/correos/page.tsx" "$A/correos/email-outbox-screen.tsx" \
         "$A/correos/email-stats.tsx" "$A/correos/email-row.tsx" "$A/correos/email-outbox-screen.spec.tsx" \
         $S/test/notification-fixtures.ts docs/modules/f10-notifications.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "notification demo data removed (lib/mocks keeps only search and dashboard for B12)" '[ ! -e $S/lib/mocks/demo-notifications.ts ] && ! grep -rqE "demo-notifications|demoListNotifications|resetDemoNotifications" $S && ! grep -q "demo-notifications" $S/lib/mocks/README.md'
pass_if "ARQUITECTURA bumped to v2.13 (F10 changes, older notes kept, decision 18, F11 next)" 'grep -q "Versión 2.13" docs/ARQUITECTURA.md && grep -q "Cambios v2.13 (F10)" docs/ARQUITECTURA.md && grep -q "Cambios v2.12" docs/ARQUITECTURA.md && grep -q "Cambios v2.11 (F9)" docs/ARQUITECTURA.md && grep -q "Implementado en F10" docs/ARQUITECTURA.md && grep -q "18. \*\*Notificaciones en la web\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*F11\*\* | Reportes" docs/ARQUITECTURA.md'
pass_if "F9 and B11 module docs closed; F10 module doc IN REVIEW" 'grep -q "Status: CLOSED" docs/modules/f9-portal.md && grep -q "Status: CLOSED" docs/modules/b11-notifications.md && grep -q "Status: IN REVIEW" docs/modules/f10-notifications.md'
pass_if "reports and audit wait for F11 in the sidebar; Correos for SYSTEM_ADMIN" '[ "$(grep -c "pendingTask: '"'"'F11'"'"'" $S/lib/navigation/admin-nav.ts)" = "2" ] && ! grep -q "pendingTask: '"'"'F10'"'"'" $S/lib/navigation/admin-nav.ts && grep -q "permission: { resource: '"'"'notifications'"'"', action: '"'"'manage'"'"' }" $S/lib/navigation/admin-nav.ts'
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
if vitest_ok "$TMP/out" 412; then SUMMARY+=("PASS  web tests all passed, >= 412 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 412, all passed)"); fi
for f in notifications.spec.ts notifications.spec.tsx email-outbox-screen.spec.tsx admin-shell.spec.tsx admin-nav.spec.ts portal.spec.tsx qr-profile.spec.tsx demo-data.spec.ts; do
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
U_SYS="smokef10.sys.$TS@example.com"; U_SITE="smokef10.site.$TS@example.com"; U_GEN="smokef10.gen.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"
D="${TS: -7}"
TODAY="$(TZ=America/Lima date +%F)"
PAST="$(TZ=America/Lima date -d "$TODAY -30 days" +%F)"
WD="$(TZ=America/Lima LC_ALL=C date +%A | tr '[:lower:]' '[:upper:]')"
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login_as() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$2\"}"; }
uuid7() { node -e 'const t=Date.now();const b=require("crypto").randomBytes(16);b.writeUIntBE(t,0,6);b[6]=0x70|(b[6]&15);b[8]=0x80|(b[8]&63);const h=b.toString("hex");process.stdout.write(`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`)'; }
NEW_PW="Nueva-${TS}-Clave9"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  ins_site() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', :'n', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="$1" -v n="$2"; }
  S1="$(ins_site "Q${L}-01" "Smoke F10 Uno")"; S2="$(ins_site "Q${L}-02" "Smoke F10 Dos")"
  ins_user() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Efe Diez', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
  ID_SYS="$(ins_user "$U_SYS" SYSTEM_ADMIN)"; ID_SITE="$(ins_user "$U_SITE" SITE_ADMIN)"; ID_GEN="$(ins_user "$U_GEN" GENERAL_ADMIN)"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: 2 temp sites, SYSTEM/GENERAL/SITE admins inserted (test db)" '[ -n "$S1" ] && [ -n "$S2" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ] && [ -n "$ID_GEN" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  # Staff notices like B9/B11 write them: one per site and one without site for the system admin.
  ins_notice() { sql "INSERT INTO notifications (id, user_id, site_id, type, title, body, data) VALUES (gen_random_uuid(), :'u', NULLIF(:'s', '')::uuid, :'t', :'ti', 'Smoke F10', :'d'::jsonb) RETURNING id;" -v u="$1" -v s="$2" -v t="$3" -v ti="$4" -v d="$5"; }
  N_S1="$(ins_notice "$ID_SYS" "$S1" PAYMENT_OVERDUE "Resumen de cuotas" "{\"summary\":true,\"date\":\"$TODAY\",\"overdue\":2,\"dueSoon\":1}")"
  N_S2="$(ins_notice "$ID_SYS" "$S2" SYSTEM "Sincronización con conflictos" "{\"deviceId\":\"$(uuid7)\",\"conflicts\":1}")"
  N_ALL="$(ins_notice "$ID_SYS" "" SYSTEM "Aviso general" "null")"
  N_GEN="$(ins_notice "$ID_GEN" "" SYSTEM "Aviso general" "null")"

  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" MAIL_PROVIDER=log MAILTRAP_API_TOKEN= \
     EMAIL_ENABLED_TEMPLATES=ATTENDANCE_CONFIRMATION,PASSWORD_RESET MAIL_AUTO_DISPATCH=true \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 40 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: /admin/notificaciones, /admin/correos and /portal/notificaciones static; F9 pages and /serwist/sw.js still there" 'for r in /admin/notificaciones /admin/correos /portal/notificaciones /portal /portal/qr /portal/perfil /admin/escaner /admin/sincronizacion /~offline; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F10 screens (Spanish) and no demo notifications" 'grep -rlq "Notificaciones recientes" $chunks && grep -rlq "Recibir comunicados de la academia por correo" $chunks && grep -rlq "volvió a la cola de envío" $chunks && grep -rlq "Enviados este mes" $chunks && grep -rlq "Ver detalle" $chunks && ! grep -rlq "demo-n-" $chunks && ! grep -rlq "Un celular de {site}" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  ok=1; for p in /admin/notificaciones /admin/correos /portal/notificaciones; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html"; } || ok=0; done
  pass_if "pages admin/notificaciones, admin/correos and portal/notificaciones: 200 static shells without data" '[ "$ok" = "1" ] && ! grep -q "Smoke F10" "$TMP/page.html"'
  c="$(curl -s -o "$TMP/sw.js" -w '%{http_code}' "$ORIGIN/serwist/sw.js")"
  pass_if "SW precache unchanged: notifications and the email view need Internet (never precached), never /api" '[ "$c" = "200" ] && grep -q "url:\"/portal/qr\"" "$TMP/sw.js" && grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && ! grep -q "notificaciones" "$TMP/sw.js" && ! grep -q "url:\"/admin/correos" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js"' "got $c"

  # ---- SYSTEM_ADMIN: bell scope like lib/notifications/notifications-api.ts
  c="$(login_as "$U_SYS" "$PW")"; pass_if "login SYSTEM_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  c1="$(req GET /notifications/unread-count)"; all="$(jget unread)"
  c2="$(req GET /notifications/unread-count "" "$S1")"; one="$(jget unread)"
  pass_if "unread-count: all sites 3, with x-site-id S1 -> 2 (S1 + notices without site)" '[ "$c1$c2" = "200200" ] && [ "$all" = "3" ] && [ "$one" = "2" ]' "got $c1/$c2 all=$all one=$one"
  c="$(req GET '/notifications?page=1&pageSize=5' "" "$S1")"
  pass_if "bell list (page 1, size 5) for S1: summary first with data.summary for the /admin/pagos link, no S2 notice" '[ "$c" = "200" ] && [ "$(jget total)" = "2" ] && [ "$(jget unread)" = "2" ] && grep -q "\"summary\":true" "$TMP/res.json" && ! grep -q "$N_S2" "$TMP/res.json"' "got $c total=$(jget total)"
  c="$(req GET '/notifications?page=1&pageSize=20&unread=true')"
  pass_if "list page (size 20, unread=true) over all sites -> 3 with deviceId for the sync link" '[ "$c" = "200" ] && [ "$(jget total)" = "3" ] && grep -q "\"deviceId\"" "$TMP/res.json"' "got $c total=$(jget total)"
  c="$(req POST "/notifications/$N_S1/read")"; c2="$(req POST "/notifications/$N_S1/read")"; req GET /notifications/unread-count >/dev/null
  pass_if "mark one as read -> 204 (twice: idempotent), unread 2" '[ "$c$c2" = "204204" ] && [ "$(jget unread)" = "2" ]' "got $c $c2 unread=$(jget unread)"
  c="$(req POST /notifications/read-all "" "$S1")"; req GET /notifications/unread-count >/dev/null
  pass_if "read-all with x-site-id S1 -> 204; the S2 notice stays unread (unread 1)" '[ "$c" = "204" ] && [ "$(jget unread)" = "1" ]' "got $c unread=$(jget unread)"
  c="$(req POST "/notifications/$N_GEN/read")"
  pass_if "someone else's notice -> 404" '[ "$c" = "404" ]' "got $c"
  c="$(req POST "/notifications/not-a-uuid/read")"
  pass_if "invalid notice id -> 400" '[ "$c" = "400" ]' "got $c"

  # ---- staff setup: plan, group with a class today, student + guardian with portal account
  req POST /fee-plans "{\"siteId\":\"$S1\",\"name\":\"Smokef10 Mensualidad $TS\",\"amount\":\"170\",\"billingMode\":\"ENROLLMENT_CYCLE\",\"dueDay\":null,\"sessionsPerCycle\":null}" >/dev/null; PLAN="$(jget id)"
  req POST /groups "{\"siteId\":\"$S1\",\"name\":\"Smokef10 Grupo $TS\",\"capacity\":20,\"schedules\":[{\"weekday\":\"$WD\",\"startTime\":\"06:00\",\"endTime\":\"07:00\",\"location\":null}]}" >/dev/null; GR="$(jget id)"
  req POST /students "{\"siteId\":\"$S1\",\"firstName\":\"Mateo\",\"lastName\":\"Smokef10 $L\",\"documentType\":\"DNI\",\"documentNumber\":\"1$D\",\"birthDate\":\"2015-03-07\",\"enrollmentDate\":\"$PAST\",\"guardians\":[{\"mode\":\"new\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smokef10\",\"documentType\":\"DNI\",\"documentNumber\":\"4$D\",\"phone\":\"964123456\",\"email\":\"rosa10.1$D@example.com\",\"address\":null,\"notifyByEmail\":true,\"dataConsent\":true,\"imageConsent\":false},\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}]}" >/dev/null
  ST="$(jget id)"; G1="$(jget guardians.0.guardianId)"
  c1="$(req POST /enrollments "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"feePlanId\":\"$PLAN\",\"startDate\":\"$PAST\"}")"
  c2="$(req POST "/guardians/$G1/account")"; G_USER="$(jget account.username)"; G_TPW="$(jget temporaryPassword)"
  c3="$(req POST /attendance "{\"studentId\":\"$ST\",\"groupId\":\"$GR\",\"sessionDate\":\"$TODAY\",\"status\":\"PRESENT\",\"notes\":\"Registro manual smokef10\",\"clientRef\":\"$(uuid7)\"}")"
  pass_if "setup: plan, group, Mateo enrolled, guardian account, manual attendance today (after the account)" '[ -n "$PLAN" ] && [ -n "$GR" ] && [ -n "$ST" ] && [ -n "$G1" ] && [ "$c1$c2$c3" = "201201201" ] && [ -n "$G_TPW" ]' "codes=$c1/$c2/$c3 $(jget code)"
  sleep 2
  req POST /auth/logout >/dev/null

  # ---- GUARDIAN: portal bell and page, exactly like PORTAL_SCOPE (never x-site-id)
  login_as "$G_USER" "$G_TPW" >/dev/null
  req POST /auth/password/change "{\"currentPassword\":\"$G_TPW\",\"newPassword\":\"$NEW_PW\"}" >/dev/null
  c="$(req GET /notifications/unread-count)"
  pass_if "guardian: unread-count -> 1 (the attendance notice)" '[ "$c" = "200" ] && [ "$(jget unread)" = "1" ]' "got $c unread=$(jget unread)"
  c="$(req GET '/notifications?page=1&pageSize=5')"; NID="$(jget items.0.id)"
  pass_if "guardian: ATTENDANCE_RECORDED with data.studentId (link to /portal/alumno), ids only in data" '[ "$c" = "200" ] && [ "$(jget items.0.type)" = "ATTENDANCE_RECORDED" ] && [ "$(jget items.0.data.studentId)" = "$ST" ] && ! jget items.0.data | grep -qE "rosa10|1$D|Mateo"' "got $c $(head -c 300 "$TMP/res.json")"
  c="$(req GET /notifications/unread-count "" "$S1")"
  pass_if "guardian with a forged x-site-id -> 403 (the portal never sends it)" '[ "$c" = "403" ]' "got $c"
  c1="$(req POST "/notifications/$N_ALL/read")"; c2="$(req POST "/notifications/$NID/read")"; c3="$(req POST /notifications/read-all)"; req GET /notifications/unread-count >/dev/null
  pass_if "guardian: staff notice -> 404; own read and read-all -> 204; unread 0" '[ "$c1" = "404" ] && [ "$c2$c3" = "204204" ] && [ "$(jget unread)" = "0" ]' "got $c1 $c2 $c3 unread=$(jget unread)"
  c1="$(req GET /email-outbox)"; c2="$(req GET /email-outbox/stats)"
  pass_if "guardian: email support view -> 403" '[ "$c1$c2" = "403403" ]' "got $c1 $c2"
  c="$(req PATCH /guardians/me '{"notifyByEmail":false}')"
  pass_if "Mi perfil: 'Recibir comunicados' off -> 200 (the attendance email does not depend on it)" '[ "$c" = "200" ] && [ "$(jget notifyByEmail)" = "false" ]' "got $c $(jget code)"
  req POST /auth/logout >/dev/null

  # ---- SITE_ADMIN and GENERAL_ADMIN
  login_as "$U_SITE" "$PW" >/dev/null
  c1="$(req GET /email-outbox)"; c2="$(req GET /email-outbox/stats)"; c3="$(req GET /notifications/unread-count)"
  pass_if "SITE_ADMIN: email support view -> 403; own notices -> 200 (single site, no header needed)" '[ "$c1$c2" = "403403" ] && [ "$c3" = "200" ]' "got $c1 $c2 $c3"
  req POST /auth/logout >/dev/null
  login_as "$U_GEN" "$PW" >/dev/null
  c1="$(req GET /notifications/unread-count)"; u1="$(jget unread)"; c2="$(req POST /notifications/read-all)"; req GET /notifications/unread-count >/dev/null; u2="$(jget unread)"
  c3="$(req GET /email-outbox)"
  pass_if "GENERAL_ADMIN (read-only role) can still mark its own notices (self-service): 1 -> 0; no email view (403)" '[ "$c1" = "200" ] && [ "$u1" = "1" ] && [ "$c2" = "204" ] && [ "$u2" = "0" ] && [ "$c3" = "403" ]' "got $c1 u=$u1 $c2 u2=$u2 $c3"
  req POST /auth/logout >/dev/null

  # ---- SYSTEM_ADMIN: email support view like lib/email-outbox/email-outbox-api.ts (no x-site-id)
  login_as "$U_SYS" "$PW" >/dev/null
  c="$(req GET /email-outbox/stats)"
  pass_if "stats -> provider log, attendance + reset enabled, sentToday >= 1" '[ "$c" = "200" ] && [ "$(jget provider)" = "log" ] && grep -q "ATTENDANCE_CONFIRMATION" "$TMP/res.json" && [ "$(jget sentToday)" -ge 1 ] && [ "$(jget today)" = "$TODAY" ]' "got $c $(head -c 300 "$TMP/res.json")"
  c="$(req GET "/email-outbox?page=1&pageSize=25&template=ATTENDANCE_CONFIRMATION&siteId=$S1&from=$TODAY&to=$TODAY")"
  pass_if "list (filters of the screen) -> the attendance email to the primary guardian, SENT, address masked, no payload" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.status)" = "SENT" ] && [[ "$(jget items.0.toEmail)" == ro\*\*\*@example.com ]] && ! grep -q "rosa10" "$TMP/res.json" && ! grep -q "\"payload\"" "$TMP/res.json"' "got $c total=$(jget total) $(head -c 300 "$TMP/res.json")"
  ins_mail() { sql "INSERT INTO email_outbox (id, template, to_email, subject, payload, status, attempts, last_error, idempotency_key, site_id, updated_at) VALUES (gen_random_uuid(), :'t', 'smoke10@example.com', 'Smoke F10', '{}'::jsonb, 'FAILED', 5, 'HTTP 429: rate limit', :'k', :'s', now()) RETURNING id;" -v t="$1" -v k="smokef10:$1:$TS" -v s="$S1"; }
  E_ATT="$(ins_mail ATTENDANCE_CONFIRMATION)"; E_RST="$(ins_mail PASSWORD_RESET)"; E_RCP="$(ins_mail PAYMENT_RECEIPT)"
  c="$(req GET "/email-outbox?page=1&pageSize=25&status=FAILED&siteId=$S1")"
  pass_if "status=FAILED filter -> the 3 failed smoke emails with their reason" '[ "$c" = "200" ] && [ "$(jget total)" = "3" ] && grep -q "HTTP 429" "$TMP/res.json"' "got $c total=$(jget total)"
  c1="$(req POST "/email-outbox/$E_RST/retry")"; k1="$(jget code)"; c2="$(req POST "/email-outbox/$E_RCP/retry")"; k2="$(jget code)"
  pass_if "retry of a password reset or a disabled template -> 409 EMAIL_NOT_RETRYABLE (the screen hides the button)" '[ "$c1$c2" = "409409" ] && [ "$k1$k2" = "EMAIL_NOT_RETRYABLE""EMAIL_NOT_RETRYABLE" ]' "got $c1 $k1 $c2 $k2"
  c="$(req POST "/email-outbox/$E_ATT/retry")"
  pass_if "retry of a failed attendance email -> 200, back to the queue (attempts 0)" '[ "$c" = "200" ] && [ "$(jget attempts)" = "0" ] && [[ "$(jget status)" =~ ^(PENDING|PROCESSING|SENT)$ ]]' "got $c $(jget code)"
  audit="$(sql "SELECT count(*) FROM audit_logs WHERE entity = 'email_outbox' AND entity_id = :'e' AND action = 'UPDATE';" -v e="$E_ATT")"
  pass_if "the retry is audited (audit_logs UPDATE email_outbox)" '[ "$audit" = "1" ]' "got $audit"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  grep -qiE "rosa10|smoke10@example.com|$PW" "$TMP/api.log" && SUMMARY+=("FAIL  smoke: API log contains emails or passwords") || SUMMARY+=("PASS  smoke: API log contains no emails or passwords")

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE email_outbox SET status = 'CANCELLED', last_error = 'SMOKE' WHERE idempotency_key LIKE 'smokef10:%' AND status <> 'SENT';" >/dev/null
  sql "UPDATE users SET status = 'INACTIVE', deleted_at = now() WHERE username IN (:'a', :'b', :'c', :'g');" -v a="$U_SYS" -v b="$U_SITE" -v c="$U_GEN" -v g="$G_USER" >/dev/null
  sql "UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, (now() AT TIME ZONE 'America/Lima')::date) WHERE status <> 'ENDED' AND group_id IN (SELECT id FROM groups WHERE name LIKE 'Smokef10%');" >/dev/null
  sql "UPDATE groups SET deleted_at = now(), status = 'INACTIVE' WHERE name LIKE 'Smokef10%';" >/dev/null
  sql "UPDATE fee_plans SET is_active = false WHERE name LIKE 'Smokef10%';" >/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef10%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id IN (:'a', :'b');" -v a="$S1" -v b="$S2" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
src_only() { grep -v '\.spec\.' || true; }
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch()" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function / innerHTML" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
pass_if "notifications: lib/notifications never imports lib/mocks; DTOs from @alq/shared" '! grep -rq "mocks" $LN && grep -q "from '"'"'@alq/shared'"'"'" $LN/types.ts'
pass_if "x-site-id only for the admin scope (families never send it)" 'grep -q "scope.area === '"'"'admin'"'"' ? (scope.siteId ?? undefined) : undefined" $LN/notifications-api.ts && grep -q "PORTAL_SCOPE: NotificationScope = { area: '"'"'portal'"'"' }" $LN/scope.ts'
PORTAL_SRC=("$P" "$LP" "$S/components/shell/portal-shell.tsx")
site="$(grep -rnE "siteId|x-site-id|useActiveSite|SITE_HEADER" "${PORTAL_SRC[@]}" | src_only | grep -vE "^[^:]+:[0-9]+: *(\*|//|/\*)" )"
pass_if "the portal never sends or reads a site (ownership scopes it in the API)" '[ -z "$site" ]' "$site"
admin="$(grep -rnE "from '@/(components/(billing|attendance|catalog|offline)|lib/(users|sites|devices|search|dashboard|mocks|email-outbox))|\\(admin\\)|/admin/" "${PORTAL_SRC[@]}" | src_only)"
pass_if "portal screens import no admin dialogs, staff modules or /admin links" '[ -z "$admin" ]' "$admin"
pass_if "notice links: ids validated as UUIDs before building a URL; only internal paths" 'grep -q "Id.safeParse(data?.\[key\])" $LN/links.ts && ! grep -qE "https?://" $LN/links.ts'
pass_if "bell polls the unread count only (every minute while online); the list loads when opened" 'grep -q "UNREAD_POLL_MS = 60_000" $LN/notifications-api.ts && grep -q "refetchInterval: online ? UNREAD_POLL_MS : false" $LN/notifications-api.ts && grep -q "useLatestNotifications(scope, open)" $S/components/shell/notifications-bell.tsx'
pass_if "no bell with the offline session (admin and portal)" 'grep -q "{offlineSession ? null : <NotificationsBell />}" $S/components/shell/admin-shell.tsx && grep -q "{offlineSession ? null : <PortalNotificationsBell />}" $S/components/shell/portal-shell.tsx'
pass_if "email view: SYSTEM_ADMIN gate before any request, never renders a payload, retry behind a confirmation" 'grep -q "can(me.role, '"'"'notifications'"'"', '"'"'manage'"'"')" "$A/correos/email-outbox-screen.tsx" && ! grep -rq "payload" "$A/correos" $LE && grep -q "<ConfirmDialog" "$A/correos/email-outbox-screen.tsx" && grep -q "item.template !== '"'"'PASSWORD_RESET'"'"'" $LE/email-outbox-api.ts'
pass_if "Mi perfil explains 'Recibir correos' = general announcements only (decision 17)" 'grep -q "Recibir comunicados de la academia por correo" "$P/perfil/profile-screen.tsx" && ! grep -q "Avisos de asistencia y de pagos" "$P/perfil/profile-screen.tsx"'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
ALLOWED='^(apps/web/|docs/|scripts/verify-f10\.sh$|verify-f10\.log$|apply-f10\.sh$)'
pass_if "changes only in apps/web, docs and scripts/verify-f10.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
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
