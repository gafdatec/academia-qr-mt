#!/usr/bin/env bash
# =============================================================================
# B17 verification (plans and subscription, decisions 33–38), run by the HUMAN from the repo root
# AFTER `bash apply-b17.sh`:
#   bash scripts/verify-b17.sh 2>&1 | tee verify-b17.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), applies the B17 migration to the DEV database (section 4), RESETS
# the TEST database (via test:int), runs the e2e suite on the TEST database and starts the built
# API on a free port (4097-4099 first; Kilo Code holds 4096) against the TEST database with a
# throwaway license key generated in a temp folder (never inside the repo).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
SUB=$API/src/modules/subscription
MIG=$DBP/prisma/migrations/20261122000000_b17_subscription/migration.sql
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
pass_if "B16 committed, B17 applied on top and not committed" '[ -f $API/src/modules/students/deleted-photo-purger.ts ] && git ls-files --error-unmatch $API/src/modules/students/deleted-photo-purger.ts >/dev/null 2>&1 && [ -f $SUB/subscription.guard.ts ] && ! git ls-files --error-unmatch $SUB/subscription.guard.ts >/dev/null 2>&1'
fi

if want 2; then
section "2. B17 FILES"
for f in $SUB/subscription.guard.ts $SUB/subscription.service.ts $SUB/plan-limit.service.ts \
         $SUB/license-activation.service.ts $SUB/legal.controller.ts $SUB/subscription.controller.ts \
         $MIG $DBP/test/b17-checks.int.spec.ts $API/test/b17-subscription.e2e-spec.ts \
         $API/test/b17-license.e2e-spec.ts packages/shared/src/license.ts packages/shared/src/subscription.ts \
         packages/shared/src/academy-profile.ts packages/shared/src/legal/render.ts \
         packages/email/src/templates/legal-acceptance.tsx scripts/license/keygen.mjs \
         scripts/license/issue-license.mjs docs/modules/b17-subscription.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b17\.sh|verify-b17\.log)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/api/(src|test)/|packages/(shared|database|email)/|scripts/(license/|verify-b17\.sh$|b14/compose\.yml$)|docs/(ARQUITECTURA\.md|deploy/railway\.md|modules/b17-subscription\.md)$|apps/web/src/lib/email-outbox/labels\.ts$|apps/api/\.env\.example$)' | grep -v '^$' || true)"
pass_if "only backend/shared/database/email/scripts/docs changed (web: one label of the exhaustive email map)" '[ -z "$outside" ]' "$outside"
pass_if "no web screen changed (F22)" '! echo "$changed" | tr " " "\n" | grep -qE "^apps/web/src/(app|components)/"'
pass_if "ARQUITECTURA v2.30 (B17 note, roadmap row implemented; v2.29 note kept)" 'grep -q "Versión 2.30" docs/ARQUITECTURA.md && grep -q "Cambios v2.30 (B17)" docs/ARQUITECTURA.md && grep -q "Cambios v2.29 (F21)" docs/ARQUITECTURA.md && grep -q "Implementado en B17" docs/ARQUITECTURA.md'
pass_if "railway.md: INSTANCE_ID / LICENSE_PUBLIC_KEY and the 7-day trial warning" 'grep -q "INSTANCE_ID" docs/deploy/railway.md && grep -q "LICENSE_PUBLIC_KEY" docs/deploy/railway.md && grep -q "prueba de 7 días" docs/deploy/railway.md'
big="$(find $API/src $API/test packages/shared/src packages/email/src scripts/license \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it=$(grep -cE '^\s*it(\.each\(.*\))?\(' $API/test/b17-*.e2e-spec.ts | awk -F: '{s+=$2} END {print s}')
pass_if "B17 e2e specs have >= 16 tests" '[ "${n_it:-0}" -ge 16 ]' "found $n_it"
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
for pair in "@alq/api:182" "@alq/shared:189" "@alq/web:724" "@alq/email:8" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in license.spec.ts subscription.spec.ts academy-profile.spec.ts legal.spec.ts license-check.spec.ts subscription.guard.spec.ts; do
  pass_if "unit: $f ran" 'nocolor "$TMP/out" | grep -q "$f"'
done
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (B17 migration, then no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied b17_subscription (or already up to date)" 'grep -qE "20261122000000_b17_subscription|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
step "db:status"               pnpm --filter @alq/database db:status
fi

if want 5; then
section "5. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 59; then SUMMARY+=("PASS  test:int all passed, >= 59 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 59, all passed)"); fi
pass_if "test:int ran b17-checks and security" 'nocolor "$TMP/out" | grep -q "b17-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "security.int.spec.ts"'
fi

if want 6; then
section "6. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 299; then SUMMARY+=("PASS  e2e all passed, >= 299 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 299, all passed)"); fi
for f in b17-subscription b17-license students students-lifecycle b15-imports notifications-jobs notifications-email; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f.e2e-spec.ts"'
done
fi

if want 7; then
section "7. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database, throwaway license key)"
pgq() {
  if command -v psql >/dev/null 2>&1; then psql "$TEST_DB_URL" -q -v ON_ERROR_STOP=1 -At "$@"
  else "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; fi
}
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)
TS="$(date +%s)"
INST="verify-b17-$TS"   # a new installation id per run: reruns never see an older smoke license
KEYDIR="$TMP/keys"; mkdir -p "$KEYDIR"
node scripts/license/keygen.mjs --out "$ROOT/b17-must-not-exist.pem" >"$TMP/kg0" 2>&1; kg0=$?
pass_if "keygen refuses a key inside the repo (nothing written)" '[ "$kg0" -ne 0 ] && [ ! -e "$ROOT/b17-must-not-exist.pem" ] && grep -q "inside a git repository" "$TMP/kg0"'
PUB="$(node scripts/license/keygen.mjs --out "$KEYDIR/gafdatec.pem" 2>/dev/null)"
pass_if "keygen: private key 600 outside the repo, public key printed (43 chars)" '[ "${#PUB}" -eq 43 ] && [ "$(stat -c %a "$KEYDIR/gafdatec.pem" 2>/dev/null || stat -f %Lp "$KEYDIR/gafdatec.pem")" = "600" ]'
PROFILE_DOC="$(sql "SELECT document_type || ':' || document_number FROM academy_profile WHERE id = 1;")"
CUSTOMER="${PROFILE_DOC:-RUC:20612538086}"
PAID="$(node -e 'const d=new Date();d.setUTCDate(d.getUTCDate()+800);process.stdout.write(d.toISOString().slice(0,10))')"
TOKEN="$(node scripts/license/issue-license.mjs --key "$KEYDIR/gafdatec.pem" --instance "$INST" --academy "Smoke B17" --plan MULTISITE --paid-until "$PAID" --customer "$CUSTOMER" 2>"$TMP/iss.err")"
# one character of R changed (the last characters of the signature can decode to the same bytes)
BAD="$(node -e 'const t=process.argv[1];const i=t.lastIndexOf(".")+10;process.stdout.write(t.slice(0,i)+(t[i]==="A"?"B":"A")+t.slice(i+1))' "$TOKEN")"
pass_if "issue-license prints one ALQL1 token" '[[ $TOKEN =~ ^ALQL1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$ ]]' "$(cat "$TMP/iss.err")"
SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
QRK="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
PW="Smoke-B17-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(9).toString("base64url"))')"
boot() {  # boot <LICENSE_TOKEN> <log>
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info APP_URL="$ORIGIN" \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" STORAGE_PHOTOS_BUCKET=student-photos \
     QR_SIGNING_PRIVATE_KEY="$QRK" CRON_SECRET="$SECRET" JWT_ACCESS_SECRET="$SECRET-jwt" MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=false \
     MAILTRAP_API_TOKEN= MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= MAIL_FROM_NAME= MAIL_REPLY_TO= EMAIL_ENABLED_TEMPLATES= \
     INSTANCE_ID="$INST" LICENSE_PUBLIC_KEY="$PUB" LICENSE_TOKEN="$1" \
     exec node --env-file-if-exists=.env dist/main.js >"$2" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && return 0; sleep 0.5; done
  return 1
}
stop() { kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null; }
if curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  boot "$BAD" "$TMP/api1.log"; b1=$?; stop
  pass_if "tampered LICENSE_TOKEN: API still boots, warns LICENSE_INVALID, nothing stored" '[ "$b1" -eq 0 ] && grep -q "LICENSE_TOKEN not activated (LICENSE_INVALID)" "$TMP/api1.log" && [ "$(sql "SELECT count(*) FROM subscription_licenses WHERE instance_id = '\''$INST'\'';")" = "0" ]' "$(tail -3 "$TMP/api1.log" | tr '\n' ' ')"
  boot "$TOKEN" "$TMP/api2.log"; b2=$?
  row="$(sql "SELECT concat_ws('|', plan, coalesce(student_limit::text, 'null'), activated_by IS NULL, (SELECT count(*) FROM audit_logs a WHERE a.entity = 'subscription_license' AND a.entity_id = l.id::text AND a.actor_id IS NULL AND a.after->>'source' = 'LICENSE_TOKEN' AND a.after::text NOT LIKE '%ALQL1%')) FROM subscription_licenses l WHERE instance_id = '$INST';")"
  pass_if "LICENSE_TOKEN at boot: activated (MULTISITE, no limit, by the system), audited without the token" '[ "$b2" -eq 0 ] && grep -q "LICENSE_TOKEN activated" "$TMP/api2.log" && [ "$row" = "MULTISITE|null|t|1" ]' "got $row"
  HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(m => m.hash(process.argv[1], { memoryCost: 19456, timeCost: 2, parallelism: 1 })).then(h => process.stdout.write(h))' "$PW")"
  USERNAME="smoke-b17-$TS@verify.local"
  sql "INSERT INTO users (id, username, email, password_hash, role, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', 'SYSTEM_ADMIN', 'Smoke', 'B17', false, now());" -v u="$USERNAME" -v h="$HASH" >/dev/null
  printf '{"username":"%s","password":"%s"}' "$USERNAME" "$PW" >"$TMP/login.json"
  lc="$(curl -s -o /dev/null -w '%{http_code}' -c "$TMP/jar" -H 'Content-Type: application/json' --data @"$TMP/login.json" "$BASE/auth/login")"
  get() { curl -s -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" "$BASE$1"; }
  field() { node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(String(process.argv[2].split(".").reduce((o,k)=>o?.[k],b)))' "$TMP/res.json" "$1" 2>/dev/null; }
  s0="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/subscription/status")"
  s1="$(get /subscription/status)"; st="$(field state)|$(field plan)"
  pass_if "status: 401 without session; SYSTEM_ADMIN 200 ACTIVE / MULTISITE" '[ "$lc" = "200" ] && [ "$s0" = "401" ] && [ "$s1" = "200" ] && [ "$st" = "ACTIVE|MULTISITE" ]' "login $lc, $s0/$s1 $st"
  d1="$(get /subscription)"
  pass_if "GET /subscription: 200, this instance, never a token" '[ "$d1" = "200" ] && [ "$(field instanceId)" = "$INST" ] && ! grep -q "ALQL1" "$TMP/res.json"'
  p1="$(get /legal/preview)"; pcode="$(field code)"
  cp "$TMP/res.json" "$TMP/preview.json"
  pv="$(node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1]));const ok=Array.isArray(d)&&d.length===3&&d.every(x=>/^[0-9a-f]{64}$/.test(x.contentHash)&&!/\{\{|\[/.test(x.content));process.stdout.write(ok?"ok":"bad")' "$TMP/preview.json" 2>/dev/null)"
  pass_if "real templates with Gafda data: preview 200, 3 documents filled, no gaps (409 only without profile)" '{ [ "$p1" = "200" ] && [ "$pv" = "ok" ] && grep -q "Santo Toribio" "$TMP/preview.json"; } || { [ "$p1" = "409" ] && [ "$pcode" = "ACADEMY_PROFILE_REQUIRED" ]; }' "got $p1 $pcode $pv"
  t1="$(curl -s -o "$TMP/res.json" -w '%{http_code}' "$BASE/legal/terms")"
  t2="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/legal/dpa")"
  pass_if "public: /legal/terms 200 with Gafda data (Huancayo, IGV) and no gaps; /legal/dpa 404" '[ "$t1" = "200" ] && grep -q "jueces de Huancayo" "$TMP/res.json" && grep -q "no incluyen el IGV" "$TMP/res.json" && ! grep -q "{{" "$TMP/res.json" && [ "$t2" = "404" ]' "got $t1 / $t2"
  if [ "$p1" = "200" ]; then
    node -e 'const fs=require("fs");const d=JSON.parse(fs.readFileSync(process.argv[1]));fs.writeFileSync(process.argv[3],JSON.stringify({token:process.argv[2],acceptances:d.map(x=>({documentId:x.documentId,version:x.version,contentHash:x.contentHash}))}))' "$TMP/preview.json" "$TOKEN" "$TMP/act.json"
    a1="$(curl -s -o "$TMP/res.json" -w '%{http_code}' -b "$TMP/jar" -H 'Content-Type: application/json' --data @"$TMP/act.json" "$BASE/subscription/license")"
    acc="$(sql "SELECT count(*) FROM legal_acceptances WHERE content LIKE '%Gafda E.I.R.L.%' AND accepted_at > now() - interval '5 minutes';")"
    mails="$(sql "SELECT count(*) FROM email_outbox WHERE template = 'LEGAL_ACCEPTANCE' AND created_at > now() - interval '5 minutes';")"
    pass_if "UI activation with the real documents: 200, exact copies stored, proof emails queued" '[ "$a1" = "200" ] && [ "${acc:-0}" -ge 3 ] && [ "${mails:-0}" -ge 2 ]' "got $a1 copies=$acc mails=$mails $(head -c 200 "$TMP/res.json")"
  else
    SUMMARY+=("PASS  UI activation skipped: no academy profile in the test db (section 6 creates it)")
  fi
  stop
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api2.log"
  leak=0
  for s in "$TOKEN" "${TOKEN:6:40}" "$SECRET" "$PW" "$QRK" "$(sed -n 2p "$KEYDIR/gafdatec.pem")"; do
    [ -n "$s" ] && grep -qF -- "$s" "$TMP/api1.log" "$TMP/api2.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no token, key, password or secret" '[ "$leak" = "0" ]'
  sql "UPDATE users SET deleted_at = now(), status = 'INACTIVE' WHERE username = :'u';" -v u="$USERNAME" >/dev/null
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 8; then
section "8. STATIC SAFETY CHECKS"
G=$API/src/common/auth/auth-core.module.ts
pass_if "guard chain: Auth → Subscription → RateLimit (SubscriptionGuard right after AuthGuard)" '[ "$(grep -n "useClass: SubscriptionGuard" $G | cut -d: -f1)" -eq $(( $(grep -n "useClass: AuthGuard" $G | cut -d: -f1) + 1 )) ]'
pass_if "guard: families never blocked; public/self-service/@AllowWhenSuspended open; 402 code" 'grep -q "isStaffRole(auth.role)" $SUB/subscription.guard.ts && grep -q "PUBLIC_KEY, SELF_SERVICE_KEY, ALLOW_SUSPENDED_KEY" $SUB/subscription.guard.ts && grep -q "PAYMENT_REQUIRED, .SUBSCRIPTION_SUSPENDED." $SUB/subscription.guard.ts'
allow="$(grep -l "@AllowWhenSuspended()" $API/src -r | sort | tr '\n' ' ')"
pass_if "@AllowWhenSuspended only on the subscription and legal controllers" '[ "$allow" = "$SUB/legal.controller.ts $SUB/subscription.controller.ts " ]' "$allow"
pass_if "limit: advisory lock + check inside the write transaction (create, update, restore, import)" 'grep -q "pg_advisory_xact_lock(hashtext(\${PLAN_LIMIT_LOCK}))" $SUB/plan-limit.service.ts && grep -q "this.limit.assertRoom(tx, 1)" $API/src/modules/students/students.service.ts && grep -q "this.limit.assertRoom(tx, 1)" $API/src/modules/students/student-lifecycle.service.ts && grep -q "this.limit.assertRoom(tx, plan.students.length)" $API/src/modules/imports/imports.service.ts'
pass_if "license token never selected for the API nor written to the audit" '! grep -n "token: true" $SUB/*.ts && ! grep -nE "after: .*token" $SUB/license-activation.service.ts'
pass_if "license: rate limit 10/15 min, SYSTEM_ADMIN (subscription.write), audited" 'grep -q "name: .license., limit: 10, windowSeconds: 900" $SUB/subscription.controller.ts && grep -q "Permission(.subscription., .write.)" $SUB/subscription.controller.ts && grep -q "entity: .subscription_license." $SUB/license-activation.service.ts'
rls=0; for t in subscription_licenses subscription_state academy_profile legal_acceptances; do grep -q "ALTER TABLE public.$t ENABLE ROW LEVEL SECURITY" $MIG && rls=$((rls + 1)); done
pass_if "migration: RLS on the 4 tables, append-only trigger, singletons, search_path pinned" '[ "$rls" = "4" ] && grep -q "legal_acceptances_append_only" $MIG && grep -q "CHECK (id = 1)" $MIG && grep -q "SET search_path = .." $MIG'
pass_if "previous migrations untouched" '[ -z "$(git status --short $DBP/prisma/migrations | grep -v 20261122000000_b17_subscription)" ]'
pass_if "templates: no bracket placeholders left from the draft" '! grep -nE "\[(FECHA|DOMICILIO|N\.º|RAZÓN|NOMBRE|CORREO|CELULAR|CIUDAD|HORARIO|PLAZO|IGV)" packages/shared/src/legal/terms.ts packages/shared/src/legal/dpa.ts packages/shared/src/legal/privacy.ts'
pass_if "DPA never public; public legal route rate limited" 'grep -q "if (id === .dpa.) throw notFound()" $SUB/legal.service.ts && grep -q "name: .legal-public." $SUB/legal.controller.ts'
pass_if "private license key never in the repo (scripts refuse it; no *.pem tracked)" 'grep -q "assertOutsideRepo" scripts/license/keygen.mjs && grep -q "assertOutsideRepo" scripts/license/issue-license.mjs && [ -z "$(git ls-files "*.pem")" ] && [ -z "$(git status --short --untracked-files=all | grep -E "\.pem$")" ]'
pass_if "every raw query parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public = previous controllers + legal (public terms/privacy)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts $SUB/legal.controller.ts " ]' "$pub"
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
