#!/usr/bin/env bash
# =============================================================================
# F4 verification (screens /admin/alumnos and /admin/apoderados + records on the B6 API:
# guardian lookup and linking by document, photos through signed URLs, family portal accounts,
# CSP img-src for Supabase Storage), run by the HUMAN from the repo root:
#   bash scripts/verify-f4.sh 2>&1 | tee verify-f4.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="5 6" bash scripts/verify-f4.sh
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

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short
fi

if want 2; then
section "2. F4 FILES"
S=$WEB/src
A="$S/app/(admin)/admin"
for f in "$A/alumnos/page.tsx" "$A/alumnos/students-screen.tsx" "$A/alumnos/students-screen.spec.tsx" "$A/alumnos/student-row.tsx" \
         "$A/alumnos/student-create-dialog.tsx" "$A/alumnos/student-form-fields.tsx" "$A/alumnos/ficha/page.tsx" \
         "$A/alumnos/ficha/student-record.tsx" "$A/alumnos/ficha/student-record.spec.tsx" "$A/alumnos/ficha/student-photo.tsx" \
         "$A/alumnos/ficha/student-edit-dialog.tsx" "$A/alumnos/ficha/student-guardians.tsx" "$A/alumnos/ficha/guardian-link-dialogs.tsx" \
         "$A/apoderados/page.tsx" "$A/apoderados/guardians-screen.tsx" "$A/apoderados/guardians.spec.tsx" "$A/apoderados/ficha/page.tsx" \
         "$A/apoderados/ficha/guardian-record.tsx" "$A/apoderados/ficha/guardian-edit-dialog.tsx" "$A/apoderados/ficha/guardian-consents.tsx" \
         $S/components/people/guardian-entry-fields.tsx $S/components/people/account-panel.tsx $S/components/people/person-avatar.tsx \
         $S/components/people/record-not-found.tsx $S/lib/people/labels.ts $S/lib/people/person-fields.ts $S/lib/people/guardian-entry.ts \
         $S/lib/people/student-form.ts $S/lib/people/guardian-form.ts $S/lib/people/link-form.ts $S/lib/people/students-api.ts \
         $S/lib/people/guardians-api.ts $S/lib/people/accounts-api.ts $S/lib/people/refresh.ts $S/lib/people/photo.ts \
         $S/lib/people/record-links.ts $S/lib/people/people-forms.spec.ts $S/lib/people/people-utils.spec.ts $S/test/render-admin.tsx \
         docs/modules/f4-students-guardians.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.5 (F4 changes, older notes kept)" 'grep -q "Versión 2.5" docs/ARQUITECTURA.md && grep -q "Cambios v2.5 (F4)" docs/ARQUITECTURA.md && grep -q "Cambios v2.4 (F3)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en F4" docs/ARQUITECTURA.md'
pass_if "F3 module doc synced with the project copy (commit 8979778, CI run)" 'grep -q "Commit \`8979778\`" docs/modules/f3-sites-users.md && grep -q "42696155607" docs/modules/f3-sites-users.md'
pass_if "F4 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f4-students-guardians.md'
pass_if "sidebar: Alumnos and Apoderados no longer Pronto" '! grep -q "pendingTask: '"'"'F4'"'"'" $S/lib/navigation/admin-nav.ts'
pass_if "no apps/web/AGENTS.md (agentRules: false)" '[ ! -e "$WEB/AGENTS.md" ] && grep -q "agentRules: false" $WEB/next.config.ts'
big="$(find $S -name '*.ts' -o -name '*.tsx' | xargs wc -l | awk '$2 != "total" && $1 > 300')"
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
if vitest_ok "$TMP/out" 233; then SUMMARY+=("PASS  web tests all passed, >= 233 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 233, all passed)"); fi
for f in students-screen.spec.tsx student-record.spec.tsx guardians.spec.tsx people-forms.spec.ts people-utils.spec.ts \
         client.spec.ts smart-search.spec.tsx admin-nav.spec.ts sites-screen.spec.tsx users-screen.spec.tsx; do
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

TS="$(date +%s)"
PW="Smoke-${TS}-Clave9"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$PW" 2>"$TMP/hash.err")"
U_SYS="smokef4.sys.$TS@example.com"; U_SITE="smokef4.site.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"
D="${TS: -7}"                                   # unique 8-digit DNIs: <prefix><7 digits of the clock>
ST1="1$D"; ST2="2$D"; ST3="3$D"; G1="4$D"; G2="5$D"; UNKNOWN="6$D"
PHOTO_ORIGIN="https://smokef4.supabase.co"
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h, cookies $TMP/jar
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
put_photo() { curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X PUT -H "Origin: $ORIGIN" -H "content-type: $2" --data-binary "@$3" "$BASE$1"; }
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$PW\"}"; }
new_guardian() {  # exactly what the form sends for a NEW guardian (address empty -> null)
  printf '{"mode":"new","guardian":{"firstName":"Rosa","lastName":"Smokef4 %s","documentType":"DNI","documentNumber":"%s","phone":"964123456","email":"%s","address":null,"notifyByEmail":true,"dataConsent":true,"imageConsent":false},"relationship":"MOTHER","isPrimary":%s,"receivesNotifications":true}' "$1" "$2" "$3" "$4"
}
student_body() {  # <dni> <siteId> <guardian json>
  printf '{"siteId":"%s","firstName":"Mateo","lastName":"Smokef4 %s","documentType":"DNI","documentNumber":"%s","birthDate":"2015-03-07","enrollmentDate":"2026-11-09","guardians":[%s]}' "$2" "$1" "$1" "$3"
}
printf '\xff\xd8\xff\xe0%0200d' 0 >"$TMP/photo.jpg"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F4 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="F${L}-01")"
  S2="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F4 Dos', 'Av. Prueba 2', 'San Borja', now()) RETURNING id;" -v c="F${L}-02")"
  ID_SYS="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SYSTEM_ADMIN', 'ACTIVE', 'Smoke', 'Efe Cuatro', false, now()) RETURNING id;" -v u="$U_SYS" -v h="$HASH")"
  ID_SITE="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SITE_ADMIN', 'ACTIVE', 'Smoke', 'Local', false, now()) RETURNING id;" -v u="$U_SITE" -v h="$HASH")"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: two temp sites, a SYSTEM_ADMIN and a SITE_ADMIN of site 1 inserted (test db)" '[ -n "$S1" ] && [ -n "$S2" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s PHOTO_STORAGE_ORIGIN=%s pnpm --filter @alq/web build\n' "$API_PORT" "$PHOTO_ORIGIN"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" PHOTO_STORAGE_ORIGIN="$PHOTO_ORIGIN" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 22 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: alumnos/apoderados lists and records prerendered static" 'for r in /admin/alumnos /admin/alumnos/ficha /admin/apoderados /admin/apoderados/ficha; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done' 
  (cd $WEB && PHOTO_STORAGE_ORIGIN="https://x.test/path" API_INTERNAL_URL=http://127.0.0.1:1 node -e 'import("./next.config.ts").catch(e=>{console.log(String(e.message));process.exit(3)})' >"$TMP/cfg.log" 2>&1); cfg=$?
  pass_if "next.config refuses a PHOTO_STORAGE_ORIGIN with a path" '[ "$cfg" != "0" ] && grep -q "https origin" "$TMP/cfg.log"' "exit $cfg $(head -c 200 "$TMP/cfg.log")"
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F4 screens (Spanish)" 'grep -rlq "Nuevo alumno" $chunks && grep -rlq "Busca al apoderado por su documento" $chunks && grep -rlq "Agregar apoderado" $chunks && grep -rlq "Retirar autorización" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- Pages: static shells, CSP img-src = self + the photo origin only
  ok=1; for p in /admin/alumnos "/admin/alumnos/ficha?id=0190a000-0000-7000-8000-000000000001" /admin/apoderados /admin/apoderados/ficha; do c="$(page "$p")"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html" && ! grep -q "Smokef4" "$TMP/page.html"; } || ok=0; done
  pass_if "pages alumnos/apoderados (+ fichas): 200 static shells, no data" '[ "$ok" = "1" ]'
  csp="$(grep -i '^content-security-policy:' "$TMP/page.h" | tr -d '\r')"
  pass_if "CSP: img-src 'self' data: blob: + PHOTO_STORAGE_ORIGIN only; frame-src still only OSM" '[[ $csp == *"img-src '"'"'self'"'"' data: blob: $PHOTO_ORIGIN;"* ]] && [[ $csp == *"frame-src https://www.openstreetmap.org;"* ]] && [[ $csp != *unsafe-eval* ]]' "$csp"

  # ---- SITE_ADMIN: create with lookup, link by document, links, photo, accounts
  c="$(login "$U_SITE")"; pass_if "login SITE_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req GET "/guardians/lookup?documentType=DNI&documentNumber=$UNKNOWN")"
  pass_if "lookup of an unknown document -> 200 found:false, no data" '[ "$c" = "200" ] && [ "$(jget found)" = "false" ] && [ "$(jget guardian)" = "" ]' "got $c $(head -c 120 "$TMP/res.json")"
  c="$(req POST /students "$(student_body "$ST1" "$S1" "$(new_guardian A "$G1" "rosa.$TS@example.com" true)")")"
  ST1_ID="$(jget id)"; G1_ID="$(jget guardians.0.guardianId)"
  pass_if "create student + NEW guardian with the form payload (site in body, no x-site-id) -> 201" '[ "$c" = "201" ] && [ -n "$ST1_ID" ] && [ -n "$G1_ID" ] && [ "$(jget guardians.0.isPrimary)" = "true" ]' "got $c $(head -c 200 "$TMP/res.json")"
  c="$(req GET "/guardians/lookup?documentType=DNI&documentNumber=$G1")"
  pass_if "lookup now finds the guardian by document (name only)" '[ "$c" = "200" ] && [ "$(jget found)" = "true" ] && [ "$(jget guardian.firstName)" = "Rosa" ] && [ -z "$(jget guardian.email)" ] && [ -z "$(jget guardian.id)" ]' "got $c $(head -c 160 "$TMP/res.json")"
  c="$(req POST /students "$(student_body "$ST2" "$S1" "{\"mode\":\"existing\",\"documentType\":\"DNI\",\"documentNumber\":\"$G1\",\"relationship\":\"MOTHER\",\"isPrimary\":true,\"receivesNotifications\":true}")")"
  ST2_ID="$(jget id)"
  pass_if "create a sibling linking the EXISTING guardian by document -> 201 (same guardian)" '[ "$c" = "201" ] && [ "$(jget guardians.0.guardianId)" = "$G1_ID" ]' "got $c $(jget code)"
  c="$(req POST /students "$(student_body "$ST3" "$S1" "$(new_guardian B "$G1" "otra.$TS@example.com" true)")")"
  pass_if "NEW guardian with a taken document -> 409 GUARDIAN_ALREADY_EXISTS (marked on its field)" '[ "$c" = "409" ] && [ "$(jget code)" = "GUARDIAN_ALREADY_EXISTS" ]' "got $c $(jget code)"
  c="$(req POST /students "$(student_body "$ST1" "$S1" "$(new_guardian C "$G2" "c.$TS@example.com" true)")")"
  pass_if "duplicate student document -> 409 STUDENT_ALREADY_EXISTS" '[ "$c" = "409" ] && [ "$(jget code)" = "STUDENT_ALREADY_EXISTS" ]' "got $c $(jget code)"
  c="$(req POST /students "$(student_body "$ST3" "$S2" "$(new_guardian D "$G2" "d.$TS@example.com" true)")")"
  # a single-site SITE_ADMIN always has an active site: a different body siteId is 400 (B6 targetSiteOf), else 403
  pass_if "SITE_ADMIN creating in a site it does not manage -> refused (400 site mismatch / 403)" '{ [ "$c" = "400" ] && [ "$(jget errors.0.path)" = "siteId" ]; } || [ "$c" = "403" ]' "got $c $(jget code)"
  c="$(req GET "/students?page=1&pageSize=25&q=Smokef4" "" "$S1")"
  pass_if "list with x-site-id = its site -> both students" '[ "$c" = "200" ] && [ "$(jget total)" = "2" ]' "got $c total=$(jget total)"
  c="$(req GET "/students/$ST1_ID")"
  pass_if "record without x-site-id -> 200 with guardian contacts (staff)" '[ "$c" = "200" ] && [ "$(jget guardians.0.phone)" = "964123456" ]' "got $c"
  c="$(req GET "/students/not-a-uuid")"; pass_if "non-UUID id -> 400 (the UI never sends it)" '[ "$c" = "400" ]' "got $c"
  c="$(req PATCH "/students/$ST1_ID" '{"status":"SUSPENDED"}')"; pass_if "PATCH changed field only -> 200" '[ "$c" = "200" ] && [ "$(jget status)" = "SUSPENDED" ]' "got $c"
  c="$(req PATCH "/students/$ST1_ID" '{}')"; pass_if "empty PATCH -> 400 (why the UI skips unchanged edits)" '[ "$c" = "400" ]' "got $c"
  c="$(req PATCH "/students/$ST1_ID" '{"documentNumber":"1234567"}')"; pass_if "7-digit DNI -> 400 (form says: El DNI tiene 8 dígitos)" '[ "$c" = "400" ]' "got $c"
  c="$(req POST "/students/$ST1_ID/account")"; pass_if "account for a SUSPENDED student -> 409 STUDENT_NOT_ACTIVE (button disabled)" '[ "$c" = "409" ] && [ "$(jget code)" = "STUDENT_NOT_ACTIVE" ]' "got $c $(jget code)"
  req PATCH "/students/$ST1_ID" '{"status":"ACTIVE"}' >/dev/null
  c="$(req POST "/students/$ST1_ID/account")"; TPW="$(jget temporaryPassword)"
  pass_if "student account -> 201, login = document, one-time password, no-store" '[ "$c" = "201" ] && [ "$(jget account.username)" = "$(printf %s "$ST1" | tr A-Z a-z)" ] && [ ${#TPW} -ge 12 ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c $(jget account.username)"
  c="$(req POST "/students/$ST1_ID/account/reset-password")"; pass_if "reset student password -> 200 + no-store" '[ "$c" = "200" ] && [ -n "$(jget temporaryPassword)" ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c"
  c="$(req PATCH "/students/$ST1_ID/account" '{"status":"INACTIVE"}')"; pass_if "deactivate student account -> 200 INACTIVE" '[ "$c" = "200" ] && [ "$(jget status)" = "INACTIVE" ]' "got $c"
  c="$(req POST "/guardians/$G1_ID/account")"; pass_if "guardian account -> 201, login = email" '[ "$c" = "201" ] && [ "$(jget account.username)" = "rosa.$TS@example.com" ]' "got $c $(jget code)"

  c="$(put_photo "/students/$ST1_ID/photo" image/jpeg "$TMP/photo.jpg")"
  pass_if "photo without image consent -> 409 CONSENT_REQUIRED (button disabled)" '[ "$c" = "409" ] && [ "$(jget code)" = "CONSENT_REQUIRED" ]' "got $c $(jget code)"
  c="$(req PATCH "/guardians/$G1_ID" '{"imageConsent":true}')"; pass_if "record image consent (consents action) -> 200" '[ "$c" = "200" ] && [ -n "$(jget imageConsentAt)" ]' "got $c"
  c="$(put_photo "/students/$ST1_ID/photo" image/jpeg "$TMP/photo.jpg")"; pass_if "upload re-encoded JPEG as raw bytes -> 204" '[ "$c" = "204" ]' "got $c $(jget code)"
  c="$(req GET "/students/$ST1_ID/photo-url")"; URL="$(jget url)"
  pass_if "signed photo URL is same-origin in dev (local driver) + no-store" '[ "$c" = "200" ] && [[ $URL == "$ORIGIN/api/v1/storage/local/"* ]] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c $URL"
  c="$(curl -s -o "$TMP/dl.jpg" -w '%{http_code}' "$URL")"
  pass_if "the signed URL serves the exact bytes through the web proxy" '[ "$c" = "200" ] && cmp -s "$TMP/dl.jpg" "$TMP/photo.jpg"' "got $c"
  c="$(req PATCH "/guardians/$G1_ID" '{"imageConsent":false}')"; c2="$(req GET "/students/$ST1_ID")"
  pass_if "withdrawing the only image consent deletes the photo" '[ "$c$c2" = "200200" ] && [ "$(jget hasPhoto)" = "false" ]' "got $c $c2 $(jget hasPhoto)"

  c="$(req POST "/students/$ST1_ID/guardians" "$(new_guardian E "$G2" "e.$TS@example.com" false)")"
  G2_ID="$(sql "SELECT id FROM guardians WHERE document_number = :'d';" -v d="$G2")"
  pass_if "add a second (NEW) guardian from the record -> 201" '[ "$c" = "201" ] && [ -n "$G2_ID" ]' "got $c $(jget code)"
  c="$(req PATCH "/students/$ST1_ID/guardians/$G2_ID" '{"isPrimary":true}')"; pass_if "promote to primary -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req PATCH "/students/$ST1_ID/guardians/$G2_ID" '{"isPrimary":false}')"; pass_if "demote -> 400 (UI offers promote only)" '[ "$c" = "400" ]' "got $c"
  c="$(req DELETE "/students/$ST1_ID/guardians/$G2_ID")"; pass_if "remove a link -> 204" '[ "$c" = "204" ]' "got $c"
  c="$(req DELETE "/students/$ST1_ID/guardians/$G1_ID")"; pass_if "remove the last guardian -> 409 STUDENT_NEEDS_GUARDIAN (no menu item)" '[ "$c" = "409" ] && [ "$(jget code)" = "STUDENT_NEEDS_GUARDIAN" ]' "got $c $(jget code)"
  c="$(req GET "/guardians/$G1_ID")"; pass_if "guardian record lists both children" '[ "$c" = "200" ] && [[ "$(jget children)" == *"$ST1_ID"* ]] && [[ "$(jget children)" == *"$ST2_ID"* ]]' "got $c"
  c="$(req DELETE "/guardians/$G1_ID")"; pass_if "delete a guardian with children -> 409 GUARDIAN_HAS_STUDENTS (button disabled)" '[ "$c" = "409" ] && [ "$(jget code)" = "GUARDIAN_HAS_STUDENTS" ]' "got $c $(jget code)"
  c="$(req PATCH "/guardians/$G1_ID" '{"dataConsent":false}')"; pass_if "withdrawing the data consent -> 400 (only recorded)" '[ "$c" = "400" ]' "got $c"
  c="$(req GET "/guardians?page=1&pageSize=25&q=Smokef4" "" "$S1")"
  pass_if "guardian list by site -> only the guardian with a live child (the unlinked one is hidden)" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.id)" = "$G1_ID" ]' "got $c total=$(jget total)"
  c="$(req GET "/guardians/$G2_ID")"; pass_if "SITE_ADMIN opens the unlinked guardian -> 404 (no child in its sites)" '[ "$c" = "404" ]' "got $c"

  # ---- SYSTEM_ADMIN: other site, scope, delete/restore
  c="$(login "$U_SYS")"
  c="$(req POST /students "$(student_body "$ST3" "$S2" "$(new_guardian F "$UNKNOWN" "f.$TS@example.com" true)")")"; ST3_ID="$(jget id)"
  pass_if "SYSTEM_ADMIN creates a student in site 2 -> 201" '[ "$c" = "201" ] && [ -n "$ST3_ID" ]' "got $c $(jget code)"
  c="$(req DELETE "/students/$ST2_ID")"; c2="$(req GET "/students/$ST2_ID")"
  pass_if "delete student -> 204; SYSTEM still opens the record (deletedAt)" '[ "$c$c2" = "204200" ] && [ -n "$(jget deletedAt)" ]' "got $c $c2"
  c="$(login "$U_SITE")"
  c="$(req GET "/students/$ST3_ID")"; pass_if "SITE_ADMIN opens a record of another site -> 404 (shown as not found)" '[ "$c" = "404" ]' "got $c"
  c="$(req GET "/students/$ST2_ID")"; pass_if "SITE_ADMIN opens a deleted student -> 404" '[ "$c" = "404" ]' "got $c"
  c="$(req POST "/students/$ST2_ID/restore")"; pass_if "SITE_ADMIN restore -> refused (SYSTEM only)" '[ "$c" = "403" ] || [ "$c" = "404" ]' "got $c"
  c="$(login "$U_SYS")"; c="$(req POST "/students/$ST2_ID/restore")"; pass_if "SYSTEM_ADMIN restore -> 200" '[ "$c" = "200" ] && [ -z "$(jget deletedAt)" ]' "got $c"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
  sql "UPDATE students SET deleted_at = now() WHERE last_name LIKE 'Smokef4%';" >/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id IN (:'a', :'b');" -v a="$S1" -v b="$S2" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
  grep -qiE "error|exception" "$TMP/api.log" && { echo "--- api log (errors)"; grep -iE "error|exception" "$TMP/api.log" | tail -n 10; }
fi
rm -rf "$WEB/.next"   # that build proxies to :$API_PORT
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
S=$WEB/src
A="$S/app/(admin)/admin"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() (test helpers excluded)" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
store="$(grep -rl "sessionStorage" $S | grep -v '\.spec\.' | tr '\n' ' ')"
pass_if "sessionStorage only in lib/site/site-selection.ts (site id, no tokens)" '[ "$store" = "$S/lib/site/site-selection.ts " ]' "$store"
pass_if "no dangerouslySetInnerHTML / eval / new Function" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
sp="$(grep -rl "useSearchParams()" $S | grep -v "\.spec\." | sort | tr "\n" " ")"
pass_if "useSearchParams only on the reset page and the two records (inside Suspense)" '[ "$sp" = "$A/alumnos/ficha/student-record.tsx $A/apoderados/ficha/guardian-record.tsx $S/app/(auth)/restablecer-contrasena/reset-password-form.tsx " ] && grep -q "<Suspense" "$A/alumnos/ficha/page.tsx" && grep -q "<Suspense" "$A/apoderados/ficha/page.tsx"' "$sp"
pass_if "records read the id only through readRecordId (UUID check)" '[ "$(grep -c "readRecordId(useSearchParams())" "$A/alumnos/ficha/student-record.tsx" "$A/apoderados/ficha/guardian-record.tsx" | grep -c ":1$")" = "2" ]'
tp="$(grep -rl "temporaryPassword" $S | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "temporary password read only by the dialogs that show it once" '[ "$tp" = "$A/usuarios/user-action-dialogs.tsx $A/usuarios/user-form-dialog.tsx $S/components/people/account-panel.tsx " ]' "$tp"
pass_if "secret mutations drop their answer (gcTime: 0; users 2, family accounts 2)" '[ "$(grep -c "\.\.\.SECRET_RESULT" $S/lib/users/users-api.ts)" = "2" ] && [ "$(grep -c "\.\.\.SECRET_RESULT" $S/lib/people/accounts-api.ts)" = "2" ] && grep -q "gcTime: 0" $S/lib/people/accounts-api.ts'
pass_if "guardian lookup is a never-cached mutation" 'grep -q "useMutation" $S/lib/people/guardians-api.ts && grep -B2 -A4 "export function useGuardianLookup" $S/lib/people/guardians-api.ts | grep -q "gcTime: 0"'
pass_if "existing guardians are linked by document only (no guardianId in link payloads)" '! grep -n "guardianId" $S/lib/people/guardian-entry.ts $S/lib/people/student-form.ts $S/lib/people/link-form.ts'
pass_if "x-site-id only on the two people lists (records, mutations and create without it)" '[ "$(grep -c "siteId: siteId ?? undefined" $S/lib/people/students-api.ts)" = "1" ] && [ "$(grep -c "siteId: siteId ?? undefined" $S/lib/people/guardians-api.ts)" = "1" ] && ! grep -n "useActiveSite" $S/lib/people/accounts-api.ts $S/lib/sites/sites-api.ts $S/lib/users/users-api.ts'
pass_if "photo: only https/same-origin URLs rendered, no-referrer, re-encoded upload" 'grep -q "isSafePhotoUrl(photo.data.url, window.location.origin)" "$A/alumnos/ficha/student-photo.tsx" && grep -q "referrerPolicy=\"no-referrer\"" "$A/alumnos/ficha/student-photo.tsx" && grep -q "toBlob(resolve, '"'"'image/jpeg'"'"', quality)" $S/lib/people/photo.ts && [ "$(grep -rl "<img" $S | grep -v "\.spec\." | tr "\n" " ")" = "$A/alumnos/ficha/student-photo.tsx " ]'
pass_if "write controls gated with can() (students write, guardians manage)" 'grep -q "can(me.role, '"'"'students'"'"', '"'"'write'"'"')" "$A/alumnos/students-screen.tsx" && grep -q "can(me.role, '"'"'students'"'"', '"'"'write'"'"')" "$A/alumnos/ficha/student-record.tsx" && grep -q "can(me.role, '"'"'guardians'"'"', '"'"'manage'"'"')" "$A/apoderados/ficha/guardian-record.tsx"'
pass_if "search opens records only with API data (not demo)" 'grep -q "linkable={search.data.source === '"'"'api'"'"'}" "$A/smart-search.tsx"'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
pass_if "forms never use z.union for optional inputs (Spanish errors via emptyOr)" '! grep -rn "z.union(\[" $S/lib/validation $S/lib/sites $S/lib/users $S/lib/people'
pass_if "changes only in apps/web, docs, turbo.json and scripts/verify-f4.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "^(apps/web/|docs/|turbo\.json$|scripts/verify-f4\.sh$|verify-f4\.log$|apply-f4\.sh$|lefthook\.yml$)")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE '^(apps/web/|docs/|turbo\.json$|scripts/verify-f4\.sh$|verify-f4\.log$|apply-f4\.sh$|lefthook\.yml$)' | tr '\n' ' ')"
pass_if "API, shared, database, workspace and lockfile untouched (no new deps)" 'git diff --quiet HEAD -- apps/api packages pnpm-workspace.yaml package.json biome.json pnpm-lock.yaml apps/web/package.json'
pass_if "turbo.json: only PHOTO_STORAGE_ORIGIN added (build, typecheck, dev)" '[ "$(git diff HEAD -- turbo.json | grep -E "^[+-] " | grep -vc PHOTO_STORAGE_ORIGIN)" = "3" ] && [ "$(git diff HEAD -- turbo.json | grep -c "^+.*PHOTO_STORAGE_ORIGIN")" = "3" ]'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
