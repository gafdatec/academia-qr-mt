#!/usr/bin/env bash
# =============================================================================
# B26 verification (first Railway installation: runbook + check-install.mjs), run by the
# HUMAN from the repo root AFTER applying B26:
#   bash scripts/verify-b26.sh 2>&1 | tee verify-b26.log
# Paste ONLY the SUMMARY block in the chat.
# Optional live checks (real DNS / Resend records, nothing is created):
#   B26_LIVE=1 bash scripts/verify-b26.sh 2>&1 | tee verify-b26.log
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"; [ -n "${MOCK_PID:-}" ] && kill "$MOCK_PID" 2>/dev/null || true' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
CHECK="node scripts/deploy/check-install.mjs"

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
add_pass() { SUMMARY+=("PASS  $1"); }
add_fail() { SUMMARY+=("FAIL  $1${2:+ -> $2}"); }
check() { if "$@" >/dev/null 2>&1; then add_pass "$LABEL"; else add_fail "$LABEL"; fi; }
run_cmd() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  set +e; bash -c "$*" >"$TMP/out" 2>&1; local code=$?; set -e
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
}
# Runs check-install and keeps stdout + exit code (no set -e abort).
run_check() { set +e; "$@" >"$TMP/check.out" 2>&1; CHECK_EXIT=$?; set -e; }
nocolor() { sed 's/\x1b\[[0-9;]*m//g'; }

# ---------------------------------------------------------------------------
if want 1; then
section "1. FILES AND STATIC CHECKS"
for f in docs/deploy/primera-instalacion.md docs/modules/b26-first-install.md \
  scripts/deploy/check-install.mjs scripts/deploy/check-lib.mjs scripts/deploy/check-net.mjs \
  scripts/deploy/check-vars.mjs scripts/deploy/check-preflight.mjs scripts/deploy/check-verify.mjs \
  scripts/brand/sync-brand-css.mjs apps/api/src/infra/config/install-check.spec.ts; do
  LABEL="exists: $f"; check test -s "$f"
done
for f in scripts/deploy/*.mjs scripts/brand/sync-brand-css.mjs; do
  n=$(wc -l <"$f"); [ "$n" -lt 300 ] && add_pass "$f < 300 lines ($n)" || add_fail "$f < 300 lines" "$n"
done
LABEL="ci.yml runs on push to academia/**"; check grep -qE 'branches: \[main, "academia/\*\*"\]' .github/workflows/ci.yml
LABEL="ci.yml pull_request still only main"; check bash -c "grep -A1 'pull_request:' .github/workflows/ci.yml | grep -q 'branches: \[main\]'"
LABEL="ARQUITECTURA v2.48 + decisions 56 and 57"; check bash -c "grep -q 'Versión 2.48' docs/ARQUITECTURA.md && grep -q 'Cambios v2.48 (B26)' docs/ARQUITECTURA.md && grep -q '^57\. \*\*Primera instalación' docs/ARQUITECTURA.md && grep -q '^56\. ' docs/ARQUITECTURA.md"
LABEL="railway.md: no landing service, Resend sa-east-1, links the runbook"; check bash -c "! grep -q 'apps/landing/Dockerfile' docs/deploy/railway.md && grep -q 'sa-east-1' docs/deploy/railway.md && grep -q 'primera-instalacion.md' docs/deploy/railway.md"
LABEL="BRANDING.md: branch + sync script, no NEXT_PUBLIC_QR_PUBLIC_KEY"; check bash -c "grep -q 'sync-brand-css.mjs' docs/BRANDING.md && ! grep -q 'NEXT_PUBLIC_QR_PUBLIC_KEY' docs/BRANDING.md"
LABEL="AGENTS.md + modules README mention B26"; check bash -c "grep -q 'primera-instalacion.md' AGENTS.md && grep -q 'b26-first-install.md' docs/modules/README.md"
LABEL="web specs use BRAND.name (no hard-coded Acadexy in the WhatsApp text)"; check bash -c "! grep -q \"'Hola, soy de Acadexy\" apps/web/src/lib/subscription/subscription.spec.ts 'apps/web/src/app/(admin)/admin/mi-plan/my-plan-screen.spec.tsx'"
LABEL="runbook: no secret-looking values"; check bash -c "! grep -qE 're_[A-Za-z0-9]{16,}|ALQL1\.[A-Za-z0-9]' docs/deploy/primera-instalacion.md"
LABEL="no API source, database, email, dependency or lockfile changes"; check git diff --quiet HEAD -- apps/api/src/modules apps/api/src/common apps/api/src/infra/config/env.schema.ts packages/database packages/email packages/shared/src package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json turbo.json
LABEL="no .env tracked"; check bash -c "[ -z \"\$(git ls-files | grep '\.env$' | grep -v '\.example$' || true)\" ]"
allowed='^(\.github/workflows/ci\.yml|AGENTS\.md|apps/api/src/infra/config/install-check\.spec\.ts|apps/web/src/app/\(admin\)/admin/mi-plan/my-plan-screen\.spec\.tsx|apps/web/src/lib/subscription/subscription\.spec\.ts|docs/ARQUITECTURA\.md|docs/BRANDING\.md|docs/deploy/primera-instalacion\.md|docs/deploy/railway\.md|docs/modules/README\.md|docs/modules/b26-first-install\.md|scripts/brand/.*|scripts/deploy/.*|scripts/verify-b26\.sh|b26(-fix[0-9]+)?\.patch|apply-b26(-fix[0-9]+)?\.sh|verify-b26\.log|security-audit-b26\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only B26 files changed" || add_fail "only B26 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. check-install.mjs BEHAVIOR (offline: fixtures and a local mock)"
run_check $CHECK; [ "$CHECK_EXIT" = 2 ] && add_pass "no command -> usage, exit 2" || add_fail "no command -> exit 2" "exit $CHECK_EXIT"
run_check $CHECK verify Bad_ID; [ "$CHECK_EXIT" = 1 ] && grep -q 'formato válido' "$TMP/check.out" && add_pass "invalid INSTANCE_ID -> FAIL" || add_fail "invalid INSTANCE_ID -> FAIL" "exit $CHECK_EXIT"
run_check $CHECK verify demo; [ "$CHECK_EXIT" = 1 ] && grep -q 'no reservado' "$TMP/check.out" && add_pass "reserved INSTANCE_ID -> FAIL" || add_fail "reserved INSTANCE_ID -> FAIL" "exit $CHECK_EXIT"
run_check $CHECK verify academia-x --bogus; [ "$CHECK_EXIT" = 2 ] && add_pass "unknown option -> exit 2" || add_fail "unknown option -> exit 2" "exit $CHECK_EXIT"

# vars fixtures: a good installation, then one cron with another secret.
mkdir -p "$TMP/vars"
node --input-type=module - "$TMP/vars" <<'EOF'
import { writeFileSync } from 'node:fs';
const dir = process.argv[2];
const cron = 'C'.repeat(64);
const api = {
  NODE_ENV: 'production', PORT: '4000', APP_URL: 'https://academia-x.acadexy.app', CLIENT_IP_HEADER: 'x-real-ip',
  DATABASE_URL: 'postgresql://alq_app:SECRETDBPW@postgres.railway.internal:5432/railway', DATABASE_POOL_MAX: '5',
  DIRECT_URL: 'postgresql://postgres:SECRETOWNER@h:5432/railway', APP_DB_PASSWORD: 'P'.repeat(40),
  REDIS_URL: 'redis://default:SECRETREDIS@redis.railway.internal:6379', JWT_ACCESS_SECRET: 'J'.repeat(64), CRON_SECRET: cron,
  QR_SIGNING_PRIVATE_KEY: 'Q'.repeat(43), STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://storage.railway.app', S3_BUCKET: 'b',
  S3_REGION: 'auto', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', MAIL_PROVIDER: 'resend', RESEND_API_KEY: `re_${'R'.repeat(30)}`,
  MAIL_FROM: 'Academia X <academia-x@notificaciones.acadexy.app>', MAIL_REPLY_TO: 'contacto@academiax.pe',
  SEED_ADMIN_EMAIL: 'admin@academiax.pe', INSTANCE_ID: 'academia-x', LICENSE_PUBLIC_KEY: 'L'.repeat(43),
};
const w = (n, v) => writeFileSync(`${dir}/${n}.json`, JSON.stringify(v));
w('api', api);
w('web', { API_INTERNAL_URL: 'http://api.railway.internal:4000', PHOTO_STORAGE_ORIGIN: 'https://b.storage.railway.app' });
for (const c of ['cron-billing', 'cron-maintenance', 'cron-reminders', 'cron-purge'])
  w(c, [{ name: 'API_INTERNAL_URL', value: 'http://api.railway.internal:4000' }, { name: 'CRON_SECRET', value: cron }]);
w('db-backup', { DIRECT_URL: 'x', BACKUP_S3_ENDPOINT: 'x', BACKUP_S3_BUCKET: 'x', BACKUP_S3_ACCESS_KEY_ID: 'x', BACKUP_S3_SECRET_ACCESS_KEY: 'x' });
EOF
run_check $CHECK vars academia-x --from-dir "$TMP/vars"; cat "$TMP/check.out" | tail -4
[ "$CHECK_EXIT" = 0 ] && add_pass "vars: good installation -> RESULT PASS" || add_fail "vars: good installation -> PASS" "exit $CHECK_EXIT"
if grep -qE 'SECRETDBPW|SECRETOWNER|SECRETREDIS|CCCCCCCCCCCCCCCC|JJJJJJJJJJJJJJJJ|RRRRRRRRRRRRRRRR|QQQQQQQQQQQQQQQQ' "$TMP/check.out"; then
  add_fail "vars: no secret value printed"; else add_pass "vars: no secret value printed"; fi
node -e "const f=process.argv[1];const fs=require('fs');const j=JSON.parse(fs.readFileSync(f));j[1].value='D'.repeat(64);fs.writeFileSync(f,JSON.stringify(j))" "$TMP/vars/cron-purge.json"
node -e "const f=process.argv[1];const fs=require('fs');const j=JSON.parse(fs.readFileSync(f));j.SEED_ADMIN_PASSWORD='temporal-123';fs.writeFileSync(f,JSON.stringify(j))" "$TMP/vars/api.json"
run_check $CHECK vars academia-x --from-dir "$TMP/vars"
[ "$CHECK_EXIT" = 1 ] && grep -q 'FAIL  cron-purge: CRON_SECRET igual' "$TMP/check.out" && add_pass "vars: cron with another secret -> FAIL" || add_fail "vars: cron with another secret -> FAIL"
grep -q 'WARN  api: SEED_ADMIN_PASSWORD' "$TMP/check.out" && add_pass "vars: SEED_ADMIN_PASSWORD -> WARN before login" || add_fail "vars: SEED_ADMIN_PASSWORD -> WARN"
run_check $CHECK vars academia-x --from-dir "$TMP/vars" --after-login
grep -q 'FAIL  api: SEED_ADMIN_PASSWORD' "$TMP/check.out" && add_pass "vars --after-login: SEED_ADMIN_PASSWORD -> FAIL" || add_fail "vars --after-login: SEED_ADMIN_PASSWORD -> FAIL"
grep -q 'temporal-123' "$TMP/check.out" && add_fail "vars: temporary password not printed" || add_pass "vars: temporary password not printed"

# verify against a local mock of web + api (same routes and headers as the real app).
cat >"$TMP/mock.mjs" <<'EOF'
import { createServer } from 'node:http';
const [mode, port] = [process.argv[2], Number(process.argv[3])];
const sec = { 'content-security-policy': "default-src 'self'; img-src 'self' data: blob:", 'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()', 'x-robots-tag': 'noindex, nofollow' };
createServer((req, res) => {
  const j = (c, b) => { res.writeHead(c, { 'content-type': 'application/json', ...sec }); res.end(JSON.stringify(b)); };
  const u = req.url;
  if (u === '/healthz') { res.writeHead(200, sec); return res.end('ok'); }
  if (u === '/ingresar' || u === '/legal/terminos') { res.writeHead(200, { 'content-type': 'text/html', ...sec }); return res.end('<html></html>'); }
  if (u === '/robots.txt') { res.writeHead(200); return res.end('User-Agent: *\nDisallow: /\n'); }
  if (u === '/api/v1/health') return j(200, { status: 'ok', service: 'api' });
  if (u === '/api/v1/health/ready') return mode === 'nodb' ? j(503, {}) : j(200, { status: 'ok' });
  if (u === '/api/v1/legal') return j(200, [{}, {}]);
  if (u === '/api/v1/cron/maintenance' && req.method === 'POST') return j(mode === 'nocron' ? 503 : 401, {});
  if (u === '/api/v1/qr/public-key') return j(401, {});
  return j(404, {});
}).listen(port, '127.0.0.1');
EOF
PORT_MOCK=$((40000 + RANDOM % 20000))
for mode in good nocron nodb; do
  node "$TMP/mock.mjs" "$mode" "$PORT_MOCK" & MOCK_PID=$!
  sleep 0.7
  run_check $CHECK verify academia-x --url "http://localhost:$PORT_MOCK"
  kill "$MOCK_PID" 2>/dev/null || true; wait "$MOCK_PID" 2>/dev/null || true; MOCK_PID=
  case "$mode" in
    good) tail -3 "$TMP/check.out"; [ "$CHECK_EXIT" = 0 ] && add_pass "verify (local mock): healthy -> PASS" || add_fail "verify (local mock): healthy -> PASS" "$(grep FAIL "$TMP/check.out" | head -3 | tr '\n' ' ')" ;;
    nocron) [ "$CHECK_EXIT" = 1 ] && grep -q 'CRON_SECRET no está definido' "$TMP/check.out" && add_pass "verify: cron 503 -> FAIL" || add_fail "verify: cron 503 -> FAIL" ;;
    nodb) [ "$CHECK_EXIT" = 1 ] && grep -q 'base de datos no responde' "$TMP/check.out" && add_pass "verify: database down -> FAIL" || add_fail "verify: database down -> FAIL" ;;
  esac
  PORT_MOCK=$((PORT_MOCK + 1))
done
run_check $CHECK verify academia-x --url "http://localhost:$PORT_MOCK"
[ "$CHECK_EXIT" = 1 ] && add_pass "verify: nothing listening -> FAIL" || add_fail "verify: nothing listening -> FAIL"
LABEL="mail: key never accepted from argv (unknown option)"; check bash -c "! $CHECK mail academia-x --key re_x"
fi

# ---------------------------------------------------------------------------
if want 3; then
section "3. DEFINITION OF DONE (clean state, root)"
run_cmd "clean build artifacts" "rm -rf apps/*/.next apps/*/dist packages/*/dist .turbo apps/*/.turbo packages/*/.turbo && echo cleaned"
run_cmd "pnpm install --frozen-lockfile" "pnpm install --frozen-lockfile"
run_cmd "lint (root)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
set +e; pnpm test >"$TMP/test.out" 2>&1; code=$?; set -e
tail -n 40 "$TMP/test.out"; record "test (root)" "$code"
grep -q 'install-check.spec.ts' "$TMP/test.out" && add_pass "api: install-check.spec.ts ran" || add_fail "api: install-check.spec.ts ran"
line="$(nocolor <"$TMP/test.out" | grep -E 'web:test: +Tests +' | tail -1 || true)"
re='Tests +([0-9]+) passed \(([0-9]+)\)'
if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge 818 ]; then
  add_pass "web unit tests all passed, >= 818 (${BASH_REMATCH[1]})"; else add_fail "web unit tests >= 818" "${line:-<no web Tests line>}"; fi
run_cmd "build (root)" "pnpm build"
run_cmd "sync-brand-css --check (base brand)" "node scripts/brand/sync-brand-css.mjs --check"
fi

# ---------------------------------------------------------------------------
if want 4; then
section "4. SECURITY STATIC CHECKS"
LABEL="scripts never print process.env / argv secrets"; check bash -c "! grep -nE 'console\.log\(.*(key|secret|token|password)' scripts/deploy/*.mjs"
LABEL="mail key not read from argv or env"; check bash -c "! grep -nE 'process\.env\.RESEND_API_KEY|--key' scripts/deploy/*.mjs"
LABEL="railway stdout never written to the terminal"; check bash -c "! grep -nE 'stdout\.write\(stdout|console\.log\(stdout' scripts/deploy/*.mjs"
LABEL="check scripts make no write calls to Railway/Resend (read + one test email)"; check bash -c "! grep -nE \"'(set|delete|up|redeploy|domain)'\" scripts/deploy/*.mjs && [ \$(grep -c \"method: 'POST'\" scripts/deploy/check-verify.mjs) = 2 ]"
run_cmd "pnpm audit --prod" "pnpm audit --prod"
fi

# ---------------------------------------------------------------------------
if [ "${B26_LIVE:-0}" = 1 ]; then
section "5. LIVE (real DNS and Resend records; creates nothing)"
run_check $CHECK preflight ensayo; cat "$TMP/check.out"
grep -q 'PASS  Resend: DKIM' "$TMP/check.out" && grep -q 'PASS  Resend: SPF' "$TMP/check.out" && add_pass "live: Resend records of notificaciones.acadexy.app" || add_fail "live: Resend records" "$(grep -E 'Resend|DNS' "$TMP/check.out" | tr '\n' ' ')"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
