#!/usr/bin/env bash
# =============================================================================
# B6 verification (students, guardians, links, photos, consents, family accounts),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b6.sh 2>&1 | tee verify-b6.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies pending
# migrations to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite
# on the TEST database and starts the built API on :4099 against the TEST database with the
# `local` storage driver in a temp folder (smoke data gets unique names, never the dev DB).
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
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b6.sh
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
section "2. B6 FILES"
for f in packages/shared/src/students.ts packages/shared/src/guardians.ts packages/shared/src/people.ts \
         packages/shared/src/dates.ts packages/shared/src/students.spec.ts packages/shared/src/guardians.spec.ts \
         $API/src/infra/storage/storage.module.ts $API/src/infra/storage/supabase-storage.ts \
         $API/src/infra/storage/local-storage.ts $API/src/infra/storage/local-signer.ts \
         $API/src/infra/storage/image.ts $API/src/infra/storage/storage.spec.ts \
         $API/src/modules/people/people.db.ts $API/src/modules/people/people-scope.ts \
         $API/src/modules/people/family-accounts.service.ts \
         $API/src/modules/students/students.controller.ts $API/src/modules/students/student-links.controller.ts \
         $API/src/modules/students/students.service.ts $API/src/modules/students/student-photo.service.ts \
         $API/src/modules/students/student-guardians.service.ts $API/src/modules/students/student-lifecycle.service.ts \
         $API/src/modules/guardians/guardians.controller.ts $API/src/modules/guardians/guardians.service.ts \
         $API/src/modules/guardians/guardian-profile.service.ts \
         $API/test/students.e2e-spec.ts $API/test/students-lifecycle.e2e-spec.ts $API/test/student-guardians.e2e-spec.ts \
         $API/test/guardians.e2e-spec.ts $API/test/student-photos.e2e-spec.ts $API/test/family-accounts.e2e-spec.ts \
         $API/test/support/people.ts \
         $DBP/prisma/migrations/20261109000000_b6_people_checks/migration.sql \
         $DBP/test/people-checks.int.spec.ts docs/modules/b6-students-guardians.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v1.8 with the v1.6 (B4) line restored" 'grep -q "Versión 1.8" docs/ARQUITECTURA.md && grep -q "Cambios v1.6 (B4)" docs/ARQUITECTURA.md && grep -q "Cambios v1.8 (B6)" docs/ARQUITECTURA.md'
big="$(find $API/src $API/test packages/shared/src $DBP/test -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it="$(cat $API/test/students*.e2e-spec.ts $API/test/student-*.e2e-spec.ts $API/test/guardians.e2e-spec.ts $API/test/family-accounts.e2e-spec.ts 2>/dev/null | grep -cE '^\s*(it|test)(\.each\(.*\))?\(')"
pass_if "B6 e2e specs have >= 45 tests" '[ "${n_it:-0}" -ge 45 ]' "found ${n_it:-0}"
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
section "5. MIGRATIONS (dev DB): deploy + drift"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or up to date" 'grep -qE "successfully applied|No pending migrations" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 6; then
section "6. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int
if vitest_ok "$TMP/out" 33; then SUMMARY+=("PASS  test:int all passed, >= 33 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 33, all passed)"); fi
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e
if vitest_ok "$TMP/out" 130; then SUMMARY+=("PASS  e2e all passed, >= 130 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 130, all passed)"); fi
for f in students.e2e-spec.ts students-lifecycle.e2e-spec.ts student-guardians.e2e-spec.ts \
         guardians.e2e-spec.ts student-photos.e2e-spec.ts family-accounts.e2e-spec.ts; do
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

cnt="$(sql "SELECT count(*) FROM pg_constraint WHERE conname IN ('students_document_format_chk','students_birth_date_chk','students_photo_path_chk','guardians_document_format_chk');")"
pass_if "db: 4 named B6 CHECK constraints exist" '[ "$cnt" = "4" ]' "found ${cnt:-?}"
idx="$(sql "SELECT count(*) FROM pg_indexes WHERE indexname = 'student_guardians_one_primary_key';")"
pass_if "db: one-primary-guardian partial unique index exists" '[ "$idx" = "1" ]' "found ${idx:-?}"

TS="$(date +%s)"
SMOKE_PW="Smk-${TS}-Pw9x"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$SMOKE_PW" 2>"$TMP/hash.err")"
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bseis', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
mksite() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', 'Smoke Bseis', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="$1"; }
login() { curl -s -o "$TMP/login.json" -w '%{http_code}' -c "$3" -H "$J" -H "Origin: $ORIGIN_OK" \
            -d "{\"username\":\"$1\",\"password\":\"$2\"}" "$BASE/auth/login"; }
req() {  # req <jar> <METHOD> <path> [json]  -> status; body in $TMP/res.json, headers in $TMP/res.h
  if [ -n "${4:-}" ]; then
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "$J" -H "Origin: $ORIGIN_OK" -d "$4" "$BASE$3"
  else
    curl -s -D "$TMP/res.h" -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "Origin: $ORIGIN_OK" "$BASE$3"
  fi
}
put_file() {  # put_file <jar> <path> <content-type> <file>
  curl -s -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X PUT -H "Origin: $ORIGIN_OK" -H "content-type: $3" --data-binary "@$4" "$BASE$2"
}
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
errcode() { jget code; }
dni() { printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 90000000 + 10000000 )); }

printf '\x89PNG\r\n\x1a\n%0200d' 0 >"$TMP/photo.png"
printf '\xff\xd8\xff\xe0%0200d' 0 >"$TMP/photo.jpg"
printf '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>' >"$TMP/evil.svg"

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" \
     exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_A="$(mksite "ZS-$((RANDOM % 900 + 100))")"; SITE_B="$(mksite "ZT-$((RANDOM % 900 + 100))")"
  SYS_U="smoke6.sys.$TS@example.com"; GEN_U="smoke6.gen.$TS@example.com"
  SA_U="smoke6.sa.$TS@example.com";   SB_U="smoke6.sb.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"
  SA_ID="$(mkuser "$SA_U" SITE_ADMIN)";     SB_ID="$(mkuser "$SB_U" SITE_ADMIN)"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SA_ID" -v s="$SITE_A"
  sql "INSERT INTO user_sites (user_id, site_id) VALUES (:'u', :'s');" -v u="$SB_ID" -v s="$SITE_B"
  pass_if "smoke: fixture sites/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SITE_B" ] && [ -n "$SYS_ID" ] && [ -n "$SA_ID" ] && [ -n "$SB_ID" ] && [ -n "$GEN_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in SYS GEN SA SB; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  # ---- Create student + new guardian
  ST_DNI="$(dni)"; G_DNI="$(dni)"; G_MAIL="smoke6.g.$TS@example.com"
  BODY="{\"firstName\":\" Mateo \",\"lastName\":\"Smoke  Bseis\",\"documentNumber\":\"$ST_DNI\",\"birthDate\":\"2015-06-15\",\"enrollmentDate\":\"2026-03-01\",\"guardians\":[{\"mode\":\"new\",\"relationship\":\"MOTHER\",\"guardian\":{\"firstName\":\"Rosa\",\"lastName\":\"Smoke Bseis\",\"documentNumber\":\"$G_DNI\",\"phone\":\"987654321\",\"email\":\" ${G_MAIL^^} \",\"dataConsent\":true}}]}"
  c="$(req "$TMP/SA" POST /students "$BODY")"
  ST_ID="$(jget id)"; G_ID="$(jget guardians.0.guardianId)"; prim="$(jget guardians.0.isPrimary)"; gmail="$(jget guardians.0.email)"; fname="$(jget firstName)"
  pass_if "students: SITE_ADMIN create 201 (+ new guardian, primary, normalized)" '[ "$c" = "201" ] && [ -n "$ST_ID" ] && [ "$prim" = "true" ] && [ "$gmail" = "$G_MAIL" ] && [ "$fname" = "Mateo" ]' "got $c prim=$prim mail=$gmail name=$fname $(head -c 300 "$TMP/res.json")"
  cons="$(sql "SELECT (data_consent_at IS NOT NULL)::text || '|' || (image_consent_at IS NULL)::text FROM guardians WHERE id = :'g';" -v g="$G_ID")"
  pass_if "guardians: data consent recorded, image consent not given" '[ "$cons" = "true|true" ]' "got $cons"
  aud="$(sql "SELECT after::text FROM audit_logs WHERE entity = 'student' AND entity_id = :'s' AND action = 'CREATE';" -v s="$ST_ID")"
  pass_if "audit: student CREATE written with masked DNI" '[ -n "$aud" ] && [[ $aud != *"$ST_DNI"* ]] && [[ $aud == *"${ST_DNI: -3}"* ]]' "$(echo "$aud" | head -c 200)"
  c="$(req "$TMP/SA" POST /students "$BODY")"; e="$(errcode)"
  pass_if "students: duplicate document 409 STUDENT_ALREADY_EXISTS" '[ "$c$e" = "409STUDENT_ALREADY_EXISTS" ]' "got $c $e"
  c="$(req "$TMP/SA" POST /students "{\"firstName\":\"X\",\"lastName\":\"Y\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-01-01\",\"qrVersion\":5,\"guardians\":[{\"mode\":\"existing\",\"documentNumber\":\"$G_DNI\",\"relationship\":\"FATHER\"}]}")"
  pass_if "students: mass assignment (qrVersion) rejected 400" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/SA" POST /students "{\"firstName\":\"Xx\",\"lastName\":\"Yy\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-01-01\",\"guardians\":[{\"mode\":\"existing\",\"guardianId\":\"$G_ID\",\"relationship\":\"FATHER\"}]}")"
  pass_if "students: linking a guardian by id is refused (400)" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/SA" POST /students "{\"siteId\":\"$SITE_B\",\"firstName\":\"Xx\",\"lastName\":\"Yy\",\"documentNumber\":\"$(dni)\",\"birthDate\":\"2015-01-01\",\"guardians\":[{\"mode\":\"existing\",\"documentNumber\":\"$G_DNI\",\"relationship\":\"FATHER\"}]}")"
  pass_if "students: SITE_ADMIN cannot create in another site (400/403)" '[ "$c" = "400" ] || [ "$c" = "403" ]' "got $c"

  # ---- Scope
  c1="$(req "$TMP/SB" GET "/students/$ST_ID")"; c2="$(req "$TMP/SB" PATCH "/students/$ST_ID" '{"firstName":"Hack"}')"
  c3="$(req "$TMP/SB" GET "/guardians/$G_ID")"
  pass_if "scope: other SITE_ADMIN gets 404 on student/guardian" '[ "$c1$c2$c3" = "404404404" ]' "got $c1 $c2 $c3"
  c="$(req "$TMP/GEN" GET "/students/$ST_ID")"; c2="$(req "$TMP/GEN" PATCH "/students/$ST_ID" '{"firstName":"Hack"}')"; e="$(errcode)"
  pass_if "scope: GENERAL_ADMIN reads (200) but cannot write (403 READ_ONLY_ROLE)" '[ "$c$c2$e" = "200403READ_ONLY_ROLE" ]' "got $c $c2 $e"
  c="$(req "$TMP/SA" GET "/guardians/lookup?documentNumber=$G_DNI")"
  pass_if "guardians: lookup by document returns the name only" '[ "$c" = "200" ] && [ "$(jget found)" = "true" ] && ! grep -q "$G_MAIL" "$TMP/res.json"' "got $c $(cat "$TMP/res.json")"

  # ---- Photos + consent
  c="$(put_file "$TMP/SA" "/students/$ST_ID/photo" image/png "$TMP/photo.png")"; e="$(errcode)"
  pass_if "photos: upload without image consent 409 CONSENT_REQUIRED" '[ "$c$e" = "409CONSENT_REQUIRED" ]' "got $c $e"
  c="$(req "$TMP/SA" PATCH "/guardians/$G_ID" '{"imageConsent":true}')"
  pass_if "guardians: staff records image consent (200)" '[ "$c" = "200" ] && [ -n "$(jget imageConsentAt)" ]' "got $c"
  c="$(put_file "$TMP/SA" "/students/$ST_ID/photo" image/png "$TMP/evil.svg")"; e="$(errcode)"
  pass_if "photos: svg disguised as png -> 400 INVALID_IMAGE" '[ "$c$e" = "400INVALID_IMAGE" ]' "got $c $e"
  c="$(put_file "$TMP/SA" "/students/$ST_ID/photo" image/jpeg "$TMP/photo.png")"
  pass_if "photos: png bytes declared as jpeg -> 400" '[ "$c" = "400" ]' "got $c"
  c="$(put_file "$TMP/SA" "/students/$ST_ID/photo" image/png "$TMP/photo.png")"
  KEY="$(sql "SELECT photo_path FROM students WHERE id = :'s';" -v s="$ST_ID")"
  pass_if "photos: valid png 204, object key stored (no URL)" '[ "$c" = "204" ] && [[ $KEY == students/$ST_ID/*.png ]] && [ -f "$TMP/storage/student-photos/$KEY" ]' "got $c key=$KEY"
  c="$(req "$TMP/SA" GET "/students/$ST_ID/photo-url")"; URL="$(jget url)"
  pass_if "photos: signed URL 200 + no-store, key not exposed" '[ "$c" = "200" ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h" && [[ $URL != *"$KEY"* ]]' "got $c"
  P="/api/v1/${URL#*/api/v1/}"
  c="$(curl -s -o "$TMP/dl.png" -w '%{http_code}' "http://127.0.0.1:$SMOKE_PORT$P")"
  pass_if "photos: signed URL serves the exact bytes" '[ "$c" = "200" ] && cmp -s "$TMP/dl.png" "$TMP/photo.png"' "got $c"
  c="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$SMOKE_PORT${P%?}x")"
  pass_if "photos: tampered token -> 404" '[ "$c" = "404" ]' "got $c"
  c="$(req "$TMP/SB" GET "/students/$ST_ID/photo-url")"
  pass_if "photos: other SITE_ADMIN cannot get the URL (404)" '[ "$c" = "404" ]' "got $c"

  # ---- Family accounts
  c="$(req "$TMP/SA" POST "/students/$ST_ID/account")"; ST_PW="$(jget temporaryPassword)"; ST_USER="$(jget account.username)"
  pass_if "accounts: student account 201, login = DNI, no-store" '[ "$c" = "201" ] && [ "$ST_USER" = "$ST_DNI" ] && [ "${#ST_PW}" -ge 12 ] && grep -qi "^cache-control:.*no-store" "$TMP/res.h"' "got $c user=$ST_USER"
  c="$(login "$ST_DNI" "$ST_PW" "$TMP/ST")"
  pass_if "accounts: student logs in with DNI + temp password (mustChangePassword)" '[ "$c" = "200" ] && grep -q "\"mustChangePassword\":true" "$TMP/login.json"' "got $c"
  c="$(req "$TMP/SA" POST "/guardians/$G_ID/account")"; G_PW="$(jget temporaryPassword)"
  c2="$(login "$G_MAIL" "$G_PW" "$TMP/G")"
  pass_if "accounts: guardian account 201 and login by email" '[ "$c" = "201" ] && [ "$c2" = "200" ]' "got $c / login $c2"
  sql "UPDATE users SET must_change_password = false WHERE username IN (:'a', :'b');" -v a="$ST_DNI" -v b="$G_MAIL"
  c="$(req "$TMP/G" GET /students)"
  pass_if "families: guardian lists exactly their child" '[ "$c" = "200" ] && [ "$(jget total)" = "1" ] && [ "$(jget items.0.id)" = "$ST_ID" ]' "got $c total=$(jget total)"
  c="$(req "$TMP/G" GET "/students/$ST_ID")"
  pass_if "families: no notes/account/contacts in the guardian view" '[ "$c" = "200" ] && [ "$(jget account)" = "" ] && [ "$(jget guardians.0.phone)" = "" ]' "got $c"
  c="$(req "$TMP/G" PATCH "/guardians/me" '{"email":"x@example.com"}')"
  pass_if "families: guardian cannot change their email (400)" '[ "$c" = "400" ]' "got $c"
  c="$(req "$TMP/ST" GET /guardians)"
  pass_if "families: student cannot list guardians (403)" '[ "$c" = "403" ]' "got $c"

  # ---- Withdraw image consent -> photo removed
  c="$(req "$TMP/G" PATCH "/guardians/me" '{"imageConsent":false}')"
  left="$(sql "SELECT coalesce(photo_path, 'none') FROM students WHERE id = :'s';" -v s="$ST_ID")"
  pass_if "consent: withdrawing the last image consent removes the photo (row + object)" '[ "$c" = "200" ] && [ "$left" = "none" ] && [ ! -f "$TMP/storage/student-photos/$KEY" ]' "got $c photo=$left"

  # ---- Links rules
  c="$(req "$TMP/SA" DELETE "/students/$ST_ID/guardians/$G_ID")"; e="$(errcode)"
  pass_if "links: the last guardian cannot be removed (409 STUDENT_NEEDS_GUARDIAN)" '[ "$c$e" = "409STUDENT_NEEDS_GUARDIAN" ]' "got $c $e"
  c="$(req "$TMP/SA" DELETE "/guardians/$G_ID")"; e="$(errcode)"
  pass_if "guardians: delete with live children -> 409 GUARDIAN_HAS_STUDENTS" '[ "$c$e" = "409GUARDIAN_HAS_STUDENTS" ]' "got $c $e"

  # ---- Delete student -> account off
  c="$(req "$TMP/SA" DELETE "/students/$ST_ID")"
  c2="$(req "$TMP/ST" GET /me)"; c3="$(login "$ST_DNI" "$ST_PW" "$TMP/ST2")"
  pass_if "students: soft delete 204 revokes the student's sessions and login" '[ "$c" = "204" ] && [ "$c2" = "401" ] && [ "$c3" = "401" ]' "got $c / me $c2 / login $c3"
  c="$(req "$TMP/SA" POST "/students/$ST_ID/restore")"
  c2="$(req "$TMP/SYS" POST "/students/$ST_ID/restore")"
  pass_if "students: restore is SYSTEM_ADMIN only (403 / 200)" '[ "$c$c2" = "403200" ]' "got $c / $c2"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$ST_PW" "$G_PW" "$ST_DNI" "$G_DNI" "$G_MAIL" "$SA_U" "alq_at=" "alq_rt="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, DNIs, emails or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
for f in $API/src/modules/students/students.controller.ts $API/src/modules/students/student-links.controller.ts \
         $API/src/modules/guardians/guardians.controller.ts; do
  m="$(basename "$(dirname "$f")")"
  routes="$(grep -cE '@(Get|Post|Patch|Put|Delete)\(' "$f" 2>/dev/null)"; routes="${routes:-0}"
  perms="$(grep -cE "@Permission\('$m'" "$f" 2>/dev/null)"; perms="${perms:-0}"
  pass_if "$(basename "$f"): every route has @Permission('$m', …)" '[ "$routes" -gt 0 ] && [ "$routes" = "$perms" ]' "routes=$routes permissions=$perms"
  pass_if "$(basename "$f"): no @Public/@SelfService" '! grep -qE "@(Public|SelfService)\(" "$f"'
done
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public only on auth, health and the local storage controller" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/health/health.controller.ts " ]' "$pub"
pass_if "no \$queryRawUnsafe/\$executeRawUnsafe in the API" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pass_if "shared B6 schemas are .strict()" '[ "$(grep -c "strict()" packages/shared/src/students.ts)" -ge 4 ] && [ "$(grep -c "strict()" packages/shared/src/guardians.ts)" -ge 3 ]'
pass_if "documentNumber in pino redact config" 'grep -q "documentNumber" $API/src/infra/logger/logger.options.ts'
pass_if "production refuses the local storage driver" 'grep -q "must be supabase in production" $API/src/infra/config/env.schema.ts'
pass_if "no dependency changes (package.json / lockfile)" 'git diff --quiet HEAD -- package.json apps/api/package.json apps/web/package.json packages/shared/package.json packages/database/package.json pnpm-lock.yaml'
pass_if "applied migrations untouched (only the B6 one is new)" 'git diff --quiet HEAD -- $DBP/prisma/migrations && [ -z "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | grep -v 20261109000000_b6_people_checks)" ]'
pass_if "schema.prisma unchanged" 'git diff --quiet HEAD -- $DBP/prisma/schema.prisma'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "no local storage files tracked" '[ -z "$(git ls-files -o --exclude-standard | grep -E "(^|/)\.storage/")" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
