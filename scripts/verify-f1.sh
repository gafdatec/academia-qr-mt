#!/usr/bin/env bash
# =============================================================================
# F1 verification (web foundation: theme, api-client, TanStack Query, auth screens, gates),
# run by the HUMAN from the repo root:
#   bash scripts/verify-f1.sh 2>&1 | tee verify-f1.log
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
# Sections to run (default all). Example: VERIFY_SECTIONS="5 6" bash scripts/verify-f1.sh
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
section "2. F1 FILES"
S=$WEB/src
for f in $S/lib/api/client.ts $S/lib/api/errors.ts $S/lib/api/client.spec.ts $S/lib/auth/routes.ts \
         $S/lib/auth/routes.spec.ts $S/lib/auth/session.ts $S/lib/auth/auth-gate.tsx $S/lib/auth/auth-gate.spec.ts \
         $S/lib/auth/session-context.tsx $S/lib/validation/auth-forms.ts $S/lib/validation/auth-forms.spec.ts \
         $S/lib/query-client.ts $S/lib/query-keys.ts $S/lib/browser.ts $S/app/providers.tsx \
         "$S/app/(auth)/layout.tsx" "$S/app/(auth)/ingresar/login-form.tsx" "$S/app/(auth)/ingresar/login-form.spec.tsx" \
         "$S/app/(auth)/olvide-contrasena/forgot-password-form.tsx" "$S/app/(auth)/restablecer-contrasena/reset-password-form.tsx" \
         "$S/app/(auth)/cambiar-contrasena/change-password-form.tsx" "$S/app/(admin)/admin/layout.tsx" "$S/app/(portal)/portal/layout.tsx" \
         $S/components/ui/button.tsx $S/components/ui/form-field.tsx $S/components/ui/password-input.tsx \
         $WEB/vitest.config.ts docs/modules/f1-web-foundation.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "old placeholder removed (components/api-status.tsx)" '[ ! -f $S/components/api-status.tsx ]'
pass_if "ARQUITECTURA bumped to v2.2 (F1 changes, older notes kept)" 'grep -q "Versión 2.2" docs/ARQUITECTURA.md && grep -q "Cambios v2.2 (F1)" docs/ARQUITECTURA.md && grep -q "Cambios v2.1 (B9)" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Implementado en F1" docs/ARQUITECTURA.md'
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
if vitest_ok "$TMP/out" 51; then SUMMARY+=("PASS  web tests all passed, >= 51 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 51, all passed)"); fi
for f in client.spec.ts routes.spec.ts auth-gate.spec.ts auth-forms.spec.ts login-form.spec.tsx; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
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
TEMP_PW="Tmp-${TS}-Pw9x"; NEW_PW="Nueva-${TS}-Clave"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$TEMP_PW" 2>"$TMP/hash.err")"
U="smokef1.$TS@example.com"
req() {  # req <METHOD> <path> [json] [origin] -> status; body $TMP/res.json, headers $TMP/res.h, cookies $TMP/jar
  local o="${4:-$ORIGIN}"
  if [ -n "${3:-}" ]; then
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "$J" -H "Origin: $o" -d "$3" "$BASE$2"
  else
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -c "$TMP/jar" -X "$1" -H "Origin: $o" "$BASE$2"
  fi
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
page() { curl -s -D "$TMP/page.h" -o "$TMP/page.html" -w '%{http_code}' "$ORIGIN$1"; }

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" || curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $API_PORT or $WEB_PORT already in use"; SUMMARY+=("FAIL  port $API_PORT/$WEB_PORT busy")
else
  UID_="$(sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SYSTEM_ADMIN', 'ACTIVE', 'Smoke', 'Efe Uno', true, now()) RETURNING id;" -v u="$U" -v h="$HASH")"
  pass_if "smoke: temp SYSTEM_ADMIN with mustChangePassword inserted (test db)" '[ -n "$UID_" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$API_PORT NODE_ENV=development LOG_LEVEL=warn APP_URL="$ORIGIN" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 14 "$TMP/webbuild.log"; record "web production build (proxy -> :$API_PORT)" "$wb"
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health" && break; sleep 0.5; done

  # ---- Pages: prerendered shells, security headers
  c="$(page /ingresar)"
  pass_if "page /ingresar: 200, form in the static HTML" '[ "$c" = "200" ] && grep -q "Ingresa a tu cuenta" "$TMP/page.html" && grep -q "current-password" "$TMP/page.html"' "got $c"
  csp="$(grep -i '^content-security-policy:' "$TMP/page.h" | tr -d '\r')"
  pass_if "headers: CSP (frame-ancestors none, object-src none, no unsafe-eval in prod)" '[[ $csp == *"frame-ancestors '"'"'none'"'"'"* ]] && [[ $csp == *"object-src '"'"'none'"'"'"* ]] && [[ $csp != *unsafe-eval* ]]' "$csp"
  pass_if "headers: X-Frame-Options DENY, nosniff, no X-Powered-By" 'grep -qi "^x-frame-options: DENY" "$TMP/page.h" && grep -qi "^x-content-type-options: nosniff" "$TMP/page.h" && ! grep -qi "^x-powered-by" "$TMP/page.h"'
  c="$(page /olvide-contrasena)"; pass_if "page /olvide-contrasena: 200" '[ "$c" = "200" ] && grep -q "Recupera tu contraseña" "$TMP/page.html"' "got $c"
  c="$(page /restablecer-contrasena)"; pass_if "page /restablecer-contrasena: 200 with referrer no-referrer" '[ "$c" = "200" ] && grep -q "name=\"referrer\" content=\"no-referrer\"" "$TMP/page.html"' "got $c"
  ok=1; for p in /admin /portal /cambiar-contrasena; do c="$(page $p)"; { [ "$c" = "200" ] && grep -q "Cargando tu sesión" "$TMP/page.html"; } || ok=0; done
  pass_if "pages /admin /portal /cambiar-contrasena: 200 static shells (gate placeholder only)" '[ "$ok" = "1" ]'
  c="$(page /no-existe)"; pass_if "unknown page: 404 in Spanish" '[ "$c" = "404" ] && grep -q "Esta página no existe" "$TMP/page.html"' "got $c"

  # ---- API through the web rewrite (same origin)
  c="$(req GET /health)"; pass_if "proxy: GET /api/v1/health via the web -> 200" '[ "$c" = "200" ]' "got $c"
  c="$(req POST /auth/login "{\"username\":\"$U\",\"password\":\"$TEMP_PW\"}" "https://evil.example")"
  pass_if "proxy keeps Origin: login from a foreign origin -> 403 ORIGIN_MISMATCH" '[ "$c" = "403" ] && [ "$(jget code)" = "ORIGIN_MISMATCH" ]' "got $c $(jget code)"
  c="$(req POST /auth/login "{\"username\":\"$U\",\"password\":\"wrong-$TS\"}")"
  pass_if "login with a bad password -> 401 INVALID_CREDENTIALS (problem+json)" '[ "$c" = "401" ] && [ "$(jget code)" = "INVALID_CREDENTIALS" ] && grep -qi "^content-type: application/problem+json" "$TMP/res.h"' "got $c"
  c="$(req POST /auth/login "{\"username\":\"$U\",\"password\":\"$TEMP_PW\"}")"
  pass_if "login via the web -> 200, mustChangePassword=true" '[ "$c" = "200" ] && [ "$(jget mustChangePassword)" = "true" ] && [ "$(jget role)" = "SYSTEM_ADMIN" ]' "got $c"
  pass_if "cookies through the proxy: alq_at Path=/api, alq_rt Path=/api/v1/auth, HttpOnly, SameSite=Lax" 'grep -qiE "^set-cookie: alq_at=.*Path=/api;.*HttpOnly" "$TMP/res.h" && grep -qiE "^set-cookie: alq_rt=.*Path=/api/v1/auth.*HttpOnly" "$TMP/res.h" && [ "$(grep -ci "^set-cookie: alq_.*SameSite=Lax" "$TMP/res.h")" = "2" ]'
  c="$(req GET /sites)"; pass_if "pending password change: GET /sites -> 403 PASSWORD_CHANGE_REQUIRED" '[ "$c" = "403" ] && [ "$(jget code)" = "PASSWORD_CHANGE_REQUIRED" ]' "got $c $(jget code)"
  c="$(req POST /auth/password/change "{\"currentPassword\":\"wrong-$TS\",\"newPassword\":\"$NEW_PW\"}")"
  pass_if "change password with a wrong current one -> 400 INVALID_CREDENTIALS" '[ "$c" = "400" ] && [ "$(jget code)" = "INVALID_CREDENTIALS" ]' "got $c $(jget code)"
  c="$(req POST /auth/password/change "{\"currentPassword\":\"$TEMP_PW\",\"newPassword\":\"$NEW_PW\"}")"
  c2="$(req GET /me)"; pass_if "change password -> 204, then /me mustChangePassword=false" '[ "$c$c2" = "204200" ] && [ "$(jget mustChangePassword)" = "false" ]' "got $c $c2"
  c="$(req GET /sites)"; pass_if "after the change: GET /sites -> 200" '[ "$c" = "200" ]' "got $c"
  grep -v -E '[[:space:]]alq_at[[:space:]]' "$TMP/jar" >"$TMP/jar2" && mv "$TMP/jar2" "$TMP/jar"   # access token "expired"
  c="$(req GET /me)"; pass_if "without the access cookie: /me -> 401 UNAUTHORIZED (the web refreshes on this code)" '[ "$c" = "401" ] && [ "$(jget code)" = "UNAUTHORIZED" ]' "got $c $(jget code)"
  c="$(req POST /auth/refresh)"; c2="$(req GET /me)"
  pass_if "refresh via the web -> 204, then /me -> 200" '[ "$c$c2" = "204200" ]' "got $c $c2"
  c="$(req POST /auth/logout)"; c2="$(req GET /me)"
  pass_if "logout -> 204, then /me -> 401" '[ "$c$c2" = "204401" ]' "got $c $c2"
  c="$(req POST /auth/password/forgot "{\"email\":\"nadie.$TS@example.com\"}")"
  pass_if "forgot password (unknown email) -> 202" '[ "$c" = "202" ]' "got $c"

  kill "$WEB_PID" "$API_PID" 2>/dev/null; wait "$WEB_PID" "$API_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null; pkill -f "next-server" -P "$WEB_PID" 2>/dev/null
  [ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi
rm -rf "$WEB/.next"   # that build proxies to :$API_PORT
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
S=$WEB/src
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch()" '[ "$fetchers" = "$S/lib/api/client.ts " ]' "$fetchers"
pass_if "no tokens in web storage (localStorage/sessionStorage/document.cookie)" '! grep -rnE "localStorage|sessionStorage|document\.cookie" $S'
pass_if "no dangerouslySetInnerHTML / eval / new Function" '! grep -rnE "dangerouslySetInnerHTML|[^a-zA-Z]eval\(|new Function\(" $S'
pass_if "no NEXT_PUBLIC_ secrets read by the web yet" '! grep -rn "NEXT_PUBLIC_" $S'
pass_if "useSearchParams only on the reset page (static HTML elsewhere)" '[ "$(grep -rl "useSearchParams()" $S | grep -v "\.spec\." | tr "\n" " ")" = "$S/app/(auth)/restablecer-contrasena/reset-password-form.tsx " ]'
pass_if "?next= goes through safeNextPath/postLoginPath" 'grep -q "postLoginPath(me, readSearchParam(.next.))" "$S/app/(auth)/ingresar/login-form.tsx" && grep -q "safeNextPath(readSearchParam(.next.), me.role)" "$S/app/(auth)/cambiar-contrasena/change-password-form.tsx"'
pass_if "reset token removed from the address bar" 'grep -q "window.history.replaceState(null, .., ROUTES.resetPassword)" "$S/app/(auth)/restablecer-contrasena/reset-password-form.tsx"'
pass_if "CSP declared in next.config.ts (frame-ancestors none, unsafe-eval only in dev)" 'grep -q "frame-ancestors '"'"'none'"'"'" $WEB/next.config.ts && grep -q "isDev ? \" '"'"'unsafe-eval'"'"'\"" $WEB/next.config.ts'
pass_if "API_INTERNAL_URL declared for build in turbo.json" 'grep -A3 "\"build\"" turbo.json | grep -q API_INTERNAL_URL'
pass_if "changes only in apps/web, docs, scripts/verify-f1.sh and pnpm-lock.yaml" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "^(apps/web/|docs/|scripts/verify-f1\.sh$|pnpm-lock\.yaml$|verify-f1\.log$|lefthook\.yml$)")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE '^(apps/web/|docs/|scripts/verify-f1\.sh$|pnpm-lock\.yaml$|verify-f1\.log$|lefthook\.yml$)' | tr '\n' ' ')"
pass_if "API, shared, database and workspace config untouched" 'git diff --quiet HEAD -- apps/api packages pnpm-workspace.yaml package.json turbo.json biome.json'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
