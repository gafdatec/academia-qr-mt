#!/usr/bin/env bash
# =============================================================================
# B34 verification (demo database with a year of fictitious data: pnpm demo:reset / demo:dev,
# decision 68), run by the HUMAN from the repo root AFTER `bash apply-b34.sh`:
#   bash scripts/verify-b34.sh 2>&1 | tee verify-b34.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), rebuilds the TEST database (test:int), and RECREATES the local demo
# database (<dev database>_demo) twice with `pnpm demo:reset -- --yes`. The development
# database is only read (its counts are compared before and after). Section 7 starts
# `pnpm demo:dev` for a moment if ports 3000 and 4000 are free (stop `pnpm dev` first).
# Never calls Cloudflare, Railway or the network.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
DBP=packages/database
SHOW=$DBP/prisma/seed/showcase
DEMO=$DBP/prisma/demo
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

# One SQL value through node-postgres (no psql needed): q <url> <sql>
q() { (cd "$DBP" && node --input-type=module -e '
import pg from "pg";
const c = new pg.Client({ connectionString: process.argv[1] });
try { await c.connect(); const r = await c.query(process.argv[2]); console.log(Object.values(r.rows[0] ?? {})[0] ?? ""); }
catch (e) { console.log("ERR " + e.message); } finally { await c.end().catch(() => {}); }' "$1" "$2"); }

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
DEV_URL="$(env_value DIRECT_URL "$DBP/.env")"
DEMO_URL="$(env_value DEMO_DATABASE_URL "$DBP/.env")"
[ -n "$DEMO_URL" ] || DEMO_URL="${DEV_URL%%\?*}_demo"
ADMIN="$(env_value SEED_ADMIN_EMAIL "$DBP/.env" | tr 'A-Z' 'a-z')"

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base contains B33 (b33-receipt-lookup.md tracked), B34 applied on top and not committed" 'git ls-files --error-unmatch docs/modules/b33-receipt-lookup.md >/dev/null 2>&1 && [ -f docs/modules/b34-demo-reset.md ] && ! git ls-files --error-unmatch docs/modules/b34-demo-reset.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B34 FILES AND DOCS"
for f in $SHOW/{index,plan,random,billing,attendance,catalog,students,receipts}.ts $SHOW/plan.spec.ts \
         $DEMO/{guards,snapshot,reset}.ts $DEMO/guards.spec.ts $DBP/prisma/demo-reset.ts $DBP/test/demo-reset.int.spec.ts \
         scripts/demo/demo-dev.mjs scripts/demo/demo-env-lib.mjs scripts/demo/demo-env.test.mjs \
         docs/modules/b34-demo-reset.md scripts/verify-b34.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for f in $SHOW/*.ts $DEMO/*.ts $DBP/prisma/demo-reset.ts $DBP/test/demo-reset.int.spec.ts; do
  n=$(wc -l <"$f"); pass_if "$f < 300 lines ($n)" '[ "$n" -lt 300 ]' "$n"
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b34(-fix[0-9]+)?\.sh|verify-b34(-[a-z0-9]+)?\.log|b34(-fix[0-9]+)?\.patch|security-audit-[bB]34\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(\.gitignore|AGENTS\.md|package\.json|packages/database/(\.env\.example|package\.json|vitest\.config\.ts|prisma/demo-reset\.ts|prisma/demo/(guards|snapshot|reset)\.ts|prisma/demo/guards\.spec\.ts|prisma/seed/run\.ts|prisma/seed/showcase/[a-z]+(\.spec)?\.ts|test/demo-reset\.int\.spec\.ts)|scripts/demo/demo-(dev|env-lib)\.mjs|scripts/demo/demo-env\.test\.mjs|docs/(ARQUITECTURA\.md|modules/README\.md|modules/b34-demo-reset\.md)|scripts/verify-b34\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B34 files changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.59 (B34 note, roadmap row, decision 68; v2.58 kept)" 'grep -q "Versión 2.59" docs/ARQUITECTURA.md && grep -q "Cambios v2.59 (B34)" docs/ARQUITECTURA.md && grep -q "Cambios v2.58 (B33)" docs/ARQUITECTURA.md && grep -q "^| \*\*B34\*\* |" docs/ARQUITECTURA.md && grep -q "^68\. \*\*Demo en su propia base" docs/ARQUITECTURA.md'
pass_if "AGENTS.md and modules README mention B34" 'grep -q "Demo database (B34)" AGENTS.md && grep -q "pnpm demo:reset" AGENTS.md && grep -q "b34-demo-reset.md" docs/modules/README.md'
pass_if "root scripts demo:reset and demo:dev; database script demo:reset" 'grep -q "\"demo:reset\": \"pnpm --filter @alq/database demo:reset\"" package.json && grep -q "\"demo:dev\": \"node scripts/demo/demo-dev.mjs\"" package.json && grep -q "\"demo:reset\": \"tsx prisma/demo-reset.ts\"" $DBP/package.json'
pass_if "run.ts: only seedDemo exported (normal seed unchanged)" '[ "$(git diff HEAD -- $DBP/prisma/seed/run.ts | grep -cE "^[-+][^-+]")" -le 9 ] && grep -q "^export async function seedDemo" $DBP/prisma/seed/run.ts'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/site/out apps/site/.next \
       apps/*/dist packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/database:14" "@alq/api:247" "@alq/shared:252" "@alq/web:826" "@alq/email:16" "@alq/site:98"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: guards.spec and plan.spec ran" 'nocolor "$TMP/unit.out" | grep -q "guards.spec.ts" && nocolor "$TMP/unit.out" | grep -q "plan.spec.ts"'
step "node --test demo-env"    node --test --test-reporter=tap scripts/demo/demo-env.test.mjs
pass_if "demo-env: 4 tests, 0 failed" 'grep -qE "^# pass 4" "$TMP/out" && grep -qE "^# fail 0" "$TMP/out"'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER (no migration in B34)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "no migration added by B34" '[ -z "$(git status --short --untracked-files=all -- $DBP/prisma/migrations $DBP/prisma/schema.prisma)" ]'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 77; then SUMMARY+=("PASS  test:int all passed, >= 77 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 77, all passed)"); fi
pass_if "test:int ran demo-reset.int.spec.ts" 'nocolor "$TMP/out" | grep -q "demo-reset.int.spec.ts"'
fi

if want 6; then
section "6. LIVE DEMO RESET (local demo database; development database only read)"
echo "dev:  ${DEV_URL##*@}"; echo "demo: ${DEMO_URL##*@}"
COUNTS="SELECT (SELECT count(*) FROM students)||'/'||(SELECT count(*) FROM payments)||'/'||(SELECT count(*) FROM users)||'/'||(SELECT count(*) FROM audit_logs)"
before="$(q "$DEV_URL" "$COUNTS")"; echo "dev before (students/payments/users/audit): $before"
hash_dev="$(q "$DEV_URL" "SELECT md5(password_hash) FROM users WHERE username = '$ADMIN'")"
DEMO_DATABASE_URL="${DEV_URL}" pnpm demo:reset -- --yes >"$TMP/refuse" 2>&1; refuse_code=$?
tail -n 3 "$TMP/refuse"
pass_if "refuses to use the development database as the demo" '[ "$refuse_code" -ne 0 ] && grep -q "_demo" "$TMP/refuse"'
pnpm demo:reset </dev/null >"$TMP/notty" 2>&1; notty_code=$?
pass_if "without a terminal and without --yes it changes nothing" '[ "$notty_code" -ne 0 ] && grep -q "cancelled, nothing was changed" "$TMP/notty"'
step "demo:reset -- --yes (1st)" pnpm demo:reset -- --yes
first="$(grep -E '^demo: OK' "$TMP/out" | sed -E -e 's/ · license.*//' -e 's/ · [0-9]+ attendances//')"
pass_if "1st reset: 3 sites, 81 students, payments and attendances" 'grep -qE "^demo: OK .* 3 sites · 81 students \(7[0-9] active\) · [0-9]{3,} payments · [0-9]{4,} attendances" "$TMP/out"'
step "demo:reset -- --yes (2nd, same day)" pnpm demo:reset -- --yes
second="$(grep -E '^demo: OK' "$TMP/out" | sed -E -e 's/ · license.*//' -e 's/ · [0-9]+ attendances//')"
pass_if "2nd reset gives the same people and payments (deterministic per day)" '[ -n "$first" ] && [ "$first" = "$second" ]' "$first | $second"
after="$(q "$DEV_URL" "$COUNTS")"; echo "dev after:  $after"
pass_if "development database untouched" '[ -n "$before" ] && [ "$before" = "$after" ]' "$before -> $after"
pass_if "demo shows the demo contact, never the development one" '[ "$(q "$DEMO_URL" "SELECT count(*) FROM academy_profile WHERE email <> '"'contacto@example.com'"'")" = 0 ] && [ "$(q "$DEMO_URL" "SELECT count(*) FROM users WHERE phone IS NOT NULL AND role = '"'SYSTEM_ADMIN'"'")" = 0 ]'
pass_if "admin kept with the same password hash" '[ -n "$hash_dev" ] && [ "$(q "$DEMO_URL" "SELECT md5(password_hash) FROM users WHERE username = '"'$ADMIN'"' AND role = '"'SYSTEM_ADMIN'"'")" = "$hash_dev" ]'
pass_if "demo has no audit trail, at most 1 acceptance per document, at most 1 license" '[ "$(q "$DEMO_URL" "SELECT count(*) FROM audit_logs")" = 0 ] && [ "$(q "$DEMO_URL" "SELECT count(*) - count(DISTINCT document_id) FROM legal_acceptances")" = 0 ] && [ "$(q "$DEMO_URL" "SELECT count(*) FROM subscription_licenses")" -le 1 ]'
pass_if "demo users: admin + demo accounts only (example.com or 70000001)" '[ "$(q "$DEMO_URL" "SELECT count(*) FROM users WHERE username <> '"'$ADMIN'"' AND username NOT LIKE '"'%@example.com'"' AND username <> '"'70000001'"'")" = 0 ]'
pass_if "receipts numbered by date per site" '[ "$(q "$DEMO_URL" "SELECT count(*) FROM (SELECT receipt_number, s.code || '"'-'"' || lpad((row_number() OVER (PARTITION BY p.site_id ORDER BY p.paid_at, p.id))::text, 6, '"'0'"') AS e FROM payments p JOIN sites s ON s.id = p.site_id) x WHERE receipt_number <> e")" = 0 ]'
pass_if "income in at least 11 months and overdue debt present" '[ "$(q "$DEMO_URL" "SELECT count(DISTINCT date_trunc('"'month'"', paid_at)) FROM payments")" -ge 11 ] && [ "$(q "$DEMO_URL" "SELECT count(*) FROM charges WHERE status = '"'PENDING'"' AND due_date < current_date")" -gt 0 ]'
fi

if want 7; then
section "7. demo:dev SMOKE (API on the demo database)"
if (exec 3<>/dev/tcp/127.0.0.1/4000) 2>/dev/null || (exec 3<>/dev/tcp/127.0.0.1/3000) 2>/dev/null; then
  SUMMARY+=("WARN  demo:dev smoke skipped: port 3000 or 4000 busy (stop pnpm dev and run VERIFY_SECTIONS=7)")
else
  setsid pnpm demo:dev >"$TMP/dev.log" 2>&1 & DEV_PID=$!
  ok=1
  for _ in $(seq 1 90); do
    if curl -fsS http://127.0.0.1:4000/api/v1/health/ready >/dev/null 2>&1; then ok=0; break; fi
    sleep 2
  done
  tail -n 8 "$TMP/dev.log"
  pass_if "demo:dev: API ready on the demo database" '[ "$ok" -eq 0 ] && grep -q "_demo" "$TMP/dev.log"'
  kill -INT -- -"$DEV_PID" 2>/dev/null; sleep 3; kill -TERM -- -"$DEV_PID" 2>/dev/null; wait "$DEV_PID" 2>/dev/null
  fuser -k 3000/tcp 4000/tcp >/dev/null 2>&1 || true
fi
fi

if want 8; then
section "8. STATIC SAFETY CHECKS"
pass_if "guards: only the known development database is read (H-01)" 'grep -q "DEFAULT_SOURCE_DATABASE = .academia_qr." $DEMO/guards.ts && grep -q "source.database !== expected" $DEMO/guards.ts'
pass_if "snapshot: admin phone dropped, demo contact in profile and acceptances (M-01, M-02)" 'grep -q "phone: null" $DEMO/snapshot.ts && grep -q "DEMO_CONTACT" $DEMO/snapshot.ts && grep -q "profileSnapshot: snapshot" $DEMO/snapshot.ts'
pass_if "demo:dev: DIRECT_URL also points to the demo (L-03)" 'grep -q "DIRECT_URL: databaseUrl" scripts/demo/demo-env-lib.mjs'
pass_if "guards: local hosts only, _demo name, not production, not the source" 'grep -q "NODE_ENV === .production." $DEMO/guards.ts && grep -q "endsWith(._demo.)" $DEMO/guards.ts && grep -q "LOCAL_HOSTS.has" $DEMO/guards.ts && grep -q "cannot be the development database" $DEMO/guards.ts'
pass_if "reset: one transaction; table names validated before TRUNCATE" 'grep -q "target.\$transaction" $DEMO/reset.ts && grep -q "quoteTable(t.tablename)" $DEMO/reset.ts'
pass_if "CLI: asks RECREAR unless --yes; refuses without a terminal" 'grep -q "CONFIRM_WORD" $DBP/prisma/demo-reset.ts && grep -q "process.stdin.isTTY" $DBP/prisma/demo-reset.ts'
pass_if "demo:dev: mail only to the log, own Redis keys and photo folder" 'grep -q "MAIL_PROVIDER: .log." scripts/demo/demo-env-lib.mjs && grep -q "REDIS_KEY_PREFIX: .alqdemo:." scripts/demo/demo-env-lib.mjs && grep -q ".storage-demo" scripts/demo/demo-env-lib.mjs && grep -q "^\.storage-demo/" .gitignore'
pass_if "showcase data fictitious (example.com, no real phones)" '! grep -nE "@(gmail|hotmail|outlook|yahoo)\." $SHOW/*.ts && grep -q "@example.com" $SHOW/plan.ts'
pass_if "no migration, API, web, site or shared changes" 'git diff --quiet HEAD -- packages/database/prisma/migrations packages/database/prisma/schema.prisma apps packages/shared packages/email functions'
pass_if "no dependency changes (lockfile untouched)" 'git diff --quiet HEAD -- pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json && [ -z "$(git diff HEAD -- package.json $DBP/package.json | grep -E "^[-+] " | grep -vE "demo:(reset|dev)")" ]'
pass_if "no eval / new Function / secrets in the diff" '! grep -nE "eval\(|new Function" $SHOW/*.ts $DEMO/*.ts scripts/demo/*.mjs && ! { git diff HEAD; git ls-files -o --exclude-standard | grep -v "\.log$" | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|cfat_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}"'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B34)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
