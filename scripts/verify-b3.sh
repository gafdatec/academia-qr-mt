#!/usr/bin/env bash
# =============================================================================
# B3 verification (API core: config, logger, Prisma/Redis, RFC 9457 errors, health, Swagger),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b3.sh 2>&1 | tee verify-b3.log
# Read-only for source code. It deletes build artifacts and node_modules, RESETS the test
# database (academia_qr_test) and starts the built API on port 4099 for a smoke test.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SMOKE_PORT=4099
BASE="http://127.0.0.1:$SMOKE_PORT"

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
pass_if() { if eval "$2"; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1"); fi; }

# step <label> <command...> : runs, shows last 30 lines, records PASS/FAIL
step() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  # turbo exits 0 when no task ran; pnpm --filter exits 0 when nothing matched -> failures
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched|None of the selected packages has a' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
  return 0
}

env_value() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'; }

section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -5; echo; git status --short

section "2. B3 FILES + ENV"
for f in $API/src/infra/config/env.schema.ts $API/src/infra/config/config.module.ts \
         $API/src/infra/logger/logger.options.ts $API/src/infra/prisma/prisma.service.ts \
         $API/src/infra/redis/redis.service.ts $API/src/infra/http/configure-app.ts \
         $API/src/infra/http/body-parser-errors.ts $API/src/infra/http/swagger.ts \
         $API/src/common/errors/app.exception.ts $API/src/common/errors/problem.mapper.ts \
         $API/src/common/errors/problem-details.filter.ts $API/src/common/errors/validation.pipe.ts \
         $API/src/modules/health/health.service.ts $API/test/http-core.e2e-spec.ts \
         packages/shared/src/errors.ts docs/modules/b3-api-core.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for k in APP_URL DATABASE_URL REDIS_URL; do
  if [ -n "$(env_value "$k" "$API/.env")" ]; then echo "ok  $k set in $API/.env"; else SUMMARY+=("FAIL  $k missing in $API/.env"); fi
done
echo "files over 300 lines in $API/src:"
big="$(find $API/src -name '*.ts' -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "${big:-(none)}"
pass_if "api source files < 300 lines" '[ -z "$big" ]'

section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
step "build (root)"            pnpm build
# B2.1 regression: one turbo run from an empty generated client, prisma generate exactly once
rm -rf packages/database/src/generated packages/*/dist apps/*/dist .turbo
step "race check (turbo build+typecheck+test)" pnpm turbo run build typecheck test
if [ "$(sed 's/\x1b\[[0-9;]*m//g' "$TMP/out" | grep -c 'Generated Prisma Client')" != "1" ]; then SUMMARY+=("FAIL  race check: prisma generate must run exactly once"); fi

section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
pnpm db:ps

section "5. DATABASE REGRESSION (B2 integration tests, test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int

section "6. API E2E (real Postgres + Redis)"
step "api test:e2e"            pnpm --filter @alq/api --fail-if-no-match test:e2e
# Strip ANSI colours first (VS Code terminals make vitest print coloured summaries)
if sed 's/\x1b\[[0-9;]*m//g' "$TMP/out" | grep -qE 'Tests +15 passed \(15\)'; then
  SUMMARY+=("PASS  e2e: 15 tests"); else SUMMARY+=("FAIL  e2e: expected 15 passed tests"); fi

section "7. RUNTIME SMOKE (built API on :$SMOKE_PORT, dev config from $API/.env)"
if curl -s -o /dev/null "$BASE/api/v1/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  (cd $API && PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/api/v1/health" && break; sleep 0.5; done

  curl -s -D "$TMP/h1" "$BASE/api/v1/health" -o "$TMP/b1"; cat "$TMP/b1"; echo
  pass_if "smoke: liveness 200 ok" 'head -1 "$TMP/h1" | grep -q " 200" && grep -q "\"status\":\"ok\"" "$TMP/b1"'
  pass_if "smoke: x-request-id + nosniff + no x-powered-by" 'grep -qi "^x-request-id: " "$TMP/h1" && grep -qi "^x-content-type-options: nosniff" "$TMP/h1" && ! grep -qi "^x-powered-by" "$TMP/h1"'

  curl -s "$BASE/api/v1/health/ready" -o "$TMP/b2"; cat "$TMP/b2"; echo
  pass_if "smoke: readiness ok (db up, redis up)" 'grep -q "\"status\":\"ok\"" "$TMP/b2"'

  curl -s -D "$TMP/h3" "$BASE/api/v1/nope?dni=70000001" -o "$TMP/b3"; cat "$TMP/b3"; echo
  pass_if "smoke: 404 problem+json without query echo" 'grep -qi "^content-type: application/problem+json" "$TMP/h3" && grep -q "\"code\":\"NOT_FOUND\"" "$TMP/b3" && ! grep -q 70000001 "$TMP/b3"'

  curl -s -X POST -H 'content-type: application/json' -d '{"dni": 7000' "$BASE/api/v1/nope" -o "$TMP/b4"; cat "$TMP/b4"; echo
  pass_if "smoke: malformed JSON -> MALFORMED_JSON, body not echoed" 'grep -q "\"code\":\"MALFORMED_JSON\"" "$TMP/b4" && ! grep -q 7000 "$TMP/b4"'

  code_docs="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/docs/openapi.json")"
  echo "GET /api/docs/openapi.json -> $code_docs"
  pass_if "smoke: Swagger served in development" '[ "$code_docs" = "200" ]'

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 15 lines)"; tail -n 15 "$TMP/api.log"
  pass_if "smoke: logs do not contain the query string / DNI" '! grep -q 70000001 "$TMP/api.log"'
fi

section "8. CONFIG FAIL-FAST (run from an empty dir: no .env, explicit env only)"
(cd "$TMP" && env -i PATH="$PATH" HOME="$HOME" NODE_ENV=development APP_URL=ftp://x \
  DATABASE_URL='mysql://u:SUPERSECRET@h/db' node "$ROOT/$API/dist/main.js") >"$TMP/cfg1" 2>&1; c1=$?
cat "$TMP/cfg1"; echo "[exit $c1]"
pass_if "config: invalid env exits 1 listing keys" '[ "$c1" -eq 1 ] && grep -q "Invalid environment configuration" "$TMP/cfg1" && grep -q "REDIS_URL: is required" "$TMP/cfg1"'
pass_if "config: secrets never printed" '! grep -q SUPERSECRET "$TMP/cfg1"'
(cd "$TMP" && env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production APP_URL=https://asistencia.example.com \
  DATABASE_URL='postgresql://u:p@db.example.com:6543/postgres' REDIS_URL='redis://h:6379' SWAGGER_ENABLED=true \
  node "$ROOT/$API/dist/main.js") >"$TMP/cfg2" 2>&1; c2=$?
cat "$TMP/cfg2"; echo "[exit $c2]"
pass_if "config: production requires rediss:// and forbids Swagger" '[ "$c2" -eq 1 ] && grep -q "REDIS_URL: must use TLS" "$TMP/cfg2" && grep -q "SWAGGER_ENABLED: Swagger must not be enabled in production" "$TMP/cfg2"'

section "9. DEPENDENCIES + SAFETY"
step "pnpm audit --prod"       pnpm audit --prod
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "generated Prisma client not tracked" '! git ls-files | grep -q "src/generated"'
grep -n 'redis\|REDIS_URL\|test:e2e' .github/workflows/ci.yml
pass_if "CI has Redis service + api e2e" 'grep -q "image: redis:8-alpine" .github/workflows/ci.yml && grep -q "REDIS_URL" .github/workflows/ci.yml && grep -q "test:e2e" .github/workflows/ci.yml'
pass_if "Swagger loaded only by dynamic import" '! grep -rn "from .@nestjs/swagger." $API/src && grep -q "import(.@nestjs/swagger.)" $API/src/infra/http/swagger.ts'
pass_if "no CORS enabled" '! grep -rn "enableCors" $API/src'

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
