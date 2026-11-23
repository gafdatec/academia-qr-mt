#!/usr/bin/env bash
# =============================================================================
# B20 verification (cleanup before the deploy, decision 43), run by the HUMAN from the repo root
# AFTER `bash apply-b20.sh`:
#   bash scripts/verify-b20.sh 2>&1 | tee verify-b20.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), RESETS the TEST database (via test:int), runs the e2e suite on the
# TEST database (b17-license twice, to prove it is idempotent) and starts the built API on a free
# port (4097-4099 first; Kilo Code holds 4096) against the TEST database.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
SMOKE_PORT="${VERIFY_SMOKE_PORT:-}"
if [ -z "$SMOKE_PORT" ]; then
  for p in 4097 4098 4099 4095; do port_busy "$p" || { SMOKE_PORT=$p; break; }; done
  SMOKE_PORT="${SMOKE_PORT:-4097}"
fi
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN="http://localhost:3000"
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7 8} "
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
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base 19aa7a9 (B19 closed), B20 applied on top and not committed" 'git merge-base --is-ancestor 19aa7a9 HEAD && [ -f $API/src/infra/redis/throttled-warn.ts ] && ! git ls-files --error-unmatch $API/src/infra/redis/throttled-warn.ts >/dev/null 2>&1'
fi

if want 2; then
section "2. B20 FILES"
for f in $API/src/common/auth/cron-auth.ts $API/src/common/auth/cron-auth.spec.ts \
         $API/src/infra/config/env.cron.spec.ts $API/src/infra/redis/throttled-warn.ts \
         $API/src/infra/redis/throttled-warn.spec.ts $API/src/modules/subscription/subscription.cache.spec.ts \
         $API/test/b20-cron-rotation.e2e-spec.ts docs/modules/b20-pre-deploy-cleanup.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b20\.sh|verify-b20\.log|b20\.patch)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/api/(src|test)/|apps/api/\.env\.example$|apps/web/src/app/\(admin\)/admin/alumnos/ficha/student-record\.spec\.tsx$|scripts/verify-b20\.sh$|docs/(ARQUITECTURA\.md|deploy/railway\.md|modules/b20-pre-deploy-cleanup\.md)$)' | grep -v '^$' || true)"
pass_if "only api, one web spec, verify script and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "no web source changed (only the spec)" '! echo "$changed" | tr " " "\n" | grep -E "^apps/web/" | grep -vq "\.spec\.tsx$"'
pass_if "ARQUITECTURA v2.35 (B20 note, roadmap row, decision 43; v2.34 note kept)" 'grep -q "Versión 2.35" docs/ARQUITECTURA.md && grep -q "Cambios v2.35 (B20)" docs/ARQUITECTURA.md && grep -q "Cambios v2.34 (B19)" docs/ARQUITECTURA.md && grep -q "Implementado en B20" docs/ARQUITECTURA.md && grep -q "^43\. \*\*Limpieza antes del despliegue" docs/ARQUITECTURA.md'
pass_if "railway.md: CRON_SECRET_PREVIOUS variable + rotation runbook" 'grep -q "| \`CRON_SECRET_PREVIOUS\` |" docs/deploy/railway.md && grep -q "authenticated with CRON_SECRET_PREVIOUS" docs/deploy/railway.md && grep -q "borrar \`CRON_SECRET_PREVIOUS\`" docs/deploy/railway.md'
pass_if ".env.example documents CRON_SECRET_PREVIOUS" 'grep -q "CRON_SECRET_PREVIOUS" $API/.env.example'
big="$(find $API/src $API/test \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "api source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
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
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:199" "@alq/shared:199" "@alq/web:775" "@alq/email:13" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in cron-auth.spec.ts env.cron.spec.ts throttled-warn.spec.ts subscription.cache.spec.ts student-record.spec.tsx; do
  pass_if "unit: $f ran" 'nocolor "$TMP/unit.out" | grep -q "$f"'
done
pass_if "web tests: no TypeError reading length in the output" '! nocolor "$TMP/unit.out" | grep -q "reading .length."'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (no new migration, no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
pass_if "no migration changed" '[ -z "$(git status --short $DBP/prisma)" ]'
fi

if want 5; then
section "5. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 68; then SUMMARY+=("PASS  test:int all passed, >= 68 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 68, all passed)"); fi
fi

if want 6; then
section "6. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 309; then SUMMARY+=("PASS  e2e all passed, >= 309 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 309, all passed)"); fi
for f in b20-cron-rotation b17-license b19-retention notifications-jobs; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f.e2e-spec.ts"'
done
# The same database again, without resetting it: before B20 "new profile data" failed here.
DATABASE_URL="$TEST_DB_URL" step "api e2e b17-license (2nd run, same db)" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default test/b17-license.e2e-spec.ts
if vitest_ok "$TMP/out" 8; then SUMMARY+=("PASS  b17-license idempotent: 2nd run all passed ($VITEST_LINE)"); else SUMMARY+=("FAIL  b17-license 2nd run -> $VITEST_LINE"); fi
fi

if want 7; then
section "7. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database)"
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)
rnd() { node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))'; }
NEW="$(rnd)"; OLD="$(rnd)"; QRK="$(rnd)"; JWT="$(rnd)$(rnd)"
boot() { # boot <log> <CRON_SECRET> <CRON_SECRET_PREVIOUS>
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" STORAGE_PHOTOS_BUCKET=student-photos \
     QR_SIGNING_PRIVATE_KEY="$QRK" CRON_SECRET="$2" CRON_SECRET_PREVIOUS="$3" JWT_ACCESS_SECRET="$JWT" \
     MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=false MAILTRAP_API_TOKEN= MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= \
     MAIL_FROM_NAME= MAIL_REPLY_TO= EMAIL_ENABLED_TEMPLATES= LICENSE_TOKEN= \
     exec node --env-file-if-exists=.env dist/main.js >"$1" 2>&1) &
  API_PID=$!
}
if curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  boot "$TMP/same.log" "$NEW" "$NEW"
  for _ in $(seq 1 20); do kill -0 "$API_PID" 2>/dev/null || break; sleep 0.5; done
  alive=0; kill -0 "$API_PID" 2>/dev/null && { alive=1; kill "$API_PID"; }; wait "$API_PID" 2>/dev/null
  pass_if "API refuses to boot with CRON_SECRET_PREVIOUS = CRON_SECRET (secret not echoed)" '[ "$alive" = 0 ] && grep -q "CRON_SECRET_PREVIOUS: must differ" "$TMP/same.log" && ! grep -qF -- "$NEW" "$TMP/same.log"' "$(tail -3 "$TMP/same.log" | tr '\n' ' ')"

  boot "$TMP/api.log" "$NEW" "$OLD"
  up=1; for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && { up=0; break; }; sleep 0.5; done
  pass_if "built API boots with CRON_SECRET + CRON_SECRET_PREVIOUS" '[ "$up" -eq 0 ]' "$(tail -3 "$TMP/api.log" | tr '\n' ' ')"
  cron() { curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Origin: $ORIGIN" "$@" "$BASE/cron/purge?dryRun=1"; }
  c_none="$(cron)"; c_bad="$(cron -H "Authorization: Bearer $(rnd)")"
  c_new="$(cron -H "Authorization: Bearer $NEW")"; c_old="$(cron -H "Authorization: Bearer $OLD")"
  pass_if "purge?dryRun=1: no secret 401, wrong 401, new 200, previous 200" '[ "$c_none $c_bad $c_new $c_old" = "401 401 200 200" ]' "got $c_none $c_bad $c_new $c_old"
  sleep 0.5
  n_prev="$(nocolor "$TMP/api.log" | grep -c "cron/purge: authenticated with CRON_SECRET_PREVIOUS")"
  pass_if "exactly one warning for the previous secret, naming the job" '[ "$n_prev" = "1" ]' "found $n_prev"
  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api.log"
  leak=0
  for s in "$NEW" "$OLD" "$QRK" "$JWT"; do grep -qF -- "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }; done
  pass_if "smoke: logs contain no secret" '[ "$leak" = "0" ]'
fi
fi

if want 8; then
section "8. STATIC SAFETY CHECKS"
calls="$(grep -rn "assertCronSecret(" $API/src --include='*.ts' | grep -v "export function" | grep -v "\.spec\.ts")"
echo "$calls"
pass_if "5 cron routes pass the config and their job name" '[ "$(echo "$calls" | grep -cE "assertCronSecret\(this\.config, req\.headers\.authorization, .cron/(billing|email|reminders|maintenance|purge).\)")" = 5 ] && [ "$(echo "$calls" | wc -l)" = 5 ]'
pass_if "cron-auth: both digests compared in constant time, nothing else compares secrets" '[ "$(grep -c "timingSafeEqual(given, digest(" $API/src/common/auth/cron-auth.ts)" = 2 ] && ! grep -rnE "CRON_SECRET(_PREVIOUS)? *(===|!==|==)" $API/src --include="*.ts" | grep -v "\.spec\.ts" | grep -v "env.schema.ts"'
pass_if "the warning never interpolates the secret" '! grep -nE "logger\.warn\(.*(previous|current|given|header)" $API/src/common/auth/cron-auth.ts'
pass_if "ThrottledWarn never logs error.message" '! grep -n "\.message" $API/src/infra/redis/throttled-warn.ts'
pass_if "sub:state: no silent catch left" '! grep -nE "catch \{" $API/src/modules/subscription/subscription.service.ts'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
