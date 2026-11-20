#!/usr/bin/env bash
# =============================================================================
# B5 verification (sites + staff users), run by the HUMAN from the repo root:
#   bash scripts/verify-b5.sh 2>&1 | tee verify-b5.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite
# on the TEST database and starts the built API on :4099 against the TEST database
# (smoke users/sites are created there with unique names, never in the dev database).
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
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'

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

section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short

section "2. B5 FILES"
for f in packages/shared/src/sites.ts packages/shared/src/users.ts \
         packages/shared/src/sites.spec.ts packages/shared/src/users.spec.ts \
         $API/src/modules/sites/sites.controller.ts $API/src/modules/sites/sites.service.ts \
         $API/src/modules/users/users.controller.ts $API/src/modules/users/users.service.ts \
         $API/src/modules/users/user-rules.ts $API/src/modules/users/temporary-password.ts \
         $API/test/sites.e2e-spec.ts $API/test/users.e2e-spec.ts \
         $DBP/prisma/migrations/20261108000000_b5_site_checks/migration.sql \
         $DBP/test/sites-checks.int.spec.ts docs/modules/b5-sites-users.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
grep -q 'v1.7' docs/ARQUITECTURA.md && echo "ok  ARQUITECTURA v1.7" || SUMMARY+=("FAIL  docs/ARQUITECTURA.md not bumped to v1.7")
big="$(find $API/src $API/test packages/shared/src -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_sites_it="$(grep -cE '^\s*(it|test)(\.each\(.*\))?\(' $API/test/sites.e2e-spec.ts 2>/dev/null)"; n_sites_it="${n_sites_it:-0}"
n_users_it="$(grep -cE '^\s*(it|test)(\.each\(.*\))?\(' $API/test/users.e2e-spec.ts 2>/dev/null)"; n_users_it="${n_users_it:-0}"
pass_if "sites.e2e-spec has >= 15 tests" '[ "$n_sites_it" -ge 15 ]' "found $n_sites_it"
pass_if "users.e2e-spec has >= 20 tests" '[ "$n_users_it" -ge 20 ]' "found $n_users_it"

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
gen_count="$(nocolor "$TMP/out" | grep -c 'Generated Prisma Client')"
pass_if "race check: prisma generate ran exactly once" '[ "$gen_count" = "1" ]' "ran $gen_count times"

section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up

section "5. MIGRATIONS (dev DB): deploy + drift"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or up to date" 'grep -qE "successfully applied|No pending migrations" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'

section "6. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int
if vitest_ok "$TMP/out" 28; then SUMMARY+=("PASS  test:int all passed, >= 28 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 28, all passed)"); fi

section "7. API E2E (TEST database + Redis)"
TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e
if vitest_ok "$TMP/out" 79; then SUMMARY+=("PASS  e2e all passed, >= 79 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 79, all passed)"); fi
for f in sites.e2e-spec.ts users.e2e-spec.ts; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done

section "8. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database)"
pgq() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; }
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }

cnt="$(sql "SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sites'::regclass AND conname IN ('sites_code_format_chk','sites_coordinates_pair_chk','sites_coordinates_range_chk','sites_settings_range_chk');")"
pass_if "db: 4 named site CHECK constraints exist" '[ "$cnt" = "4" ]' "found ${cnt:-?}"

TS="$(date +%s)"
SMOKE_PW="Smk-${TS}-Pw9x"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$SMOKE_PW" 2>"$TMP/hash.err")"
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bcinco', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }

login() { curl -s -o "$TMP/login.json" -w '%{http_code}' -c "$3" -H "$J" -H "Origin: $ORIGIN_OK" \
            -d "{\"username\":\"$1\",\"password\":\"$2\"}" "$BASE/auth/login"; }
req() {  # req <jar> <METHOD> <path> [json]  -> prints status; body in $TMP/res.json, headers in $TMP/res.h
  if [ -n "${4:-}" ]; then
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "$J" -H "Origin: $ORIGIN_OK" -d "$4" "$BASE$3"
  else
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "Origin: $ORIGIN_OK" "$BASE$3"
  fi
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
has() { grep -qF "$1" "$TMP/res.json"; }
errcode() { jget code; }

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SYS_U="smoke.sys.$TS@example.com"; GEN_U="smoke.gen.$TS@example.com"
  SA_U="smoke.sa.$TS@example.com";   SB_U="smoke.sb.$TS@example.com"; NEW_U="smoke.new.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"
  SA_ID="$(mkuser "$SA_U" SITE_ADMIN)";     SB_ID="$(mkuser "$SB_U" SITE_ADMIN)"
  pass_if "smoke: fixture users inserted (test db)" '[ -n "$SYS_ID" ] && [ -n "$GEN_ID" ] && [ -n "$SA_ID" ] && [ -n "$SB_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  c="$(login "$SYS_U" "$SMOKE_PW" "$TMP/sys")"
  pass_if "smoke: system admin login 200" '[ "$c" = "200" ]' "got $c"

  # ---- Sites: create + validation
  CODE_A="ZQ-$((RANDOM % 900 + 100))"; CODE_B="ZR-$((RANDOM % 900 + 100))"
  lower_a="$(echo "$CODE_A" | tr 'A-Z' 'a-z')"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\" $lower_a \",\"name\":\"Smoke Bcinco A\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\",\"latitude\":-12.06,\"longitude\":-75.21,\"mapsUrl\":\"https://maps.app.goo.gl/abc123\"}")"
  SITE_A="$(jget id)"; got_code="$(jget code)"; cat "$TMP/res.json"; echo
  pass_if "sites: SYSTEM create 201 + code trimmed/uppercased" '[ "$c" = "201" ] && [ "$got_code" = "$CODE_A" ] && [ -n "$SITE_A" ]' "got $c code=$got_code"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\"$CODE_B\",\"name\":\"Smoke Bcinco B\",\"address\":\"Jr. Prueba 456\",\"district\":\"Miraflores\"}")"
  SITE_B="$(jget id)"
  pass_if "sites: create without coordinates 201" '[ "$c" = "201" ] && [ -n "$SITE_B" ]' "got $c"
  seq_n="$(sql "SELECT count(*) FROM sequences WHERE site_id = :'s' AND name = 'receipt';" -v s="$SITE_A")"
  pass_if "sites: receipt sequence created in the same tx" '[ "$seq_n" = "1" ]' "found ${seq_n:-?}"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\"$CODE_A\",\"name\":\"Dup\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\"}")"
  e="$(errcode)"; pass_if "sites: duplicate code 409 SITE_CODE_TAKEN" '[ "$c" = "409" ] && [ "$e" = "SITE_CODE_TAKEN" ]' "got $c $e"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\"ZX-11\",\"name\":\"Xss\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\",\"mapsUrl\":\"javascript:alert(1)\"}")"
  pass_if "sites: javascript: mapsUrl rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\"ZX-12\",\"name\":\"Evil\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\",\"mapsUrl\":\"https://evil.example/maps\"}")"
  pass_if "sites: non-allowlisted mapsUrl host rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\"ZX-13\",\"name\":\"Mass\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\",\"deletedAt\":\"2020-01-01T00:00:00Z\"}")"
  pass_if "sites: unknown key (mass assignment) rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" POST /sites "{\"code\":\"ZX-14\",\"name\":\"Half\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\",\"latitude\":-12.06}")"
  pass_if "sites: latitude without longitude rejected 400" '[ "$c" = "400" ]' "got $c"
  aud="$(sql "SELECT count(*) FROM audit_logs WHERE entity_id = :'s' AND action = 'CREATE';" -v s="$SITE_A")"
  pass_if "sites: audit CREATE written" '[ "${aud:-0}" -ge 1 ]' "found ${aud:-?}"

  # ---- Users: create via API
  c="$(req "$TMP/sys" POST /users "{\"email\":\"  ${NEW_U^^}  \",\"firstName\":\"Nuevo\",\"lastName\":\"Admin\",\"role\":\"SITE_ADMIN\",\"siteIds\":[\"$SITE_A\"]}")"
  NEW_ID="$(jget user.id)"; TEMP_PW="$(jget temporaryPassword)"; NEW_UN="$(jget user.username)"
  pass_if "users: create 201 + temporaryPassword + username=lowercased email" '[ "$c" = "201" ] && [ "${#TEMP_PW}" -ge 12 ] && [ "$NEW_UN" = "$NEW_U" ]' "got $c len=${#TEMP_PW} username=$NEW_UN"
  pass_if "users: create response Cache-Control no-store" 'grep -qi "^cache-control:.*no-store" "$TMP/res.h"'
  pass_if "users: create response has no password hash" '! grep -qiE "passwordHash|password_hash|argon2" "$TMP/res.json"'
  db_row="$(sql "SELECT left(password_hash, 10) || '|' || must_change_password FROM users WHERE id = :'u';" -v u="$NEW_ID")"
  pass_if "users: stored as argon2id + mustChangePassword" '[ "$db_row" = "\$argon2id\$|true" ]' "got $db_row"
  c="$(login "$NEW_U" "$TEMP_PW" "$TMP/new")"
  pass_if "users: temp password login 200 with mustChangePassword=true" '[ "$c" = "200" ] && grep -q "\"mustChangePassword\":true" "$TMP/login.json"' "got $c"
  c="$(req "$TMP/sys" POST /users "{\"email\":\"$NEW_U\",\"firstName\":\"Dup\",\"lastName\":\"Dup\",\"role\":\"GENERAL_ADMIN\"}")"
  e="$(errcode)"; pass_if "users: duplicate email 409 USER_ALREADY_EXISTS" '[ "$c" = "409" ] && [ "$e" = "USER_ALREADY_EXISTS" ]' "got $c $e"
  c="$(req "$TMP/sys" POST /users "{\"email\":\"x1.$TS@example.com\",\"firstName\":\"Gen\",\"lastName\":\"Sites\",\"role\":\"GENERAL_ADMIN\",\"siteIds\":[\"$SITE_A\"]}")"
  pass_if "users: GENERAL_ADMIN with siteIds rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" POST /users "{\"email\":\"x2.$TS@example.com\",\"firstName\":\"Sa\",\"lastName\":\"Nosite\",\"role\":\"SITE_ADMIN\",\"siteIds\":[]}")"
  pass_if "users: SITE_ADMIN without sites rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" POST /users "{\"email\":\"x3.$TS@example.com\",\"firstName\":\"Gu\",\"lastName\":\"Ard\",\"role\":\"GUARDIAN\"}")"
  pass_if "users: GUARDIAN role cannot be created here (400)" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" GET "/users?q=smoke&pageSize=100")"
  pass_if "users: SYSTEM list 200 without hashes or temp passwords" '[ "$c" = "200" ] && has "$NEW_ID" && ! grep -qiE "passwordHash|password_hash|argon2|temporaryPassword" "$TMP/res.json"' "got $c"

  # ---- Scope by role
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SB_ID" -v s="$SITE_B"
  login "$SA_U" "$SMOKE_PW" "$TMP/sa" >/dev/null; login "$SB_U" "$SMOKE_PW" "$TMP/sb" >/dev/null
  login "$GEN_U" "$SMOKE_PW" "$TMP/gen" >/dev/null
  c="$(req "$TMP/sa" GET /sites)"
  pass_if "scope: SITE_ADMIN lists only its site" '[ "$c" = "200" ] && has "$SITE_A" && ! has "$SITE_B"' "got $c"
  c="$(req "$TMP/sa" GET "/sites/$SITE_B")"
  pass_if "scope: SITE_ADMIN reading another site -> 404" '[ "$c" = "404" ]' "got $c"
  c1="$(req "$TMP/sa" POST /sites "{\"code\":\"ZX-21\",\"name\":\"Nope\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\"}")"
  c2="$(req "$TMP/sa" PATCH "/sites/$SITE_A" '{"name":"Hacked name"}')"
  c3="$(req "$TMP/sa" GET /users)"
  pass_if "scope: SITE_ADMIN cannot create/edit sites or read users (403)" '[ "$c1$c2$c3" = "403403403" ]' "got $c1 $c2 $c3"
  c="$(req "$TMP/gen" GET "/sites?q=Smoke%20Bcinco&pageSize=100")"
  pass_if "scope: GENERAL_ADMIN lists all sites" '[ "$c" = "200" ] && has "$SITE_A" && has "$SITE_B"' "got $c"
  c1="$(req "$TMP/gen" POST /sites "{\"code\":\"ZX-22\",\"name\":\"Nope\",\"address\":\"Av. Prueba 123\",\"district\":\"San Borja\"}")"
  c2="$(req "$TMP/gen" GET /users)"
  pass_if "scope: GENERAL_ADMIN cannot create sites or read users (403)" '[ "$c1$c2" = "403403" ]' "got $c1 $c2"
  c="$(req "$TMP/new" GET /sites)"; e="$(errcode)"
  pass_if "auth: user with temp password gets PASSWORD_CHANGE_REQUIRED" '[ "$e" = "PASSWORD_CHANGE_REQUIRED" ]' "got $c $e"

  # ---- Site updates
  c="$(req "$TMP/sys" PATCH "/sites/$SITE_A" '{"code":"QQ-11"}')"
  pass_if "sites: code is immutable (PATCH code -> 400)" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" PATCH "/sites/$SITE_A" '{"lateToleranceMinutes":999}')"
  pass_if "sites: out-of-range setting -> 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/sys" PATCH "/sites/$SITE_A" '{"name":"Smoke Bcinco A2","lateToleranceMinutes":10}')"
  pass_if "sites: PATCH 200 applies changes" '[ "$c" = "200" ] && [ "$(jget name)" = "Smoke Bcinco A2" ] && [ "$(jget lateToleranceMinutes)" = "10" ]' "got $c"
  c="$(req "$TMP/sys" GET "/sites/not-a-uuid")"
  pass_if "sites: invalid uuid -> 400" '[ "$c" = "400" ]' "got $c"

  # ---- Self protection
  c1="$(req "$TMP/sys" DELETE "/users/$SYS_ID")"; e1="$(errcode)"
  c2="$(req "$TMP/sys" PATCH "/users/$SYS_ID" '{"role":"GENERAL_ADMIN"}')"; e2="$(errcode)"
  pass_if "users: cannot delete/demote self (409 CANNOT_MODIFY_SELF)" '[ "$c1$e1$c2$e2" = "409CANNOT_MODIFY_SELF409CANNOT_MODIFY_SELF" ]' "got $c1 $e1 / $c2 $e2"

  # ---- Revocation
  c="$(req "$TMP/sys" POST "/users/$SA_ID/reset-password")"; RESET_PW="$(jget temporaryPassword)"
  pass_if "users: reset-password 200 + new temp + no-store" '[ "$c" = "200" ] && [ "${#RESET_PW}" -ge 12 ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c"
  c="$(req "$TMP/sa" GET /me)"
  pass_if "users: reset-password revokes existing sessions (/me 401)" '[ "$c" = "401" ]' "got $c"
  c="$(req "$TMP/sys" PATCH "/users/$GEN_ID" '{"status":"INACTIVE"}')"
  c2="$(req "$TMP/gen" GET /me)"
  pass_if "users: deactivation 200 and old cookie -> 401" '[ "$c" = "200" ] && [ "$c2" = "401" ]' "got $c / $c2"
  aud="$(sql "SELECT count(*) FROM audit_logs WHERE entity_id = :'u' AND action = 'PASSWORD_RESET' AND actor_id = :'a';" -v u="$SA_ID" -v a="$SYS_ID")"
  pass_if "users: audit PASSWORD_RESET by the admin" '[ "${aud:-0}" -ge 1 ]' "found ${aud:-?}"

  # ---- Site delete / restore
  STU_DNI="$(printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 100000000 )))"
  sql "INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at) VALUES (gen_random_uuid(), :'s', 'Smoke', 'Alumno', :'d', '2015-01-01', '2026-01-05', now());" -v s="$SITE_A" -v d="$STU_DNI"
  c="$(req "$TMP/sys" DELETE "/sites/$SITE_A")"; e="$(errcode)"
  pass_if "sites: delete with active students -> 409 SITE_HAS_ACTIVE_STUDENTS" '[ "$c" = "409" ] && [ "$e" = "SITE_HAS_ACTIVE_STUDENTS" ]' "got $c $e"
  c="$(req "$TMP/sys" DELETE "/sites/$SITE_B")"
  pass_if "sites: delete empty site 204" '[ "$c" = "204" ]' "got $c"
  c1="$(req "$TMP/sb" GET /sites)"; listed=0; has "$SITE_B" && listed=1
  c2="$(req "$TMP/sb" GET "/sites/$SITE_B")"
  pass_if "sites: SITE_ADMIN of a deleted site loses access" '[ "$c1" = "200" ] && [ "$listed" = "0" ] && [ "$c2" = "404" ]' "list=$c1 listed=$listed get=$c2"
  c1="$(req "$TMP/sys" GET "/sites?q=Smoke%20Bcinco&pageSize=100")"; l1=0; has "$SITE_B" && l1=1
  c2="$(req "$TMP/sys" GET "/sites?q=Smoke%20Bcinco&pageSize=100&includeDeleted=true")"; l2=0; has "$SITE_B" && l2=1
  pass_if "sites: deleted hidden, visible with includeDeleted (SYSTEM)" '[ "$l1$l2" = "01" ]' "default=$l1 includeDeleted=$l2"
  c="$(req "$TMP/sys" POST /users "{\"email\":\"x4.$TS@example.com\",\"firstName\":\"Sa\",\"lastName\":\"Deleted\",\"role\":\"SITE_ADMIN\",\"siteIds\":[\"$SITE_B\"]}")"; e="$(errcode)"
  pass_if "users: assignment to a deleted site -> 400 INVALID_SITE_ASSIGNMENT" '[ "$c" = "400" ] && [ "$e" = "INVALID_SITE_ASSIGNMENT" ]' "got $c $e"
  c="$(req "$TMP/sys" POST "/sites/$SITE_B/restore")"; st="$(jget status)"
  pass_if "sites: restore 200 -> INACTIVE" '[ "$c" = "200" ] && [ "$st" = "INACTIVE" ]' "got $c $st"
  aud="$(sql "SELECT count(DISTINCT action) FROM audit_logs WHERE entity_id = :'s' AND action IN ('DELETE','RESTORE');" -v s="$SITE_B")"
  pass_if "sites: audit DELETE + RESTORE written" '[ "$aud" = "2" ]' "found ${aud:-?}"

  # ---- User delete
  c="$(req "$TMP/sys" DELETE "/users/$NEW_ID")"
  c2="$(login "$NEW_U" "$TEMP_PW" "$TMP/new2")"
  del="$(sql "SELECT (deleted_at IS NOT NULL)::text || '|' || status FROM users WHERE id = :'u';" -v u="$NEW_ID")"
  pass_if "users: delete 204 (soft) and login then fails 401" '[ "$c" = "204" ] && [ "$c2" = "401" ] && [ "$del" = "true|INACTIVE" ]' "got $c / login $c2 / $del"
  c="$(req "$TMP/sys" GET "/users?q=smoke.new&pageSize=100")"; l=0; has "$NEW_ID" && l=1
  pass_if "users: deleted user hidden from default list" '[ "$c" = "200" ] && [ "$l" = "0" ]' "got $c listed=$l"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$TEMP_PW" "$RESET_PW" "$SYS_U" "$NEW_U" "alq_at=" "alq_rt="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:6}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, temp passwords, usernames or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; }

section "9. STATIC SAFETY CHECKS"
for m in sites users; do
  f="$API/src/modules/$m/$m.controller.ts"
  routes="$(grep -cE '@(Get|Post|Patch|Put|Delete)\(' "$f" 2>/dev/null)"; routes="${routes:-0}"
  perms="$(grep -cE "@Permission\('$m'" "$f" 2>/dev/null)"; perms="${perms:-0}"
  pass_if "$m.controller: every route has @Permission('$m', …)" '[ "$routes" -gt 0 ] && [ "$routes" = "$perms" ]' "routes=$routes permissions=$perms"
  pass_if "$m.controller: no @Public/@SelfService/@RequireSite" '! grep -qE "@(Public|SelfService|RequireSite)\(" "$f"'
done
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in sites/users" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src/modules/sites $API/src/modules/users'
pass_if "shared schemas are .strict()" 'grep -q "strict()" packages/shared/src/sites.ts && grep -q "strict()" packages/shared/src/users.ts'
pass_if "temporaryPassword in pino redact config" 'grep -rq "temporaryPassword" $API/src/infra/logger'
pass_if "no dependency changes (package.json / lockfile)" 'git diff --quiet HEAD -- package.json apps/api/package.json apps/web/package.json packages/shared/package.json packages/database/package.json pnpm-lock.yaml'
pass_if "applied migrations untouched" 'git diff --quiet HEAD -- $DBP/prisma/migrations && [ -z "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | grep -v 20261108000000_b5_site_checks)" ]'
pass_if "schema.prisma unchanged" 'git diff --quiet HEAD -- $DBP/prisma/schema.prisma'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "pnpm audit --prod"       pnpm audit --prod

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
