#!/usr/bin/env bash
# =============================================================================
# B16 verification (deleting a student removes the photo; maintenance retries, decision 30),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b16.sh 2>&1 | tee verify-b16.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), checks the DEV database for drift (no migration in B16), RESETS the
# TEST database (via test:int), runs the e2e suite on the TEST database and starts the built API
# on a free port (4097-4099 first; Kilo Code holds 4096) against the TEST database.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
ST=$API/src/modules/students
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
SMOKE_PORT="${VERIFY_SMOKE_PORT:-}"
if [ -z "$SMOKE_PORT" ]; then
  for p in 4097 4098 4099 4095; do port_busy "$p" || { SMOKE_PORT=$p; break; }; done
  SMOKE_PORT="${SMOKE_PORT:-4097}"
fi
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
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
echo; git log --oneline -3; echo; git status --short
pass_if "HEAD is 80ac009 (B14) with B16 applied on top" '[ "$(git rev-parse --short=7 HEAD)" = "80ac009" ] && [ -f $ST/deleted-photo-purger.ts ]'
fi

if want 2; then
section "2. B16 FILES"
for f in $ST/deleted-photo-purger.ts $ST/deleted-photo-purger.spec.ts $API/test/b16-photo-purge.e2e-spec.ts \
         docs/modules/b16-photo-purge.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
expected="$API/src/modules/notifications/maintenance.service.ts $API/src/modules/notifications/notifications.module.ts $ST/deleted-photo-purger.spec.ts $ST/deleted-photo-purger.ts $ST/student-lifecycle.service.ts $ST/students.module.ts $API/test/b16-photo-purge.e2e-spec.ts docs/ARQUITECTURA.md docs/deploy/railway.md docs/modules/b16-photo-purge.md packages/shared/src/notifications.ts scripts/verify-b16.sh "
pass_if "only the B16 files changed (no web, no migration, no dependencies)" '[ "$changed" = "$expected" ]' "$changed"
pass_if "ARQUITECTURA v2.27 (B16, decision 30, roadmap row; v2.26 note kept)" 'grep -q "Versión 2.27" docs/ARQUITECTURA.md && grep -q "Cambios v2.27 (B16)" docs/ARQUITECTURA.md && grep -q "Cambios v2.26 (B14)" docs/ARQUITECTURA.md && grep -q "^30\. \*\*Eliminar alumno borra su foto\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*B16\*\* |" docs/ARQUITECTURA.md'
pass_if "railway.md: cron-maintenance also removes photos of deleted students" 'grep -q "deletedStudentPhotosRemoved" docs/deploy/railway.md'
big="$(find $API/src $API/test packages/shared/src \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it=$(grep -cE '^\s*it\(' $ST/deleted-photo-purger.spec.ts $API/test/b16-photo-purge.e2e-spec.ts | awk -F: '{s+=$2} END {print s}')
pass_if "B16 specs (unit + e2e) have >= 8 tests" '[ "${n_it:-0}" -ge 8 ]' "found $n_it"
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
for pair in "@alq/api:173" "@alq/shared:160" "@alq/web:593" "@alq/email:7" "@alq/landing:50"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: deleted-photo-purger.spec ran" 'nocolor "$TMP/out" | grep -q "deleted-photo-purger.spec.ts"'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (no migration in B16: drift must stay empty)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy up to date" 'grep -qE "successfully applied|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 54; then SUMMARY+=("PASS  test:int all passed, >= 54 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 54, all passed)"); fi
fi

if want 6; then
section "6. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 283; then SUMMARY+=("PASS  e2e all passed, >= 283 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 283, all passed)"); fi
for f in b16-photo-purge student-photos students notifications-jobs guardians; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f.e2e-spec.ts"'
done
fi

if want 7; then
section "7. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database, local storage)"
pgq() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; }
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)
TS="$(date +%s)"
SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
QRK="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
if curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  STORE="$TMP/storage"; mkdir -p "$STORE"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$STORE" STORAGE_PHOTOS_BUCKET=student-photos \
     QR_SIGNING_PRIVATE_KEY="$QRK" CRON_SECRET="$SECRET" MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=false \
     MAILTRAP_API_TOKEN= MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= MAIL_FROM_NAME= MAIL_REPLY_TO= \
     EMAIL_ENABLED_TEMPLATES= exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done
  pass_if "built API boots (no module cycle: NotificationsModule -> StudentsModule)" 'curl -s -o /dev/null "$BASE/health"' "$(tail -5 "$TMP/api.log" | tr '\n' ' ')"

  SITE="$(sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', :'n', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="ZS-$((RANDOM % 900 + 100))" -v n="Smoke Dieciseis $TS")"
  doc() { printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 90000000 + 10000000 )); }
  mkstudent() {  # mkstudent <deleted?> -> "id key"
    local id key
    id="$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"
    key="students/$id/$(node -e 'process.stdout.write(require("node:crypto").randomUUID())').jpg"
    sql "INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, photo_path, updated_at, deleted_at) VALUES (:'i', :'s', 'Smoke', :'l', :'d', '2015-04-10', '2025-02-03', :'k', now(), CASE WHEN :'x' = 'y' THEN now() ELSE NULL END);" \
      -v i="$id" -v s="$SITE" -v l="Dieciseis$TS" -v d="$(doc)" -v k="$key" -v x="$1" >/dev/null
    mkdir -p "$STORE/student-photos/students/$id"; printf '\xff\xd8\xff\xe0smoke' >"$STORE/student-photos/$key"
    echo "$id $key"
  }
  read -r DEAD DEAD_KEY < <(mkstudent y)
  read -r LIVE LIVE_KEY < <(mkstudent n)
  pass_if "smoke: fixtures (site, deleted student with photo, live student with photo)" '[ -n "$SITE" ] && [ -f "$STORE/student-photos/$DEAD_KEY" ] && [ -f "$STORE/student-photos/$LIVE_KEY" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"

  c0="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer wrong-secret-0123456789abcdefghijklmn" "$BASE/cron/maintenance")"
  c1="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer $SECRET" "$BASE/cron/maintenance")"
  n1="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1])).deletedStudentPhotosRemoved))' "$TMP/res.json" 2>/dev/null)"
  pass_if "cron/maintenance: wrong secret 401; with secret 200 and deletedStudentPhotosRemoved >= 1" '[ "$c0" = "401" ] && [ "$c1" = "200" ] && [ "${n1:-0}" -ge 1 ] 2>/dev/null' "got $c0 / $c1 removed=$n1"
  rows="$(sql "SELECT concat_ws('|', (SELECT photo_path IS NULL FROM students WHERE id = :'d'), (SELECT photo_path = :'k' FROM students WHERE id = :'l'), (SELECT count(*) FROM audit_logs WHERE entity = 'student' AND entity_id = :'d' AND action = 'UPDATE' AND actor_id IS NULL AND after->>'photo' = 'removed: student deleted'));" -v d="$DEAD" -v l="$LIVE" -v k="$LIVE_KEY")"
  pass_if "deleted student: reference cleared + 1 system audit row; live student untouched" '[ "$rows" = "t|t|1" ]' "got $rows"
  pass_if "object of the deleted student removed; live student's object kept" '[ ! -e "$STORE/student-photos/$DEAD_KEY" ] && [ -f "$STORE/student-photos/$LIVE_KEY" ]'
  c2="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer $SECRET" "$BASE/cron/maintenance")"
  again="$(sql "SELECT count(*) FROM audit_logs WHERE entity = 'student' AND entity_id = :'d' AND action = 'UPDATE';" -v d="$DEAD")"
  pass_if "second run: 200, nothing new for that student (idempotent)" '[ "$c2" = "200" ] && [ "$again" = "1" ]' "got $c2 audits=$again"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api.log"
  leak=0
  for s in "$SECRET" "$DEAD" "$LIVE" "$DEAD_KEY" "Dieciseis$TS" "$QRK"; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no secret, student ids, object keys or names" '[ "$leak" = "0" ]'
  sql "UPDATE students SET deleted_at = now() WHERE site_id = :'s' AND deleted_at IS NULL;" -v s="$SITE" >/dev/null
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 8; then
section "8. STATIC SAFETY CHECKS"
P=$ST/deleted-photo-purger.ts
pass_if "purger: object removed BEFORE the reference is cleared" '[ "$(grep -n "storage.remove" $P | head -1 | cut -d: -f1)" -lt "$(grep -n "updateMany" $P | head -1 | cut -d: -f1)" ]'
pass_if "purger: update only where photoPath = the deleted key; audit actor = system (null)" 'grep -q "photoPath: row.key" $P && grep -q "userId: null, role: null" $P && grep -q "removed: student deleted" $P'
pass_if "purger: bucket failure only logs a count (no keys, ids or error text)" 'grep -q "could not delete \${found.length} photo object(s)" $P && ! grep -nE "logger\.(warn|log|error)\(.*(key|row\.id|error|cause)" $P'
pass_if "purger: candidates are deleted students only, batch limit, oldest first" 'grep -q "deletedAt: { not: null }" $P && grep -q "PHOTO_PURGE_BATCH = 200" $P && grep -q "orderBy: { deletedAt: .asc. }" $P'
L=$ST/student-lifecycle.service.ts
pass_if "lifecycle: purge after the commit (outside the transaction), never 500 for a committed delete" 'awk "/async remove/,/async restore/" $L | grep -q "await this.photos.purge(\[id\])" && [ "$(awk "/async remove/,/async restore/" $L | grep -n "this.photos.purge" | cut -d: -f1)" -gt "$(awk "/async remove/,/async restore/" $L | grep -n "^    });" | head -1 | cut -d: -f1)" ] && grep -q "scheduled for removal" $L'
pass_if "restore unchanged by B16 (no photo logic)" '! awk "/async restore/,/private record/" $L | grep -qi "photo"'
pass_if "modules: purger provided + exported; Notifications imports Students; Students does not import Notifications" 'grep -q "exports: \[StudentGuardiansService, DeletedPhotoPurger\]" $ST/students.module.ts && grep -q "imports: \[AuditModule, StudentsModule\]" $API/src/modules/notifications/notifications.module.ts && ! grep -rq "NotificationsModule" $ST'
pass_if "maintenance returns deletedStudentPhotosRemoved; shared DTO has it" 'grep -q "deletedStudentPhotosRemoved = await this.photos.purge()" $API/src/modules/notifications/maintenance.service.ts && grep -q "deletedStudentPhotosRemoved: number" packages/shared/src/notifications.ts'
pass_if "no migration and previous migrations untouched" '[ -z "$(git status --short $DBP)" ]'
pass_if "every raw query parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public unchanged (auth, health, local storage, cron controllers)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts " ]' "$pub"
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
