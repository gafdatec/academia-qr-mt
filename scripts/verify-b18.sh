#!/usr/bin/env bash
# =============================================================================
# B18 verification (versioned legal documents, decision 40), run by the HUMAN from the repo root
# AFTER `bash apply-b18.sh`:
#   bash scripts/verify-b18.sh 2>&1 | tee verify-b18.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), applies the B18 migration to the DEV database (section 4), RESETS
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
SUB=$API/src/modules/subscription
LEG=packages/shared/src/legal
MIG=$DBP/prisma/migrations/20261122200000_b18_legal_versions/migration.sql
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
pass_if "F22 committed, B18 applied on top and not committed" 'git ls-files --error-unmatch "apps/web/src/app/(admin)/admin/mi-plan/my-plan-screen.tsx" >/dev/null 2>&1 && [ -f $SUB/legal-notices.service.ts ] && ! git ls-files --error-unmatch $SUB/legal-notices.service.ts >/dev/null 2>&1'
fi

if want 2; then
section "2. B18 FILES"
for f in $LEG/versions.ts $LEG/versions.spec.ts $SUB/legal-publications.ts $SUB/legal-publications.spec.ts \
         $SUB/legal-notices.service.ts $MIG $DBP/test/b18-checks.int.spec.ts $API/test/b18-legal-versions.e2e-spec.ts \
         packages/email/src/templates/legal-privacy-update.tsx packages/email/src/legal-privacy.spec.ts \
         docs/modules/b18-legal-versions.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b18\.sh|verify-b18\.log)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/api/(src|test)/|packages/(shared|database|email)/|scripts/verify-b18\.sh$|docs/(ARQUITECTURA\.md|modules/b17-subscription\.md|modules/b18-legal-versions\.md)$|AGENTS\.md$|apps/web/src/lib/email-outbox/labels\.ts$|apps/web/src/test/subscription-fixtures\.ts$)' | grep -v '^$' || true)"
pass_if "only backend/shared/database/email/docs changed (web: one email label + one test fixture)" '[ -z "$outside" ]' "$outside"
pass_if "no web screen changed (F23)" '! echo "$changed" | tr " " "\n" | grep -qE "^apps/web/src/(app|components)/"'
pass_if "ARQUITECTURA v2.32 (B18 note, roadmap row implemented, decision 40; v2.31 note kept)" 'grep -q "Versión 2.32" docs/ARQUITECTURA.md && grep -q "Cambios v2.32 (B18)" docs/ARQUITECTURA.md && grep -q "Cambios v2.31 (F22)" docs/ARQUITECTURA.md && grep -q "Implementado en B18" docs/ARQUITECTURA.md && grep -q "^40\. \*\*Versiones de los documentos legales" docs/ARQUITECTURA.md'
pass_if "AGENTS.md: legal convention (new version, never edit a published one)" 'grep -q "Legal (B18)" AGENTS.md'
big="$(find $API/src $API/test packages/shared/src packages/email/src $DBP/test \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it=$(grep -cE '^\s*it(\.each\(.*\))?\(' $API/test/b18-legal-versions.e2e-spec.ts)
pass_if "B18 e2e spec has >= 4 tests" '[ "${n_it:-0}" -ge 4 ]' "found $n_it"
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
for pair in "@alq/api:185" "@alq/shared:196" "@alq/web:755" "@alq/email:11" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in versions.spec.ts legal.spec.ts legal-publications.spec.ts legal-privacy.spec.ts notifications.spec.ts; do
  pass_if "unit: $f ran" 'nocolor "$TMP/out" | grep -q "$f"'
done
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (B18 migration, then no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied b18_legal_versions (or already up to date)" 'grep -qE "20261122200000_b18_legal_versions|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
step "db:status"               pnpm --filter @alq/database db:status
fi

if want 5; then
section "5. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 62; then SUMMARY+=("PASS  test:int all passed, >= 62 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 62, all passed)"); fi
pass_if "test:int ran b18-checks, b17-checks and security" 'nocolor "$TMP/out" | grep -q "b18-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "b17-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "security.int.spec.ts"'
fi

if want 6; then
section "6. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 303; then SUMMARY+=("PASS  e2e all passed, >= 303 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 303, all passed)"); fi
for f in b18-legal-versions b17-license b17-subscription notifications-jobs notifications-email; do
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
  pubs="$(sql "SELECT string_agg(document_id || '@' || version || ':' || (families_notified_at IS NOT NULL)::text, ',' ORDER BY document_id) FROM legal_publications WHERE version = '1.0';")"
  pass_if "boot recorded terms/dpa/privacy 1.0 (first privacy policy: no notice)" '[ "$pubs" = "dpa@1.0:false,privacy@1.0:true,terms@1.0:false" ]' "got $pubs"
  get() { curl -s -o "$TMP/res.json" -w '%{http_code}' "$BASE$1"; }
  js() { node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(String((0,eval)("(b)=>"+process.argv[2])(b)))' "$TMP/res.json" "$1" 2>/dev/null; }
  i1="$(get /legal)"; iv="$(js 'b.map(x=>x.documentId+"@"+x.version+":"+x.path).join(",")')"
  pass_if "GET /legal (no session): 200, terms + privacy with their pages" '[ "$i1" = "200" ] && [[ "$iv" == "terms@1.0:/legal/terminos,privacy@1.0:/legal/privacidad" ]]' "got $i1 $iv"
  v1="$(get /legal/terms/versions)"; vv="$(js 'b.map(x=>x.version+":"+x.status+":"+x.changes.length).join(",")')"
  pass_if "GET /legal/terms/versions: 1.0 CURRENT with its changes" '[ "$v1" = "200" ] && [ "$vv" = "1.0:CURRENT:1" ]' "got $v1 $vv"
  o1="$(get /legal/terms/versions/1.0)"; ov="$(js 'b.version+":"+b.lastAcceptedVersion+":"+/\{\{/.test(b.content)')"
  pass_if "GET /legal/terms/versions/1.0: 200, filled, never says what was accepted" '[ "$o1" = "200" ] && [ "$ov" = "1.0:null:false" ]' "got $o1 $ov"
  bad=""
  for path in /legal/terms/versions/9.9 /legal/terms/versions/x /legal/dpa /legal/dpa/versions /legal/dpa/versions/1.0; do
    code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE$path")"; [ "$code" = "404" ] || bad="$bad $path=$code"
  done
  pass_if "unknown versions and the DPA (current, list, any version) are 404" '[ -z "$bad" ]' "$bad"
  r1="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -X POST -H "Authorization: Bearer $SECRET" -H "Origin: $ORIGIN" "$BASE/cron/reminders")"
  rv="$(js 'typeof b.privacyNotices')"
  pass_if "POST /cron/reminders: 200 with privacyNotices" '[ "$r1" = "200" ] && [ "$rv" = "number" ]' "got $r1 $(head -c 200 "$TMP/res.json")"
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
pass_if "migration: RLS, CHECKs (ids, version, notice only for privacy), roles revoked, enum value" 'grep -q "ALTER TABLE public.legal_publications ENABLE ROW LEVEL SECURITY" $MIG && grep -q "legal_publications_document_chk" $MIG && grep -q "legal_publications_version_chk" $MIG && grep -q "legal_publications_notified_chk" $MIG && grep -q "REVOKE ALL ON public.legal_publications" $MIG && grep -q "ADD VALUE .LEGAL_PRIVACY_UPDATE." $MIG'
pass_if "previous migrations untouched" '[ -z "$(git status --short $DBP/prisma/migrations | grep -v 20261122200000_b18_legal_versions)" ]'
pass_if "published versions frozen by a test (hash per version)" 'grep -q "const PUBLISHED" $LEG/versions.spec.ts && grep -q "terms@1.0" $LEG/versions.spec.ts && grep -q "dpa@1.0" $LEG/versions.spec.ts && grep -q "privacy@1.0" $LEG/versions.spec.ts'
pass_if "published 1.0 bodies unchanged (only the changes line added)" '[ -z "$(git diff -U0 HEAD -- $LEG/terms.ts $LEG/dpa.ts $LEG/privacy.ts | grep -E "^[-+][^-+]" | grep -v "changes: \[.Primera versión\..\],")" ]'
pass_if "DPA never public (current, versions, any version); public routes rate limited" '[ "$(grep -c "if (id === .dpa.) throw notFound()" $SUB/legal.service.ts)" -ge 2 ] && [ "$(grep -c "name: .legal-public." $SUB/legal.controller.ts)" -ge 4 ]'
pass_if "version parameter checked before the catalog lookup" 'grep -q "class VersionPipe" $SUB/legal.controller.ts && grep -q "new VersionPipe()" $SUB/legal.controller.ts'
pass_if "privacy notice: version claimed in the same transaction, idempotency key per guardian" 'grep -q "familiesNotifiedAt: null }," $SUB/legal-notices.service.ts && grep -q "legal-privacy:\${t.version}:\${g.id}" $SUB/legal-notices.service.ts && grep -q "skipDuplicates: true" $SUB/legal-notices.service.ts'
pass_if "privacy link only on APP_URL (render refuses other origins)" 'grep -q "sameOrigin(p.privacyUrl, opts.appUrl)" packages/email/src/render.tsx'
pass_if "boot never stops on the versions sync" 'grep -A4 "async onApplicationBootstrap" $SUB/legal-notices.service.ts | grep -q "catch"'
pass_if "every raw query parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public controllers unchanged (legal adds public routes in its own controller)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts $SUB/legal.controller.ts " ]' "$pub"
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
