#!/usr/bin/env bash
# =============================================================================
# B19 verification (retention: anonymization 2 years after leaving, decision 42), run by the
# HUMAN from the repo root AFTER `bash apply-b19.sh`:
#   bash scripts/verify-b19.sh 2>&1 | tee verify-b19.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), applies the B19 migration to the DEV database (section 4), RESETS
# the TEST database (via test:int), runs the e2e suite on the TEST database and starts the built
# API on a free port (4097-4099 first; Kilo Code holds 4096) against the TEST database.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
RET=$API/src/modules/retention
MIG=$DBP/prisma/migrations/20261123000000_b19_retention/migration.sql
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
SMOKE_PORT="${VERIFY_SMOKE_PORT:-}"
if [ -z "$SMOKE_PORT" ]; then
  for p in 4097 4098 4099 4095; do port_busy "$p" || { SMOKE_PORT=$p; break; }; done
  SMOKE_PORT="${SMOKE_PORT:-4097}"
fi
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN="http://localhost:3000"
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
echo; git log --oneline -3; echo; git status --short | head -n 90
pass_if "base ef0e46f (F23 closed), B19 applied on top and not committed" 'git merge-base --is-ancestor ef0e46f HEAD && [ -f $RET/retention.service.ts ] && ! git ls-files --error-unmatch $RET/retention.service.ts >/dev/null 2>&1'
fi

if want 2; then
section "2. B19 FILES"
for f in $RET/retention.controller.ts $RET/retention.service.ts $RET/retention.service.spec.ts $RET/retention.db.ts \
         $RET/retention-notices.ts $RET/student-anonymizer.ts $RET/guardian-anonymizer.ts $RET/retention.module.ts \
         $MIG $DBP/test/b19-checks.int.spec.ts $API/test/b19-retention.e2e-spec.ts \
         packages/shared/src/retention.ts packages/shared/src/retention.spec.ts \
         packages/email/src/templates/retention-notice.tsx packages/email/src/retention-notice.spec.ts \
         docs/modules/b19-retention.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b19\.sh|verify-b19\.log|b19\.patch)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/api/(src|test)/|apps/api/\.env\.example$|packages/(shared|database|email)/|scripts/verify-b19\.sh$|docker/ops/ops\.sh$|docs/(ARQUITECTURA\.md|deploy/railway\.md|modules/b19-retention\.md)$|AGENTS\.md$|apps/web/src/lib/(api/errors|audit/labels|email-outbox/labels)\.ts$)' | grep -v '^$' || true)"
pass_if "only backend/shared/database/email/ops/docs changed (web: 3 label files)" '[ -z "$outside" ]' "$outside"
pass_if "no web screen changed" '! echo "$changed" | tr " " "\n" | grep -qE "^apps/web/src/(app|components)/"'
pass_if "ARQUITECTURA v2.34 (B19 note, roadmap row, decision 42; v2.33 note kept)" 'grep -q "Versión 2.34" docs/ARQUITECTURA.md && grep -q "Cambios v2.34 (B19)" docs/ARQUITECTURA.md && grep -q "Cambios v2.33 (F23)" docs/ARQUITECTURA.md && grep -q "Implementado en B19" docs/ARQUITECTURA.md && grep -q "^42\. \*\*Conservación y anonimización" docs/ARQUITECTURA.md'
pass_if "AGENTS.md: retention convention" 'grep -q "Retention (B19)" AGENTS.md'
pass_if "railway.md + ops.sh: cron-purge" 'grep -q "cron-purge" docs/deploy/railway.md && grep -q "purge) cron_job" docker/ops/ops.sh'
big="$(find $API/src $API/test packages/shared/src packages/email/src $DBP/test \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it=$(grep -cE '^\s*it(\.each\(.*\))?\(' $API/test/b19-retention.e2e-spec.ts)
pass_if "B19 e2e spec has >= 4 tests" '[ "${n_it:-0}" -ge 4 ]' "found $n_it"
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
for pair in "@alq/api:189" "@alq/shared:199" "@alq/web:775" "@alq/email:13" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in retention.service.spec.ts retention.spec.ts retention-notice.spec.ts notifications.spec.ts env.schema.spec.ts; do
  pass_if "unit: $f ran" 'nocolor "$TMP/out" | grep -q "$f"'
done
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (B19 migration, then no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied b19_retention (or already up to date)" 'grep -qE "20261123000000_b19_retention|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
step "db:status"               pnpm --filter @alq/database db:status
fi

if want 5; then
section "5. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 68; then SUMMARY+=("PASS  test:int all passed, >= 68 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 68, all passed)"); fi
pass_if "test:int ran b19-checks, b18-checks and security" 'nocolor "$TMP/out" | grep -q "b19-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "b18-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "security.int.spec.ts"'
fi

if want 6; then
section "6. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 307; then SUMMARY+=("PASS  e2e all passed, >= 307 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 307, all passed)"); fi
for f in b19-retention b16-photo-purge students-lifecycle guardians notifications-email; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f.e2e-spec.ts"'
done
fi

if want 7; then
section "7. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database)"
pgq() {
  if command -v psql >/dev/null 2>&1; then psql "$TEST_DB_URL" -q -v ON_ERROR_STOP=1 -At "$@"
  else "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; fi
}
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)
SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
QRK="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
if curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" STORAGE_PHOTOS_BUCKET=student-photos \
     QR_SIGNING_PRIVATE_KEY="$QRK" CRON_SECRET="$SECRET" JWT_ACCESS_SECRET="$SECRET-jwt" MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=false \
     MAILTRAP_API_TOKEN= MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= MAIL_FROM_NAME= MAIL_REPLY_TO= EMAIL_ENABLED_TEMPLATES= \
     LICENSE_TOKEN= exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  up=1; for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && { up=0; break; }; sleep 0.5; done
  pass_if "built API boots on the TEST database" '[ "$up" -eq 0 ]' "$(tail -3 "$TMP/api.log" | tr '\n' ' ')"
  js() { node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(String((0,eval)("(b)=>"+process.argv[2])(b)))' "$TMP/res.json" "$1" 2>/dev/null; }
  cron() { curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Origin: $ORIGIN" "$@"; }
  c0="$(cron "$BASE/cron/purge")"
  pass_if "POST /cron/purge without the secret: 401" '[ "$c0" = "401" ]' "got $c0"
  before="$(sql "SELECT md5(string_agg(id::text || first_name || last_name || document_number || coalesce(purge_notice_at::text,'-'), ',' ORDER BY id)) FROM students;")"
  c1="$(cron -H "Authorization: Bearer $SECRET" "$BASE/cron/purge?dryRun=1")"; d1="$(js 'b.dryRun+":"+typeof b.noticed+":"+typeof b.students+":"+typeof b.remaining')"
  after="$(sql "SELECT md5(string_agg(id::text || first_name || last_name || document_number || coalesce(purge_notice_at::text,'-'), ',' ORDER BY id)) FROM students;")"
  pass_if "dry run: 200, counts only, students unchanged" '[ "$c1" = "200" ] && [ "$d1" = "true:number:number:number" ] && [ "$before" = "$after" ]' "got $c1 $d1"
  c2="$(cron -H "Authorization: Bearer $SECRET" "$BASE/cron/purge")"; d2="$(js 'b.dryRun+":"+b.today')"
  pass_if "real run: 200 with today (Lima)" '[ "$c2" = "200" ] && [[ "$d2" == false:20* ]]' "got $c2 $(head -c 300 "$TMP/res.json")"
  c3="$(cron -H "Authorization: Bearer $SECRET" "$BASE/cron/purge?dryRun=maybe")"
  pass_if "bad dryRun value: 400" '[ "$c3" = "400" ]' "got $c3"
  lock="$(sql "BEGIN; UPDATE audit_logs SET after = '{\"x\":1}' WHERE id = (SELECT id FROM audit_logs LIMIT 1); ROLLBACK;" 2>&1; echo "rc=$?")"
  pass_if "audit_logs still refuses a normal UPDATE" 'grep -q "append-only" "$TMP/sql.err"' "$lock"
  : >"$TMP/sql.err"
  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api.log"
  leak=0
  for s in "$SECRET" "$QRK"; do grep -qF -- "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }; done
  pass_if "smoke: logs contain no secret" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 8; then
section "8. STATIC SAFETY CHECKS"
pass_if "migration: columns, backfill, CHECKs, partial index, triggers, enum values, no new table" 'grep -q "ADD COLUMN \"left_at\"" $MIG && grep -q "UPDATE public.students s" $MIG && grep -q "students_anonymized_chk" $MIG && grep -q "payments_payer_cleared_chk" $MIG && grep -q "students_retention_idx" $MIG && grep -q "CREATE TRIGGER students_track_left_at" $MIG && grep -q "CREATE TRIGGER guardians_anonymized_frozen" $MIG && grep -q "ADD VALUE .ANONYMIZE." $MIG && grep -q "ADD VALUE .RETENTION_NOTICE." $MIG && ! grep -q "CREATE TABLE" $MIG'
pass_if "audit trigger: redaction only with alq.audit_redaction, DELETE still blocked" 'grep -q "current_setting(.alq.audit_redaction., true) = .on." $MIG && grep -q "audit_snapshot_redacted(OLD.before, NEW.before)" $MIG && grep -q "append-only (% blocked)" $MIG'
pass_if "previous migrations untouched" '[ -z "$(git status --short $DBP/prisma/migrations | grep -v 20261123000000_b19_retention)" ]'
pass_if "audit redaction enabled only in the retention module" '[ "$(grep -rl "alq.audit_redaction" $API/src | tr "\n" " ")" = "$RET/retention.db.ts " ]'
pass_if "student: billing lock first, row lock, due check re-done under the lock" 'grep -q "await lockBilling(tx, studentId);" $RET/student-anonymizer.ts && grep -q "FOR UPDATE" $RET/student-anonymizer.ts && grep -q "purge_notice_at < \${cut.noticedBefore}" $RET/student-anonymizer.ts'
pass_if "photo object deleted before the transaction (B16 order)" 'grep -B2 -A6 "if (row.photo_path)" $RET/retention.service.ts | grep -q "this.storage.remove"'
pass_if "restore of anonymized people refused (student + guardian)" 'grep -q "throw personAnonymized()" $API/src/modules/students/student-lifecycle.service.ts && grep -q "throw personAnonymized()" $API/src/modules/guardians/guardians.service.ts'
pass_if "notice: one key per day and admin, email only when enabled, no names" 'grep -q "retention-notice:\${cut.today}:\${a.id}" $RET/retention-notices.ts && grep -q "isEnabled(.RETENTION_NOTICE.)" $RET/retention-notices.ts && ! grep -qE "first_name|firstName: row" $RET/retention-notices.ts'
pass_if "retention logs carry counts only" '! grep -nE "logger\.(log|warn|error)\(.*(\.id|photo_path|documentNumber|firstName)" $RET/*.ts'
pass_if "every raw query parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public controllers: previous ones + the retention cron controller" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts $RET/retention.controller.ts $API/src/modules/subscription/legal.controller.ts " ]' "$pub"
pass_if "cron route checks the secret" 'grep -q "assertCronSecret(this.config.CRON_SECRET, req.headers.authorization)" $RET/retention.controller.ts'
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
