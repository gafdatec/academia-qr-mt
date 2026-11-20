#!/usr/bin/env bash
# =============================================================================
# B4 verification (auth + RBAC + site scope + audit + rate limit + devices),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b4.sh 2>&1 | tee verify-b4.log
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database (db:deploy), RESETS the test database (academia_qr_test),
# runs the e2e suite against the TEST database and starts the built API on :4099 (dev DB).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SMOKE_PORT=4099
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN_OK="http://localhost:3000"

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
pass_if() { if eval "$2"; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1"); fi; }
nocolor() { sed 's/\x1b\[[0-9;]*m//g' "$@"; }

# step <label> <command...> : runs, shows last 30 lines, records PASS/FAIL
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

section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -5; echo; git status --short

section "2. B4 FILES + ENV"
for f in packages/shared/src/auth.ts packages/shared/src/permissions.ts \
         $API/src/common/auth/auth-core.module.ts $API/src/common/auth/auth.guard.ts \
         $API/src/common/auth/origin.guard.ts $API/src/common/auth/permission.guard.ts \
         $API/src/common/auth/site-scope.guard.ts $API/src/common/auth/access-context.ts \
         $API/src/common/rate-limit/rate-limit.service.ts $API/src/modules/auth/auth.controller.ts \
         $API/src/modules/auth/session.service.ts $API/src/modules/audit/audit.service.ts \
         $API/src/modules/devices/devices.service.ts $API/test/auth.e2e-spec.ts \
         $API/test/rbac.e2e-spec.ts $API/test/devices.e2e-spec.ts \
         $DBP/prisma/migrations/20261107000000_database_timezone_utc/migration.sql \
         docs/modules/b4-auth.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for k in APP_URL DATABASE_URL REDIS_URL JWT_ACCESS_SECRET; do
  if [ -n "$(env_value "$k" "$API/.env")" ]; then echo "ok  $k set in $API/.env"; else SUMMARY+=("FAIL  $k missing in $API/.env"); fi
done
TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
case "$TEST_DB_URL" in *_test) echo "ok  TEST_DATABASE_URL ends with _test";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing in $DBP/.env");; esac
echo "files over 300 lines in $API/src, $API/test, packages/shared/src:"
big="$(find $API/src $API/test packages/shared/src -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]'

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
if [ "$(nocolor "$TMP/out" | grep -c 'Generated Prisma Client')" != "1" ]; then SUMMARY+=("FAIL  race check: prisma generate must run exactly once"); fi

section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
pnpm db:ps

section "5. MIGRATIONS (dev DB): deploy + drift + timezone"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or up to date" 'grep -qE "successfully applied|No pending migrations" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
tz="$(docker compose --env-file .env -f docker/docker-compose.yml exec -T postgres sh -c 'psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "show timezone"' 2>&1)"
echo "dev DB session timezone: $tz"
pass_if "dev DB sessions use UTC" '[ "$tz" = "UTC" ]'

section "6. DATABASE REGRESSION (integration tests, test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int
pass_if "test:int: 24 tests" 'nocolor "$TMP/out" | grep -qE "Tests +24 passed \(24\)"'

section "7. API E2E (TEST database + Redis)"
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e
pass_if "e2e: 44 tests" 'nocolor "$TMP/out" | grep -qE "Tests +44 passed \(44\)"'

section "8. RUNTIME SMOKE (built API on :$SMOKE_PORT, dev DB + seed users)"
ADMIN_USER="$(env_value SEED_ADMIN_EMAIL "$DBP/.env" | tr 'A-Z' 'a-z')"
ADMIN_PW="$(env_value SEED_ADMIN_PASSWORD "$DBP/.env")"
DEMO_PW="$(env_value SEED_DEMO_PASSWORD "$DBP/.env")"
step "db:seed (idempotent)"    pnpm --filter @alq/database db:seed
if curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  (cd $API && PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done
  J='content-type: application/json'

  # Site admin (demo): login → cookies → me → devices
  curl -s -D "$TMP/h1" -c "$TMP/jar1" -H "$J" -H "Origin: $ORIGIN_OK" \
    -d "{\"username\":\"admin.sanborja@example.com\",\"password\":\"$DEMO_PW\"}" "$BASE/auth/login" -o "$TMP/b1"
  head -1 "$TMP/h1"; grep -i '^set-cookie' "$TMP/h1" | sed -E 's/=[^;]{12}[^;]*/=<redacted>/'
  pass_if "smoke: site admin login 200 + httpOnly SameSite=Lax cookies" 'head -1 "$TMP/h1" | grep -q " 200" && [ "$(grep -ci "^set-cookie: alq_.*HttpOnly.*SameSite=Lax" "$TMP/h1")" = "2" ]'
  curl -s -b "$TMP/jar1" "$BASE/me" -o "$TMP/b2"; cat "$TMP/b2"; echo
  pass_if "smoke: /me = SITE_ADMIN with 1 site, no hash" 'grep -q "\"role\":\"SITE_ADMIN\"" "$TMP/b2" && ! grep -qi "hash" "$TMP/b2"'
  DEV_ID="0190f1d2-8a6b-7c3d-9e4f-$(date +%s%N | tail -c 13)"
  code_dev="$(curl -s -o "$TMP/b3" -w '%{http_code}' -b "$TMP/jar1" -H "$J" -H "Origin: $ORIGIN_OK" \
    -d "{\"id\":\"$DEV_ID\",\"label\":\"Smoke B4\"}" "$BASE/devices")"
  echo "POST /devices -> $code_dev"; cat "$TMP/b3"; echo
  pass_if "smoke: site admin registers a device (200)" '[ "$code_dev" = "200" ]'
  code_aud="$(curl -s -o /dev/null -w '%{http_code}' -b "$TMP/jar1" "$BASE/audit-logs")"
  pass_if "smoke: site admin cannot read audit logs (403)" '[ "$code_aud" = "403" ]'
  code_ref="$(curl -s -o /dev/null -w '%{http_code}' -b "$TMP/jar1" -c "$TMP/jar1" -H "Origin: $ORIGIN_OK" -X POST "$BASE/auth/refresh")"
  pass_if "smoke: refresh rotates (204)" '[ "$code_ref" = "204" ]'
  code_out="$(curl -s -o /dev/null -w '%{http_code}' -b "$TMP/jar1" -H "Origin: $ORIGIN_OK" -X POST "$BASE/auth/logout")"
  code_me2="$(curl -s -o /dev/null -w '%{http_code}' -b "$TMP/jar1" "$BASE/me")"
  pass_if "smoke: logout 204, then /me 401" '[ "$code_out" = "204" ] && [ "$code_me2" = "401" ]'

  # Seed system admin must change the password first
  curl -s -c "$TMP/jar2" -H "$J" -d "{\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PW\"}" "$BASE/auth/login" -o "$TMP/b4"
  curl -s -b "$TMP/jar2" "$BASE/audit-logs" -o "$TMP/b5"; cat "$TMP/b5"; echo
  pass_if "smoke: system admin with mustChangePassword gets PASSWORD_CHANGE_REQUIRED" 'grep -q "\"mustChangePassword\":true" "$TMP/b4" && grep -q "\"code\":\"PASSWORD_CHANGE_REQUIRED\"" "$TMP/b5"'

  # Wrong password: generic 401; CSRF: foreign origin 403; no session: 401
  curl -s -H "$J" -d '{"username":"nobody-b4@example.com","password":"nope"}' "$BASE/auth/login" -o "$TMP/b6"; cat "$TMP/b6"; echo
  pass_if "smoke: bad login -> INVALID_CREDENTIALS" 'grep -q "\"code\":\"INVALID_CREDENTIALS\"" "$TMP/b6"'
  curl -s -H "$J" -H 'Origin: https://evil.example' -d '{"username":"x@x.pe","password":"x"}' "$BASE/auth/login" -o "$TMP/b7"
  pass_if "smoke: foreign Origin -> ORIGIN_MISMATCH" 'grep -q "\"code\":\"ORIGIN_MISMATCH\"" "$TMP/b7"'
  pass_if "smoke: /me without session -> 401" '[ "$(curl -s -o /dev/null -w "%{http_code}" "$BASE/me")" = "401" ]'

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  pass_if "smoke: logs contain no passwords, usernames or cookie values" \
    '! grep -qE "sanborja|$ADMIN_USER|alq_at=|alq_rt=" "$TMP/api.log" && { [ -z "$DEMO_PW" ] || ! grep -qF "$DEMO_PW" "$TMP/api.log"; }'
fi

section "9. CONFIG FAIL-FAST (empty dir: no .env, explicit env only)"
(cd "$TMP" && env -i PATH="$PATH" HOME="$HOME" NODE_ENV=development APP_URL=http://localhost:3000 \
  DATABASE_URL='postgresql://u:SUPERSECRET@h/db' REDIS_URL='redis://h:6379' node "$ROOT/$API/dist/main.js") >"$TMP/cfg1" 2>&1; c1=$?
cat "$TMP/cfg1"; echo "[exit $c1]"
pass_if "config: JWT_ACCESS_SECRET required" '[ "$c1" -eq 1 ] && grep -q "JWT_ACCESS_SECRET: is required" "$TMP/cfg1" && ! grep -q SUPERSECRET "$TMP/cfg1"'
(cd "$TMP" && env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production APP_URL=https://asistencia.example.com \
  DATABASE_URL='postgresql://u:p@db.example.com:6543/postgres' REDIS_URL='rediss://h:6379' \
  JWT_ACCESS_SECRET='dev-only-access-secret-0123456789abcdef-local' node "$ROOT/$API/dist/main.js") >"$TMP/cfg2" 2>&1; c2=$?
cat "$TMP/cfg2"; echo "[exit $c2]"
pass_if "config: production rejects placeholder JWT secret (value not printed)" '[ "$c2" -eq 1 ] && grep -q "JWT_ACCESS_SECRET: must be a random production secret" "$TMP/cfg2" && ! grep -q "dev-only-access" "$TMP/cfg2"'

section "10. DEPENDENCIES + SAFETY"
step "pnpm audit --prod"       pnpm audit --prod
grep -nE '"(jose|@node-rs/argon2)"' $API/package.json
pass_if "new deps pinned exactly (jose, @node-rs/argon2)" 'grep -qE "\"jose\": \"[0-9]+\.[0-9]+\.[0-9]+\"" $API/package.json && grep -qE "\"@node-rs/argon2\": \"[0-9]+\.[0-9]+\.[0-9]+\"" $API/package.json'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "generated Prisma client not tracked" '! git ls-files | grep -q "src/generated"'
pass_if "no CORS enabled" '! grep -rn "enableCors" $API/src'
pass_if "no tokens in localStorage / Authorization bearer parsing" '! grep -rniE --exclude="*.spec.ts" "localStorage|bearer" $API/src'
pass_if "guards registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
