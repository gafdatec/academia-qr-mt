#!/usr/bin/env bash
# =============================================================================
# B14 verification (deployment on Railway, decision 29), run by the HUMAN from the repo root:
#   bash scripts/verify-b14.sh 2>&1 | tee verify-b14.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3), applies
# migrations to the DEV database, RESETS the TEST database (test:int), creates the runtime role
# alq_app in the local cluster, builds the 4 production images and starts a throwaway
# production-like stack (docker compose project "alq-b14", removed at the end with its volumes).
# Needs: Docker Desktop running, local Postgres 18 (docs/deploy/railway.md, B14 design §5.1),
# openssl, curl. Ports: 8443 (edge) and 8091 (landing), override with B14_EDGE_PORT/B14_LANDING_PORT.
# Port 4096 (Kilo Code) is never touched.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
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
vitest_ok() {
  local line re='Tests +([0-9]+) passed \(([0-9]+)\)'
  line="$(nocolor "$1" | grep -E '^ *Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}
rand() { node -e 'process.stdout.write(require("node:crypto").randomBytes(+process.argv[1]).toString("base64url"))' "$1"; }

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
pgdev() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' -- "$@"; }

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short | head -60
pass_if "base is the F17 close commit (HEAD = cdaf458)" '[ "$(git rev-parse --short=7 HEAD)" = "cdaf458" ]' "$(git log -1 --format='%h %s' | cut -c1-60)"
pass_if "docker daemon reachable" 'docker info >/dev/null 2>&1'
fi

if want 2; then
section "2. B14 FILES + DOCS"
for f in apps/api/Dockerfile apps/api/Dockerfile.dockerignore apps/web/Dockerfile apps/web/Dockerfile.dockerignore \
         docker/ops/Dockerfile docker/ops/Dockerfile.dockerignore docker/ops/ops.sh .dockerignore \
         $API/src/infra/storage/s3-signer.ts $API/src/infra/storage/s3-storage.ts \
         $API/src/infra/http/client-ip.ts $API/src/infra/http/client-ip.spec.ts \
         $API/src/modules/users/users.controller.spec.ts apps/web/src/app/healthz/route.ts \
         $DBP/prisma/deploy/roles.sql $DBP/scripts/deploy-db.mjs \
         scripts/b14/compose.yml scripts/b14/Caddyfile.edge scripts/b14/Caddyfile.storage docs/deploy/railway.md docs/modules/b14-deploy.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "supabase driver removed; no SUPABASE_/VERCEL_ENV left in code or config" '[ ! -e $API/src/infra/storage/supabase-storage.ts ] && ! grep -rnE "SUPABASE_|VERCEL_ENV|SupabaseObjectStorage" $API/src apps/web/next.config.ts turbo.json $API/.env.example'
pass_if "ARQUITECTURA v2.26 (B14 note, decision 29, older notes kept); module doc IN REVIEW; F17 doc closed" 'grep -q "Versión 2.26" docs/ARQUITECTURA.md && grep -q "Cambios v2.26 (B14)" docs/ARQUITECTURA.md && grep -q "Cambios v2.25 (F17)" docs/ARQUITECTURA.md && grep -q "^29\. \*\*Despliegue\*\*" docs/ARQUITECTURA.md && grep -q "docs/deploy/railway.md" docs/ARQUITECTURA.md && grep -q "Status: IN REVIEW" docs/modules/b14-deploy.md && grep -q "Status: CLOSED" docs/modules/f17-imports-screen.md'
env_keys_ok() {
  local k
  [ -f $API/.env.example ] || return 1
  for k in CLIENT_IP_HEADER S3_ENDPOINT S3_BUCKET S3_REGION S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_URL_STYLE APP_DB_PASSWORD; do
    grep -qE "^#? ?$k=" $API/.env.example || return 1
  done
  ! grep -qE "^#? ?(SUPABASE_|QR_SIGNING_PUBLIC_KEY)" $API/.env.example
}
pass_if ".env.example documents the B14 keys (no values) and no Supabase/public-QR keys" 'env_keys_ok'
pass_if "local apps/api/.env does not select the removed supabase driver" '! grep -qE "^STORAGE_DRIVER=.?supabase" $API/.env 2>/dev/null'
big="$(find $API/src $API/test $DBP/scripts apps/web/src apps/landing/src \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/landing/out apps/*/dist \
       packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
for pair in "@alq/api:168" "@alq/shared:160" "@alq/web:593" "@alq/email:7" "@alq/landing:50"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
step "build (root)"            pnpm build
pass_if "web build produced the standalone server" '[ -f apps/web/.next/standalone/apps/web/server.js ]'
fi

if want 4; then
section "4. LOCAL DATABASE = POSTGRESQL 18 (dev DB: deploy + drift)"
step "docker compose up (--wait healthy)" pnpm db:up
grep -q "unhealthy" "$TMP/out" && "${COMPOSE[@]}" logs --no-color --tail 15 redis postgres 2>&1 | cut -c1-200
img="$("${COMPOSE[@]}" ps --format '{{.Image}}' postgres 2>/dev/null)"
ver="$(pgdev -c 'SHOW server_version_num' 2>/dev/null | tr -d '[:space:]')"
echo "postgres image: $img  server_version_num: ${ver:-?}"
pass_if "local Postgres runs 18 (postgres:18-alpine, server_version_num >= 180000)" '[[ $img == postgres:18* ]] && [ "${ver:-0}" -ge 180000 ]' "image=$img version=${ver:-?} — see B14 design §5.1 (pnpm db:down && pnpm db:up, then db:deploy + db:seed)"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy up to date on Postgres 18" 'grep -qE "successfully applied|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION on Postgres 18 (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 54; then SUMMARY+=("PASS  test:int all passed, >= 54 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 54, all passed)"); fi
fi

if want 6; then
section "6. PRE-DEPLOY ON A FRESH DATABASE + API E2E AS THE RUNTIME ROLE alq_app"
# A throwaway database (dropped at the end): real `prisma migrate deploy` + roles.sql on Postgres 18,
# then the whole API e2e suite connected as alq_app (no DDL, no superuser).
E2E_DB=academia_qr_b14_e2e
OWNER_URL="$(node -e 'const u=new URL(process.argv[1]);u.pathname="/"+process.argv[2];process.stdout.write(u.toString())' "$TEST_DB_URL" "$E2E_DB" 2>/dev/null)"
pgdev -c "SET client_min_messages = warning" -c "DROP DATABASE IF EXISTS $E2E_DB" -c "CREATE DATABASE $E2E_DB" >/dev/null 2>"$TMP/createdb.err"
pass_if "fresh database $E2E_DB created" '[ -n "$OWNER_URL" ] && [ ! -s "$TMP/createdb.err" ]' "$(head -2 "$TMP/createdb.err" | tr '\n' ' ')"
APP_PW="$(rand 30)"
DIRECT_URL="$OWNER_URL" APP_DB_PASSWORD="$APP_PW" SEED_ADMIN_EMAIL= SEED_ADMIN_PASSWORD= \
  step "deploy-db.mjs (migrate deploy + role alq_app)" node $DBP/scripts/deploy-db.mjs
pass_if "deploy-db: all migrations applied, role ready, admin step skipped, password never printed" 'grep -q "successfully applied" "$TMP/out" && grep -q "role alq_app ready" "$TMP/out" && grep -q "system admin step skipped" "$TMP/out" && grep -q "deploy-db: OK" "$TMP/out" && ! grep -qF "$APP_PW" "$TMP/out"'
APP_URL_DB="$(node -e 'const u=new URL(process.argv[1]);u.username="alq_app";u.password=process.argv[2];process.stdout.write(u.toString())' "$OWNER_URL" "$APP_PW")"
DATABASE_URL="$APP_URL_DB" step "api test:e2e as alq_app" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 280; then SUMMARY+=("PASS  e2e all passed as alq_app, >= 280 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e as alq_app -> $VITEST_LINE (need >= 280, all passed)"); fi
pass_if "e2e: no permission errors" '! nocolor "$TMP/out" | grep -qi "permission denied"'
pgdev -c "DROP DATABASE IF EXISTS $E2E_DB WITH (FORCE)" >/dev/null 2>&1
fi

if want 7; then
section "7. PRODUCTION IMAGES (api, web, landing, ops)"
step "docker build api"        docker build -f apps/api/Dockerfile -t alq-api:b14 .
step "docker build web"        docker build -f apps/web/Dockerfile --build-arg API_INTERNAL_URL=http://api.railway.internal:4000 \
                                 --build-arg PHOTO_STORAGE_ORIGIN=https://storage:9000 -t alq-web:b14 .
step "docker build landing"    docker build -f apps/landing/Dockerfile --build-arg NEXT_PUBLIC_SITE_URL=https://academia.example.com -t alq-landing:b14 .
step "docker build ops"        docker build -f docker/ops/Dockerfile -t alq-ops:b14 .
docker build --progress=plain -f apps/web/Dockerfile -t alq-web:noargs . >"$TMP/noargs" 2>&1; noargs=$?; docker image rm alq-web:noargs >/dev/null 2>&1
pass_if "web image refuses to build without API_INTERNAL_URL / PHOTO_STORAGE_ORIGIN" '[ "$noargs" != "0" ] && grep -q "API_INTERNAL_URL is required" "$TMP/noargs"'
for i in api web ops; do
  u="$(docker run --rm --entrypoint id alq-$i:b14 -u 2>/dev/null)"
  pass_if "image alq-$i runs as non-root (uid $u)" '[ -n "$u" ] && [ "$u" != "0" ]'
done
docker images --format '{{.Repository}}:{{.Tag}} {{.Size}}' | grep ':b14' | sort
envs="$(docker run --rm --entrypoint sh alq-api:b14 -c 'find /app /opt/db -path "*/node_modules" -prune -o \( -name ".env" -o -name ".env.*" -o -name "*.spec.ts" \) -print' 2>&1)"
pass_if "api image: no .env files and no tests outside node_modules" '[ -z "$envs" ]' "$envs"
pass_if "api image: Prisma CLI + schema engine + deploy script present" 'docker run --rm --entrypoint sh -w /opt/db alq-api:b14 -c "node node_modules/prisma/build/index.js version >/dev/null && test -f scripts/deploy-db.mjs && test -f prisma/deploy/roles.sql"'
pass_if "ops image: pg_dump 18, rclone, curl" 'docker run --rm --entrypoint sh alq-ops:b14 -c "pg_dump --version | grep -q \" 18\.\" && rclone version >/dev/null && curl --version >/dev/null"'
fi

if want 8; then
section "8. PRODUCTION-LIKE STACK (Railway imitation: private network, HTTPS edge, S3 bucket server with TLS)"
export B14_EDGE_PORT="${B14_EDGE_PORT:-8443}" B14_LANDING_PORT="${B14_LANDING_PORT:-8091}"
export B14_PG_PASSWORD="$(rand 24)" B14_APP_DB_PASSWORD="$(rand 30)" B14_REDIS_PASSWORD="$(rand 24)"
export B14_JWT_SECRET="$(rand 48)" B14_CRON_SECRET="$(rand 48)" B14_QR_KEY="$(rand 32)"
export B14_S3_KEY="b14$(rand 9)" B14_S3_SECRET="$(rand 30)" B14_ADMIN_PASSWORD="Adm-$(rand 12)"
export B14_CERTS="$TMP/certs"
mkdir -p "$B14_CERTS"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=b14-ca" -keyout "$TMP/ca.key" -out "$B14_CERTS/ca.crt" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes -subj "/CN=storage" -keyout "$B14_CERTS/private.key" -out "$TMP/storage.csr" >/dev/null 2>&1
printf 'subjectAltName=DNS:storage\n' >"$TMP/san.ext"
openssl x509 -req -in "$TMP/storage.csr" -CA "$B14_CERTS/ca.crt" -CAkey "$TMP/ca.key" -CAcreateserial -days 2 \
  -extfile "$TMP/san.ext" -out "$B14_CERTS/public.crt" >/dev/null 2>&1
chmod 755 "$B14_CERTS"; chmod 644 "$B14_CERTS"/*
pass_if "test TLS certificates for the bucket server" '[ -s "$B14_CERTS/public.crt" ] && [ -s "$B14_CERTS/ca.crt" ]'
SC=(docker compose -f scripts/b14/compose.yml)
NET=alq-b14_default
EDGE="https://localhost:$B14_EDGE_PORT"
"${SC[@]}" down -v --remove-orphans >/dev/null 2>&1
step "stack: start postgres, redis, rustfs + storage (TLS)" "${SC[@]}" up -d --wait postgres redis rustfs storage
rcl=(-e RCLONE_CONFIG=/dev/null -e RCLONE_CONFIG_DST_TYPE=s3 -e RCLONE_CONFIG_DST_PROVIDER=Other
     -e RCLONE_CONFIG_DST_ENDPOINT=https://storage:9000 -e RCLONE_CONFIG_DST_REGION=us-east-1
     -e RCLONE_CONFIG_DST_ACCESS_KEY_ID="$B14_S3_KEY" -e RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$B14_S3_SECRET"
     -e RCLONE_CONFIG_DST_FORCE_PATH_STYLE=true -e RCLONE_CA_CERT=/certs/ca.crt -v "$B14_CERTS/ca.crt:/certs/ca.crt:ro")
docker run --rm --network "$NET" "${rcl[@]}" alq-ops:b14 sh -c 'for i in $(seq 1 30); do rclone mkdir dst:student-photos 2>/dev/null && rclone mkdir dst:db-backups && rclone lsd dst: && exit 0; sleep 2; done; rclone lsd dst:; exit 1' >"$TMP/mb.log" 2>&1; mbx=$?
cat "$TMP/mb.log"
pass_if "buckets student-photos and db-backups created over TLS (rclone, test CA)" '[ "$mbx" = "0" ] && grep -q "student-photos" "$TMP/mb.log" && grep -q "db-backups" "$TMP/mb.log"' "$(tail -3 "$TMP/mb.log" | tr '\n' ' ')"
pgp() { "${SC[@]}" exec -T postgres psql -q -v ON_ERROR_STOP=1 -At -U postgres -d "${PGDB:-railway}" "$@"; }

# Pre-deploy (Railway runs it before every deploy): twice = idempotent
"${SC[@]}" run --rm --no-deps api node /opt/db/scripts/deploy-db.mjs >"$TMP/pre1.log" 2>&1; p1=$?
"${SC[@]}" run --rm --no-deps api node /opt/db/scripts/deploy-db.mjs >"$TMP/pre2.log" 2>&1; p2=$?
tail -n 8 "$TMP/pre1.log"; tail -n 4 "$TMP/pre2.log"
pass_if "pre-deploy #1: all migrations applied on an empty Postgres 18, role alq_app, admin created" '[ "$p1" = "0" ] && grep -q "successfully applied" "$TMP/pre1.log" && grep -q "role alq_app ready" "$TMP/pre1.log" && grep -q "system admin created" "$TMP/pre1.log" && grep -q "demo data skipped" "$TMP/pre1.log"'
pass_if "pre-deploy #2: idempotent (no pending migrations, admin already present)" '[ "$p2" = "0" ] && grep -q "No pending migrations" "$TMP/pre2.log" && grep -q "already present" "$TMP/pre2.log"'
pass_if "pre-deploy logs contain no secrets" '! grep -qF "$B14_APP_DB_PASSWORD" "$TMP/pre1.log" "$TMP/pre2.log" && ! grep -qF "$B14_ADMIN_PASSWORD" "$TMP/pre1.log" "$TMP/pre2.log" && ! grep -qF "$B14_PG_PASSWORD" "$TMP/pre1.log" "$TMP/pre2.log"'
row="$(pgp -c "SELECT concat_ws('|', rolsuper, rolbypassrls, rolcreatedb, rolcreaterole) FROM pg_roles WHERE rolname='alq_app'")"
admin="$(pgp -c "SELECT concat_ws('|', role, must_change_password) FROM users WHERE username='admin@academia.example.com'")"
pass_if "alq_app = no superuser, no BYPASSRLS (B39), no createdb/createrole; admin SYSTEM_ADMIN must change password" '[ "$row" = "f|f|f|f" ] && [ "$admin" = "SYSTEM_ADMIN|t" ]' "role=$row admin=$admin"
asapp() { "${SC[@]}" exec -T -e PGPASSWORD="$B14_APP_DB_PASSWORD" postgres psql -q -At -h 127.0.0.1 -U alq_app -d railway -c "$1" 2>&1; }
r1="$(asapp 'SELECT count(*) FROM users')"; r2="$(asapp 'CREATE TABLE b14_x(a int)')"; r3="$(asapp 'TRUNCATE audit_logs')"
r4="$(asapp 'SELECT count(*) FROM _prisma_migrations')"; r5="$(asapp 'SELECT rolpassword FROM pg_authid LIMIT 1')"
pass_if "alq_app can read but not create tables, truncate, read migrations or pg_authid" '[ "$r1" = "1" ] && [[ $r2 == *"permission denied"* ]] && [[ $r3 == *"permission denied"* ]] && [[ $r4 == *"permission denied"* ]] && [[ $r5 == *"permission denied"* ]]' "users=$r1 | $r2 | $r3 | $r4 | $r5"

step "stack: start api, web, edge, landing" "${SC[@]}" up -d --wait api web edge landing
# The containers have no healthcheck: wait (like Railway's healthcheck) until the web answers
# and the API behind it is ready (it starts a few seconds after the web).
ready=""
for _ in $(seq 1 60); do
  ready="$(curl -sk "$EDGE/api/v1/health/ready")"
  [[ $ready == *'"status":"up"'* ]] && break
  sleep 1
done
pass_if "through the edge: /healthz 200 and API ready (database + redis up over the private network)" '[ "$(curl -sk -o /dev/null -w "%{http_code}" "$EDGE/healthz")" = "200" ] && [[ $ready == *"\"database\":{\"status\":\"up\""* ]] && [[ $ready == *"\"redis\":{\"status\":\"up\""* ]]' "$ready"
pub_api="$(docker port "$("${SC[@]}" ps -q api)" 2>&1)"
pass_if "api has no published port (private only)" '[ -z "$pub_api" ]' "$pub_api"
hdr="$(curl -sk -D - -o /dev/null "$EDGE/ingresar")"
pass_if "web headers: CSP with img-src of the bucket, X-Robots-Tag noindex, nosniff, DENY" '[[ $hdr == *"img-src '"'"'self'"'"' data: blob: https://storage:9000"* ]] && grep -qi "x-robots-tag: noindex, nofollow" <<<"$hdr" && grep -qi "x-content-type-options: nosniff" <<<"$hdr" && grep -qi "x-frame-options: DENY" <<<"$hdr"'

# Login through the edge, with forged client-IP headers that the edge must overwrite
code="$(curl -sk -o "$TMP/login.json" -D "$TMP/login.h" -w '%{http_code}' -H 'content-type: application/json' \
  -H "Origin: $EDGE" -H 'X-Real-IP: 6.6.6.6' -H 'X-Forwarded-For: 6.6.6.6, 7.7.7.7' \
  -d "{\"username\":\"admin@academia.example.com\",\"password\":\"$B14_ADMIN_PASSWORD\"}" "$EDGE/api/v1/auth/login")"
ck="$(grep -ic '^set-cookie: alq_.*; HttpOnly; Secure; SameSite=Lax' "$TMP/login.h")"
pass_if "admin login via the edge: 200, both cookies HttpOnly + Secure + SameSite=Lax" '[ "$code" = "200" ] && [ "$ck" = "2" ]' "got $code cookies=$ck"
ip="$(pgp -c "SELECT ip FROM audit_logs WHERE action='LOGIN' ORDER BY created_at DESC LIMIT 1")"
pass_if "client IP in the audit = the edge peer, never the forged 6.6.6.6/7.7.7.7 (CLIENT_IP_HEADER=x-real-ip)" '[ -n "$ip" ] && [ "$ip" != "6.6.6.6" ] && [ "$ip" != "7.7.7.7" ] && [[ $ip =~ ^[0-9a-f.:]+$ ]]' "ip=$ip"
code="$(curl -sk -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -H 'Origin: https://evil.example' \
  -d '{"username":"x@example.com","password":"nope-nope-nope"}' "$EDGE/api/v1/auth/login")"
pass_if "cross-origin POST through the edge -> 403 (Origin guard with APP_URL)" '[ "$code" = "403" ]' "got $code"

# S3 driver against a real signature-checking server (RustFS over TLS, CA via NODE_EXTRA_CA_CERTS)
"${SC[@]}" exec -T api node --input-type=module -e '
const { S3ObjectStorage } = await import("/app/dist/infra/storage/s3-storage.js");
const e = process.env;
const s = new S3ObjectStorage({ endpoint: e.S3_ENDPOINT, bucket: e.S3_BUCKET, region: e.S3_REGION, accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY, urlStyle: e.S3_URL_STYLE });
const key = "students/0193a6f2-1c2d-7e3f-8a4b-5c6d7e8f9a0b/0193a6f2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.webp";
const body = Buffer.from("RIFF0000WEBPVP8 verify-b14");
await s.put(key, body, "image/webp");
const url = await s.signedUrl(key, 60);
const got = await fetch(url);
const same = Buffer.from(await got.arrayBuffer()).equals(body);
const forged = await fetch(url.replace(/X-Amz-Signature=[0-9a-f]{4}/, "X-Amz-Signature=0000"));
const bare = await fetch(url.split("?")[0]);
await s.remove([key, key]);
const after = await fetch(await s.signedUrl(key, 60));
console.log(`S3 put=ok get=${got.status} same=${same} type=${got.headers.get("content-type")} forged=${forged.status} unsigned=${bare.status} afterDelete=${after.status}`);
' >"$TMP/s3.log" 2>&1
cat "$TMP/s3.log"
pass_if "S3 driver on RustFS (TLS): signed PUT, presigned GET returns the bytes, forged/unsigned 403, delete twice ok then 404" 'grep -q "S3 put=ok get=200 same=true type=image/webp forged=403 unsigned=403 afterDelete=404" "$TMP/s3.log"'

# Cron services (ops image) over the private network
opsrun() { docker run --rm --network "$NET" -e API_INTERNAL_URL=http://api.railway.internal:4000 "$@"; }
for job in billing maintenance reminders; do
  opsrun -e CRON_SECRET="$B14_CRON_SECRET" alq-ops:b14 ops.sh "$job" >"$TMP/cron.log" 2>&1; c=$?
  pass_if "cron $job: HTTP 200, exit 0, secret not printed" '[ "$c" = "0" ] && grep -q "HTTP 200" "$TMP/cron.log" && ! grep -qF "$B14_CRON_SECRET" "$TMP/cron.log"' "$(tail -2 "$TMP/cron.log" | tr '\n' ' ')"
done
opsrun -e CRON_SECRET="wrong-$(rand 30)" alq-ops:b14 ops.sh billing >"$TMP/cron.log" 2>&1; c=$?
pass_if "cron with a wrong secret: HTTP 401 and a failed run (exit != 0)" '[ "$c" != "0" ] && grep -q "HTTP 401" "$TMP/cron.log"'

# Backup -> bucket -> restore into a clean database: same data
bk=(-e DIRECT_URL="postgresql://postgres:$B14_PG_PASSWORD@postgres:5432/railway" -e BACKUP_S3_ENDPOINT=https://storage:9000
    -e BACKUP_S3_BUCKET=db-backups -e BACKUP_S3_REGION=us-east-1 -e BACKUP_S3_ACCESS_KEY_ID="$B14_S3_KEY"
    -e BACKUP_S3_SECRET_ACCESS_KEY="$B14_S3_SECRET" -e BACKUP_S3_PATH_STYLE=true -e RCLONE_CA_CERT=/certs/ca.crt
    -v "$B14_CERTS/ca.crt:/certs/ca.crt:ro")
docker run --rm --network "$NET" "${bk[@]}" alq-ops:b14 ops.sh backup >"$TMP/backup.log" 2>&1; c=$?
tail -n 6 "$TMP/backup.log"
pass_if "backup: pg_dump 18 -> db-backups bucket, retention step, exit 0, no secrets printed" '[ "$c" = "0" ] && grep -q "backup: OK" "$TMP/backup.log" && ! grep -qF "$B14_PG_PASSWORD" "$TMP/backup.log" && ! grep -qF "$B14_S3_SECRET" "$TMP/backup.log"'
pgp -c "CREATE DATABASE restore_check" >/dev/null 2>&1
docker run --rm --network "$NET" "${bk[@]}" --entrypoint bash alq-ops:b14 -c '
  export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_DST_TYPE=s3 RCLONE_CONFIG_DST_PROVIDER=Other RCLONE_CONFIG_DST_ENDPOINT="$BACKUP_S3_ENDPOINT" \
    RCLONE_CONFIG_DST_REGION="$BACKUP_S3_REGION" RCLONE_CONFIG_DST_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID" \
    RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY" RCLONE_CONFIG_DST_FORCE_PATH_STYLE=true
  key="$(rclone lsf -R --files-only dst:db-backups | sort | tail -1)"
  rclone copyto "dst:db-backups/$key" /tmp/r.dump && pg_restore --no-owner --exit-on-error --dbname="${DIRECT_URL%/*}/restore_check" /tmp/r.dump && echo "restored $key"' >"$TMP/restore.log" 2>&1; c=$?
tail -n 3 "$TMP/restore.log"
q="SELECT concat_ws('|', (SELECT count(*) FROM pg_tables WHERE schemaname='public'), (SELECT count(*) FROM users), (SELECT count(*) FROM audit_logs), (SELECT count(*) FROM _prisma_migrations))"
a="$(pgp -c "$q")"; b="$(PGDB=restore_check pgp -c "$q" 2>&1)"
pass_if "restore of the dump into a clean Postgres 18 database: same tables and rows" '[ "$c" = "0" ] && [ -n "$a" ] && [ "$a" = "$b" ]' "live=$a restored=$b"

# Landing image: published WITHOUT indexing by default
L="http://127.0.0.1:$B14_LANDING_PORT"
robots="$(curl -s "$L/robots.txt")"; home="$(curl -s "$L/")"
pass_if "landing (default build): robots Disallow /, home noindex, served by Caddy" '[[ $robots == *"Disallow: /"* ]] && [[ $home == *"<meta name=\"robots\" content=\"noindex, nofollow\""* ]]' "$(echo "$robots" | tr '\n' ' ')"

echo "--- api log (last 15 lines)"; "${SC[@]}" logs --no-color --tail 15 api 2>&1 | cut -c1-220
"${SC[@]}" logs --no-color api web >"$TMP/stack.log" 2>&1
leak=0
for s in "$B14_ADMIN_PASSWORD" "$B14_APP_DB_PASSWORD" "$B14_PG_PASSWORD" "$B14_JWT_SECRET" "$B14_CRON_SECRET" "$B14_S3_SECRET" "$B14_QR_KEY" "alq_at=" "alq_rt="; do
  grep -qF "$s" "$TMP/stack.log" && { echo "!! stack log contains: ${s:0:4}…"; leak=1; }
done
pass_if "api/web logs contain no secrets, passwords or cookies" '[ "$leak" = "0" ]'
"${SC[@]}" down -v --remove-orphans >/dev/null 2>&1
fi

if want 9; then
section "9. STATIC SAFETY CHECKS + LANDING EXPORT + AUDIT"
pass_if "no railway.json / railway.toml (Config as Code is deprecated for new services)" '[ -z "$(git ls-files -co --exclude-standard | grep -E "(^|/)railway\.(json|toml)$")" ]'
pass_if "roles.sql: no superuser, NOBYPASSRLS for alq_app (B39), DML only, migrations table revoked, password from a session setting" 'R=$DBP/prisma/deploy/roles.sql; grep -q "NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS" $R && grep -q "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES" $R && grep -q "REVOKE ALL ON TABLE public._prisma_migrations FROM alq_app" $R && grep -q "current_setting(.alq.app_password." $R && ! grep -qiE "GRANT (ALL|TRUNCATE|CREATE)" $R'
pass_if "deploy-db: password as a bound parameter, demo never seeded, failure = exit 1" 'D=$DBP/scripts/deploy-db.mjs; grep -qF "set_config('"'"'alq.app_password'"'"', \$1, true)" $D && grep -q "SEED_DEMO: .false." $D && grep -q "process.exit(1)" $D'
pass_if "ops.sh: the cron secret goes through stdin (-H @-), never on the command line" 'grep -qF "printf '"'"'Authorization: Bearer %s\\n'"'"' \"\$CRON_SECRET\" | curl" docker/ops/ops.sh && ! grep -qE "curl[^|]*Bearer" docker/ops/ops.sh'
pass_if "env schema: production requires s3 and https endpoint; redis:// only on *.railway.internal; CLIENT_IP_HEADER enum" 'S=$API/src/infra/config; grep -q "must be s3 in production" $S/env.storage.ts && grep -q "must use https in production" $S/env.storage.ts && grep -q "endsWith(.\.railway\.internal.)" $S/env.storage.ts && grep -q "isRailwayPrivateHost(env.REDIS_URL)" $S/env.schema.ts && grep -q "CLIENT_IP_HEADER: z.enum(\[.x-real-ip.\])" $S/env.schema.ts'
pass_if "only dependency-file change: the db:deploy:prod script" 'git diff --quiet HEAD -- pnpm-lock.yaml pnpm-workspace.yaml package.json apps/*/package.json packages/shared/package.json packages/email/package.json packages/config/package.json && [ "$(git diff HEAD -- $DBP/package.json | grep -E "^[+-] " | tr -d " ")" = "+\"db:deploy:prod\":\"nodescripts/deploy-db.mjs\"," ]'
pass_if "no migration changes" 'git diff --quiet HEAD -- $DBP/prisma/migrations $DBP/prisma/schema.prisma && [ -z "$(git ls-files -o --exclude-standard $DBP/prisma/migrations)" ]'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public unchanged (auth, health, local storage, cron controllers)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts " ]' "$pub"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "CI: Postgres 18 in both jobs, standalone server in e2e, docker job" 'C=.github/workflows/ci.yml; [ "$(grep -c "postgres:18-alpine" $C)" = "2" ] && ! grep -q "postgres:17" $C && grep -q "standalone/apps/web/server.js" $C && grep -qE "^  docker:" $C'
rm -rf apps/landing/out
step "landing build (default = noindex)" env NEXT_PUBLIC_SITE_URL=https://academia.example.com pnpm --filter @alq/landing build
pass_if "landing default export: robots Disallow, every page noindex" 'grep -q "Disallow: /" apps/landing/out/robots.txt && [ -z "$(grep -L "content=\"noindex, nofollow\"" $(find apps/landing/out -name "*.html"))" ]'
rm -rf apps/landing/out
step "landing build (NEXT_PUBLIC_SITE_INDEXING=on)" env NEXT_PUBLIC_SITE_URL=https://academia.example.com NEXT_PUBLIC_SITE_INDEXING=on pnpm --filter @alq/landing build
node scripts/check-landing-export.mjs apps/landing/out https://academia.example.com | tee "$TMP/chk"
pass_if "landing with indexing on: all F14 export checks pass" '[ -s "$TMP/chk" ] && ! grep -q "^FAIL" "$TMP/chk"'
rm -rf apps/landing/out
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
