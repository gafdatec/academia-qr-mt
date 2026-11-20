#!/usr/bin/env bash
# =============================================================================
# F3 verification (screens /admin/locales and /admin/usuarios on the B5 API, map embed CSP,
# one-time temporary passwords, F2 audit negative tests), run by the HUMAN from the repo root:
#   bash scripts/verify-f3.sh 2>&1 | tee verify-f3.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="5 6" bash scripts/verify-f3.sh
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
section "2. F3 FILES"
S=$WEB/src
A="$S/app/(admin)/admin"
for f in "$A/locales/page.tsx" "$A/locales/sites-screen.tsx" "$A/locales/sites-screen.spec.tsx" "$A/locales/site-card.tsx" \
         "$A/locales/site-details-dialog.tsx" "$A/locales/site-map.tsx" "$A/locales/site-form-dialog.tsx" "$A/locales/site-form-fields.tsx" \
         "$A/locales/site-status-badges.tsx" "$A/usuarios/page.tsx" "$A/usuarios/users-screen.tsx" "$A/usuarios/users-screen.spec.tsx" \
         "$A/usuarios/user-row.tsx" "$A/usuarios/user-badges.tsx" "$A/usuarios/user-form-dialog.tsx" "$A/usuarios/user-form-fields.tsx" \
         "$A/usuarios/family-status-dialog.tsx" "$A/usuarios/user-action-dialogs.tsx" \
         $S/lib/sites/sites-api.ts $S/lib/sites/site-form.ts $S/lib/sites/site-form.spec.ts $S/lib/sites/maps.ts $S/lib/sites/maps.spec.ts \
         $S/lib/users/users-api.ts $S/lib/users/user-form.ts $S/lib/users/user-form.spec.ts $S/lib/admin-lists.spec.ts \
         $S/lib/validation/fields.ts $S/lib/forms/api-field-errors.ts $S/lib/forms/api-field-errors.spec.ts \
         $S/lib/site/site-forbidden.spec.tsx $S/test/fake-api.ts $S/test/fixtures.ts \
         $S/components/ui/dialog.tsx $S/components/ui/select.tsx $S/components/ui/checkbox.tsx $S/components/confirm-dialog.tsx \
         $S/components/temporary-password-dialog.tsx $S/components/pagination.tsx $S/components/filter-chips.tsx \
         docs/modules/f3-sites-users.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.4 (F3 changes, older notes kept)" 'grep -q "Versión 2.4" docs/ARQUITECTURA.md && grep -q "Cambios v2.4 (F3)" docs/ARQUITECTURA.md && grep -q "Cambios v2.3 (F2)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en F3" docs/ARQUITECTURA.md'
pass_if "F2 module doc synced with the project copy (commit da58ccc, CI run)" 'grep -q "Commit \`da58ccc\`" docs/modules/f2-admin-shell.md && grep -q "42678003239" docs/modules/f2-admin-shell.md'
pass_if "F3 module doc IN REVIEW" 'grep -q "Status: IN REVIEW" docs/modules/f3-sites-users.md'
pass_if "sidebar: Locales and Usuarios no longer Pronto" '! grep -q "pendingTask: '"'"'F3'"'"'" $S/lib/navigation/admin-nav.ts'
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
if vitest_ok "$TMP/out" 185; then SUMMARY+=("PASS  web tests all passed, >= 185 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 185, all passed)"); fi
for f in sites-screen.spec.tsx users-screen.spec.tsx site-form.spec.ts user-form.spec.ts maps.spec.ts admin-lists.spec.ts \
         api-field-errors.spec.ts site-forbidden.spec.tsx smart-search.spec.tsx routes.spec.ts admin-nav.spec.ts admin-shell.spec.tsx; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
pass_if "F2 audit carry-overs tested: <script> as text, SITE_FORBIDDEN fallback, double encoding" 'grep -q "<script>alert(1)</script>" "$WEB/src/app/(admin)/admin/smart-search.spec.tsx" && grep -q "Todos los locales" $WEB/src/lib/site/site-forbidden.spec.tsx && grep -q "%252F%252Fevil.com" $WEB/src/lib/auth/routes.spec.ts'
fi

if want 4; then
section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
fi

if want 5; then
section "5. RUNTIME SMOKE (built API :$API_PORT on the TEST db, web :$WEB_PORT proxying /api)"
if [ -n "${VERIFY_PSQL_URL:-}" ]; then   # Claude's sandbox has no docker: plain psql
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
U_SYS="smokef3.sys.$TS@example.com"; U_SITE="smokef3.site.$TS@example.com"; U_NEW="smokef3.new.$TS@example.com"
L="$(printf '%s' "$TS" | tail -c 4 | tr '0-9' 'A-J')"          # site codes must match ^[A-Z]{2,5}-[0-9]{2,3}$
req() {  # req <METHOD> <path> [json] [x-site-id] -> status; body $TMP/res.json, headers $TMP/res.h, cookies $TMP/jar
  local args=(-s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $ORIGIN")
  [ -n "${3:-}" ] && args+=(-H "$J" -d "$3")
  [ -n "${4:-}" ] && args+=(-H "x-site-id: $4")
  curl "${args[@]}" "$BASE$2"
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }
login() { : >"$TMP/jar"; req POST /auth/login "{\"username\":\"$1\",\"password\":\"$PW\"}"; }

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F3 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="F${L}-01")"
  ID_SYS="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SYSTEM_ADMIN', 'ACTIVE', 'Smoke', 'Efe Tres', false, now()) RETURNING id;" -v u="$U_SYS" -v h="$HASH")"
  ID_SITE="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SITE_ADMIN', 'ACTIVE', 'Smoke', 'Local', false, now()) RETURNING id;" -v u="$U_SITE" -v h="$HASH")"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: a temp site, a SYSTEM_ADMIN and a SITE_ADMIN of that site inserted (test db)" '[ -n "$S1" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 18 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: /admin/locales and /admin/usuarios prerendered static" 'grep -qE "○ /admin/locales$" "$TMP/webbuild.log" && grep -qE "○ /admin/usuarios$" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the F3 screens (Spanish)" 'grep -rlq "Nuevo local" $chunks && grep -rlq "Tomar coordenadas" $chunks && grep -rlq "Listo, ya la entregué" $chunks && grep -rlq "Solo el administrador del sistema gestiona los usuarios" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- Pages: static shells (no data), CSP allows only the OSM embed as frame
  ok=1; for p in /admin/locales /admin/usuarios; do c="$(page $p)"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html" && ! grep -q "Smoke F3" "$TMP/page.html"; } || ok=0; done
  pass_if "pages /admin/locales and /admin/usuarios: 200 static shells (gate placeholder, no data)" '[ "$ok" = "1" ]'
  csp="$(grep -i '^content-security-policy:' "$TMP/page.h" | tr -d '\r')"
  pass_if "CSP: frame-src only https://www.openstreetmap.org; frame-ancestors/object-src none; no unsafe-eval" '[[ $csp == *"frame-src https://www.openstreetmap.org;"* ]] && [ "$(grep -o "frame-src" <<<"$csp" | wc -l)" = "1" ] && [[ $csp == *"frame-ancestors '"'"'none'"'"'"* ]] && [[ $csp == *"object-src '"'"'none'"'"'"* ]] && [[ $csp != *unsafe-eval* ]]' "$csp"
  pass_if "Permissions-Policy still blocks geolocation" 'grep -i "^permissions-policy:" "$TMP/page.h" | grep -q "geolocation=()"'

  # ---- SYSTEM_ADMIN: the payloads the screens send (B5 contract)
  c="$(login "$U_SYS")"; pass_if "login SYSTEM_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  NEWCODE="G${L}-02"
  c="$(req POST /sites "{\"code\":\"$NEWCODE\",\"name\":\"Smoke F3 Nuevo\",\"address\":\"Jr. Real 456\",\"district\":\"Miraflores\",\"reference\":null,\"province\":\"Lima\",\"department\":\"Lima\",\"latitude\":-12.0651,\"longitude\":-75.2049,\"mapsUrl\":\"https://www.google.com/maps/@-12.0651,-75.2049,17z\",\"phone\":\"964123456\",\"email\":null,\"checkInOpensMinutesBefore\":30,\"lateToleranceMinutes\":15,\"paymentGraceDays\":0,\"dueSoonReminderDays\":3,\"sendAttendanceEmails\":true}")"
  S2="$(jget id)"; pass_if "create site with the form payload -> 201" '[ "$c" = "201" ] && [ -n "$S2" ]' "got $c $(jget code)"
  c="$(req GET /me)"; pass_if "/me lists the new site (selector refresh after create)" '[ "$c" = "200" ] && [[ "$(jget sites)" == *"$S2"* ]]' "got $c"
  c="$(req PATCH "/sites/$S2" '{"name":"Smoke F3 Editado"}')"; pass_if "PATCH with the changed field only -> 200" '[ "$c" = "200" ] && [ "$(jget name)" = "Smoke F3 Editado" ]' "got $c"
  c="$(req PATCH "/sites/$S2" '{}')"; pass_if "empty PATCH -> 400 (why the UI skips unchanged edits)" '[ "$c" = "400" ]' "got $c"
  c="$(req PATCH "/sites/$S2" '{"latitude":-12.07}')"; pass_if "one coordinate alone -> 400 (the UI always sends both)" '[ "$c" = "400" ]' "got $c"
  c="$(req PATCH "/sites/$S2" '{"mapsUrl":"javascript:alert(1)"}')"; pass_if "javascript: maps link -> 400" '[ "$c" = "400" ]' "got $c"
  c="$(req POST /sites "{\"code\":\"$NEWCODE\",\"name\":\"Dup\",\"address\":\"Jr. Real 456\",\"district\":\"Miraflores\"}")"
  pass_if "duplicate code -> 409 SITE_CODE_TAKEN (shown on the code field)" '[ "$c" = "409" ] && [ "$(jget code)" = "SITE_CODE_TAKEN" ]' "got $c $(jget code)"
  c="$(req POST /users "{\"email\":\"$U_NEW\",\"firstName\":\"Smoke\",\"lastName\":\"Nuevo\",\"phone\":null,\"role\":\"SITE_ADMIN\",\"siteIds\":[\"$S1\",\"$S2\"]}")"
  ID_NEW="$(jget user.id)"; TEMPPW="$(jget temporaryPassword)"
  pass_if "create SITE_ADMIN with the form payload -> 201 + 16-char temporary password + no-store" '[ "$c" = "201" ] && [ ${#TEMPPW} -eq 16 ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c ${#TEMPPW}"
  c="$(req PATCH "/users/$ID_NEW" '{"role":"GENERAL_ADMIN"}')"
  pass_if "role change away from SITE_ADMIN without siteIds -> 200 and sites [] (UI contract)" '[ "$c" = "200" ] && [ "$(jget sites)" = "[]" ]' "got $c $(jget sites)"
  c="$(req PATCH "/users/$ID_NEW" "{\"role\":\"SITE_ADMIN\",\"siteIds\":[\"$S1\"]}")"
  pass_if "back to SITE_ADMIN with its sites -> 200" '[ "$c" = "200" ] && [[ "$(jget sites)" == *"$S1"* ]]' "got $c"
  c="$(req POST "/users/$ID_NEW/reset-password")"; pass_if "reset-password -> 200 + no-store" '[ "$c" = "200" ] && [ -n "$(jget temporaryPassword)" ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c"
  c="$(req PATCH "/users/$ID_SYS" '{"role":"GENERAL_ADMIN"}')"; pass_if "own role change -> 409 CANNOT_MODIFY_SELF (UI hides it)" '[ "$c" = "409" ] && [ "$(jget code)" = "CANNOT_MODIFY_SELF" ]' "got $c $(jget code)"
  c="$(req PATCH "/users/$ID_SYS" '{"firstName":"Smokey"}')"; pass_if "own name change -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req DELETE "/users/$ID_NEW")"; c2="$(req POST "/users/$ID_NEW/restore")"; pass_if "delete user -> 204, restore -> 200" '[ "$c$c2" = "204200" ]' "got $c $c2"
  c="$(req DELETE "/sites/$S2")"; c2="$(req GET /me)"; pass_if "delete site -> 204 and /me drops it" '[ "$c" = "204" ] && [ "$c2" = "200" ] && [[ "$(jget sites)" != *"$S2"* ]]' "got $c $c2"
  c="$(req POST "/sites/$S2/restore")"; pass_if "restore site -> 200 INACTIVE" '[ "$c" = "200" ] && [ "$(jget status)" = "INACTIVE" ]' "got $c $(jget status)"

  # ---- SITE_ADMIN: read-only screen, only its site; no users
  c="$(login "$U_SITE")"; c2="$(req GET "/sites?page=1&pageSize=25")"
  pass_if "SITE_ADMIN GET /sites -> only its site" '[ "$c$c2" = "200200" ] && [ "$(jget total)" = "1" ] && [[ "$(jget items)" == *"$S1"* ]]' "got $c $c2 total=$(jget total)"
  c="$(req POST /sites '{"code":"ZZZ-99","name":"No","address":"Jr. Real 456","district":"Miraflores"}')"; pass_if "SITE_ADMIN POST /sites -> 403 (no button in the UI)" '[ "$c" = "403" ]' "got $c"
  c="$(req GET "/users?page=1&pageSize=25")"; pass_if "SITE_ADMIN GET /users -> 403 (screen shows Sin acceso)" '[ "$c" = "403" ]' "got $c"
  c="$(req POST /auth/logout)"; pass_if "logout -> 204" '[ "$c" = "204" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null; pkill -f "next-server" -P "$WEB_PID" 2>/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id IN (:'a', :'b');" -v a="$S1" -v b="${S2:-$S1}" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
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
pass_if "useSearchParams only on the reset page (static HTML elsewhere)" '[ "$(grep -rl "useSearchParams()" $S | grep -v "\.spec\." | tr "\n" " ")" = "$S/app/(auth)/restablecer-contrasena/reset-password-form.tsx " ]'
tp="$(grep -rl "temporaryPassword" $S | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "temporary password read only by the two dialogs that show it once" '[ "$tp" = "$A/usuarios/user-action-dialogs.tsx $A/usuarios/user-form-dialog.tsx " ]' "$tp"
pass_if "secret mutations drop their answer (gcTime: 0 on create and reset-password)" '[ "$(grep -c "\.\.\.SECRET_RESULT" $S/lib/users/users-api.ts)" = "2" ] && grep -q "gcTime: 0" $S/lib/users/users-api.ts'
pass_if "sites/users requests never send x-site-id (admin data)" '! grep -nE "siteId: *(siteId|activeSite)" $S/lib/sites/sites-api.ts $S/lib/users/users-api.ts && ! grep -n "useActiveSite" $S/lib/sites/sites-api.ts $S/lib/users/users-api.ts'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
pass_if "map iframe: sandboxed, no-referrer, src from osmEmbedUrl only" 'grep -q "sandbox=\"allow-scripts allow-same-origin\"" "$A/locales/site-map.tsx" && grep -q "referrerPolicy=\"no-referrer\"" "$A/locales/site-map.tsx" && grep -q "src={osmEmbedUrl(coordinates)}" "$A/locales/site-map.tsx" && [ "$(grep -rl "<iframe" $S | tr "\n" " ")" = "$A/locales/site-map.tsx " ]'
pass_if "stored mapsUrl rendered only after isAllowedMapsUrl" 'grep -q "isAllowedMapsUrl(mapsUrl) ? mapsUrl : null" "$A/locales/site-map.tsx"'
pass_if "users screen gated with can(role, users, read) before any query" 'grep -q "can(me.role, '"'"'users'"'"', '"'"'read'"'"')" "$A/usuarios/users-screen.tsx"'
pass_if "write buttons gated with can(role, sites, write)" 'grep -q "can(me.role, '"'"'sites'"'"', '"'"'write'"'"')" "$A/locales/sites-screen.tsx"'
pass_if "site changes refresh /me (site selector)" 'grep -q "queryKey: queryKeys.me" $S/lib/sites/sites-api.ts'
pass_if "forms never use z.union for optional inputs (Spanish errors via emptyOr)" '! grep -n "z.union(\[" $S/lib/validation/fields.ts $S/lib/sites/site-form.ts $S/lib/users/user-form.ts'
pass_if "changes only in apps/web, docs and scripts/verify-f3.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "^(apps/web/|docs/|scripts/verify-f3\.sh$|verify-f3\.log$|apply-f3\.sh$|lefthook\.yml$)")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE '^(apps/web/|docs/|scripts/verify-f3\.sh$|verify-f3\.log$|apply-f3\.sh$|lefthook\.yml$)' | tr '\n' ' ')"
pass_if "API, shared, database, workspace config and lockfile untouched (no new deps)" 'git diff --quiet HEAD -- apps/api packages pnpm-workspace.yaml package.json turbo.json biome.json pnpm-lock.yaml apps/web/package.json'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
