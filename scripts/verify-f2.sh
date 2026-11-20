#!/usr/bin/env bash
# =============================================================================
# F2 verification (admin shell: role sidebar, site selector / x-site-id, notifications,
# dashboard + smart search on demo data, ?next= homoglyphs), run by the HUMAN from the repo root:
#   bash scripts/verify-f2.sh 2>&1 | tee verify-f2.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="5 6" bash scripts/verify-f2.sh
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
section "2. F2 FILES"
S=$WEB/src
A="$S/app/(admin)/admin"
for f in $S/components/shell/admin-shell.tsx $S/components/shell/admin-shell.spec.tsx $S/components/shell/sidebar-nav.tsx \
         $S/components/shell/mobile-nav.tsx $S/components/shell/site-selector.tsx $S/components/shell/notifications-bell.tsx \
         $S/components/shell/user-menu.tsx $S/components/notifications/notification-row.tsx $S/components/demo-data-notice.tsx \
         $S/components/highlight.tsx $S/components/ui/badge.tsx \
         $S/lib/navigation/admin-nav.ts $S/lib/navigation/admin-nav.spec.ts $S/lib/site/site-selection.ts \
         $S/lib/site/site-selection.spec.ts $S/lib/site/site-context.tsx $S/lib/search/text-match.ts $S/lib/search/text-match.spec.ts \
         $S/lib/search/types.ts $S/lib/search/search-api.ts $S/lib/dashboard/types.ts $S/lib/dashboard/dashboard-api.ts \
         $S/lib/notifications/types.ts $S/lib/notifications/notifications-api.ts $S/lib/mocks/README.md \
         $S/lib/mocks/demo-data.spec.ts $S/lib/format.ts $S/lib/format.spec.ts \
         "$A/dashboard.tsx" "$A/smart-search.tsx" "$A/smart-search.spec.tsx" "$A/kpi-tiles.tsx" "$A/attendance-week-chart.tsx" \
         "$A/overdue-list.tsx" "$A/notificaciones/page.tsx" "$A/notificaciones/notifications-screen.tsx" \
         docs/modules/f2-admin-shell.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "F1 placeholder admin-home.tsx removed" '[ ! -f "$A/admin-home.tsx" ]'
pass_if "ARQUITECTURA bumped to v2.3 (F2 changes, older notes kept)" 'grep -q "Versión 2.3" docs/ARQUITECTURA.md && grep -q "Cambios v2.3 (F2)" docs/ARQUITECTURA.md && grep -q "Cambios v2.2 (F1)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en F2" docs/ARQUITECTURA.md'
pass_if "F1 module doc marked CLOSED (carry-over from F1)" 'grep -q "Status: CLOSED (2026-11-09)" docs/modules/f1-web-foundation.md && ! grep -q "IN REVIEW" docs/modules/f1-web-foundation.md'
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
if vitest_ok "$TMP/out" 99; then SUMMARY+=("PASS  web tests all passed, >= 99 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 99, all passed)"); fi
for f in admin-nav.spec.ts site-selection.spec.ts text-match.spec.ts demo-data.spec.ts format.spec.ts \
         admin-shell.spec.tsx smart-search.spec.tsx routes.spec.ts client.spec.ts login-form.spec.tsx; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
pass_if "homoglyph tests for ?next= ran (U+FF0F, U+2215…)" 'grep -q "uFF0F" $WEB/src/lib/auth/routes.spec.ts && grep -q "u2215" $WEB/src/lib/auth/routes.spec.ts'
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
U_SYS="smokef2.sys.$TS@example.com"; U_SITE="smokef2.site.$TS@example.com"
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
  S1="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F2 Uno', 'Av. Prueba 1', 'Lima', now()) RETURNING id;" -v c="F${L}-01")"
  S2="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke F2 Dos', 'Av. Prueba 2', 'San Borja', now()) RETURNING id;" -v c="F${L}-02")"
  ID_SYS="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SYSTEM_ADMIN', 'ACTIVE', 'Smoke', 'Efe Dos', false, now()) RETURNING id;" -v u="$U_SYS" -v h="$HASH")"
  ID_SITE="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SITE_ADMIN', 'ACTIVE', 'Smoke', 'Local', false, now()) RETURNING id;" -v u="$U_SITE" -v h="$HASH")"
  [ -n "$ID_SITE" ] && [ -n "$S1" ] && sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$ID_SITE" -v s="$S1"
  pass_if "smoke: 2 temp sites, a SYSTEM_ADMIN and a SITE_ADMIN of site 1 inserted (test db)" '[ -n "$S1" ] && [ -n "$S2" ] && [ -n "$ID_SYS" ] && [ -n "$ID_SITE" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 16 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  pass_if "build: /admin and /admin/notificaciones prerendered static" 'grep -qE "○ /admin$" "$TMP/webbuild.log" && grep -qE "○ /admin/notificaciones$" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the shell, search and demo notice (Spanish)" 'grep -rlq "Búsqueda inteligente" $chunks && grep -rlq "Saltar al contenido" $chunks && grep -rlq "Datos de ejemplo" $chunks && grep -rlq "Todos los locales" $chunks'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- Pages: static shells (no data), security headers kept
  ok=1; for p in /admin /admin/notificaciones; do c="$(page $p)"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html" && ! grep -q "Smoke F2" "$TMP/page.html"; } || ok=0; done
  pass_if "pages /admin and /admin/notificaciones: 200 static shells (gate placeholder, no data)" '[ "$ok" = "1" ]'
  csp="$(grep -i '^content-security-policy:' "$TMP/page.h" | tr -d '\r')"
  pass_if "headers: CSP kept (frame-ancestors none, object-src none, no unsafe-eval in prod)" '[[ $csp == *"frame-ancestors '"'"'none'"'"'"* ]] && [[ $csp == *"object-src '"'"'none'"'"'"* ]] && [[ $csp != *unsafe-eval* ]]' "$csp"
  c="$(page /admin/escaner)"; pass_if "future sections are not routes yet (/admin/escaner -> 404)" '[ "$c" = "404" ]' "got $c"

  # ---- Site selector contract (x-site-id) as SYSTEM_ADMIN
  c="$(login "$U_SYS")"; pass_if "login SYSTEM_ADMIN via the web -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req GET /me)"; sites="$(jget sites)"
  pass_if "/me lists both smoke sites for SYSTEM_ADMIN (options of the selector)" '[ "$c" = "200" ] && [[ $sites == *"$S1"* ]] && [[ $sites == *"$S2"* ]]' "got $c"
  c="$(req GET /sites)"; pass_if "all sites (no x-site-id) -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req GET /students "" "$S2")"; pass_if "x-site-id of an existing site -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req GET /students "" "$(node -e 'process.stdout.write(crypto.randomUUID())')")"
  pass_if "x-site-id of an unknown site -> 403 SITE_FORBIDDEN (web refreshes /me)" '[ "$c" = "403" ] && [ "$(jget code)" = "SITE_FORBIDDEN" ]' "got $c $(jget code)"
  c="$(req GET /students "" "forged")"; pass_if "malformed x-site-id -> 400 VALIDATION_FAILED" '[ "$c" = "400" ] && [ "$(jget code)" = "VALIDATION_FAILED" ]' "got $c $(jget code)"

  # ---- SITE_ADMIN of one site: fixed site, other site forbidden, menu entries match the API
  c="$(login "$U_SITE")"; c2="$(req GET /me)"
  pass_if "SITE_ADMIN /me has exactly its site (selector shows a fixed label)" '[ "$c$c2" = "200200" ] && [ "$(jget sites)" = "[{\"id\":\"$S1\",\"code\":\"F${L}-01\",\"name\":\"Smoke F2 Uno\"}]" ]' "got $c $c2 $(jget sites)"
  c="$(req GET /students "" "$S1")"; pass_if "SITE_ADMIN with its own x-site-id -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req GET /students "" "$S2")"; pass_if "SITE_ADMIN with another site's x-site-id -> 403 SITE_FORBIDDEN" '[ "$c" = "403" ] && [ "$(jget code)" = "SITE_FORBIDDEN" ]' "got $c $(jget code)"
  c="$(req GET /users)"; pass_if "SITE_ADMIN: Usuarios hidden in the sidebar and GET /users -> 403" '[ "$c" = "403" ]' "got $c"
  c="$(req GET /audit-logs)"; pass_if "SITE_ADMIN: Auditoría hidden in the sidebar and GET /audit-logs -> 403" '[ "$c" = "403" ]' "got $c"
  c="$(req POST /auth/logout)"; c2="$(req GET /me)"; pass_if "logout -> 204, then /me -> 401" '[ "$c$c2" = "204401" ]' "got $c $c2"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null; pkill -f "next-server" -P "$WEB_PID" 2>/dev/null
  sql "UPDATE sites SET deleted_at = now(), status = 'INACTIVE' WHERE id IN (:'a', :'b');" -v a="$S1" -v b="$S2" >/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi
rm -rf "$WEB/.next"   # that build proxies to :$API_PORT
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
S=$WEB/src
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch()" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no localStorage / document.cookie anywhere" '! grep -rnE "localStorage|document\.cookie" $S'
store="$(grep -rl "sessionStorage" $S | grep -v '\.spec\.' | tr '\n' ' ')"
pass_if "sessionStorage only in lib/site/site-selection.ts (site id, no tokens)" '[ "$store" = "$S/lib/site/site-selection.ts " ]' "$store"
pass_if "no dangerouslySetInnerHTML / eval / new Function" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(" $S'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
pass_if "useSearchParams only on the reset page (static HTML elsewhere)" '[ "$(grep -rl "useSearchParams()" $S | grep -v "\.spec\." | tr "\n" " ")" = "$S/app/(auth)/restablecer-contrasena/reset-password-form.tsx " ]'
importers="$(grep -rlE "from '(\.\./mocks|@/lib/mocks)/" $S | grep -v '\.spec\.' | grep -v "^$S/lib/mocks/" | sort | tr '\n' ' ')"
pass_if "demo data imported only by lib/{search,dashboard,notifications}/*-api.ts" '[ "$importers" = "$S/lib/dashboard/dashboard-api.ts $S/lib/notifications/notifications-api.ts $S/lib/search/search-api.ts " ]' "$importers"
pass_if "every demo answer is labeled source: 'demo' and the UI shows the notice" '[ "$(grep -l "source: '"'"'demo'"'"'" $S/lib/mocks/demo-*.ts | wc -l)" = "3" ] && grep -q "DemoDataNotice" "$S/app/(admin)/admin/dashboard.tsx" && grep -q "DemoDataNotice" "$S/app/(admin)/admin/notificaciones/notifications-screen.tsx"'
pass_if "sidebar filtered with can() from @alq/shared (same matrix as the API)" 'grep -q "can(role, item.permission.resource, item.permission.action)" $S/lib/navigation/admin-nav.ts && grep -q "from '"'"'@alq/shared'"'"'" $S/lib/navigation/admin-nav.ts'
pass_if "site selection re-validated against /me (resolveSiteSelection)" 'grep -q "resolveSiteSelection(me, wanted)" $S/lib/site/site-context.tsx'
pass_if "site-scoped query keys include the site" 'grep -qE "dashboard: \(siteId" $S/lib/query-keys.ts && grep -qE "search: \(siteId" $S/lib/query-keys.ts && grep -qE "summary: \(siteId" $S/lib/query-keys.ts'
pass_if "SITE_FORBIDDEN refreshes /me; logout clears the stored site" 'grep -q "SITE_FORBIDDEN" $S/lib/query-client.ts && grep -q "clearStoredSites()" $S/lib/auth/session.ts'
pass_if "?next= rejects every non-ASCII code point" 'grep -q "code >= 0x7f" $S/lib/auth/routes.ts'
pass_if "search highlights with <mark> from highlightSegments (no HTML strings)" 'grep -q "highlightSegments(text, query)" $S/components/highlight.tsx'
pass_if "changes only in apps/web, docs and scripts/verify-f2.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "^(apps/web/|docs/|scripts/verify-f2\.sh$|verify-f2\.log$|lefthook\.yml$)")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE '^(apps/web/|docs/|scripts/verify-f2\.sh$|verify-f2\.log$|lefthook\.yml$)' | tr '\n' ' ')"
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
