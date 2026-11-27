#!/usr/bin/env bash
# =============================================================================
# B28 verification (signup from the site: Pages Function /api/registro + Turnstile + Resend),
# run by the HUMAN from the repo root AFTER applying B28:
#   bash scripts/verify-b28.sh 2>&1 | tee verify-b28.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Section 2 compiles the Function with `npx --yes wrangler@4` (downloaded once, not a dependency)
# and calls the compiled bundle with fake env values: nothing is sent anywhere.
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
FN=apps/site/src/server/registro.ts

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

nocolor() { sed 's/\x1b\[[0-9;]*m//g'; }
vitest_count() { printf '%s\n' "$1" | nocolor | grep -E 'Tests +[0-9]+ passed' | tail -1; }
# ---------------------------------------------------------------------------
if want 1; then
section "1. FILES AND STATIC CHECKS"
for f in functions/api/registro.ts $FN apps/site/src/server/registro.spec.ts \
  packages/shared/src/signup.ts packages/shared/src/signup.spec.ts docs/modules/b28-signup-intake.md; do
  LABEL="exists: $f"; check test -s "$f"
done
for f in $FN packages/shared/src/signup.ts functions/api/registro.ts; do
  n=$(wc -l <"$f"); [ "$n" -lt 300 ] && add_pass "$f < 300 lines ($n)" || add_fail "$f < 300 lines" "$n"
done
LABEL="functions/api/registro.ts only re-exports onRequest"; check bash -c "[ \"\$(grep -vE '^\s*(//|$)' functions/api/registro.ts)\" = \"export { onRequest } from '../../apps/site/src/server/registro';\" ]"
LABEL="shared index exports signup.js"; check grep -q "export \* from './signup.js';" packages/shared/src/index.ts
LABEL="schema: profile reuses AcademyProfileInputSchema"; check grep -q 'profile: AcademyProfileInputSchema' packages/shared/src/signup.ts
LABEL="schema version acadexy.signup/1 + privacy registro-1.0"; check bash -c "grep -q \"SIGNUP_SCHEMA_VERSION = 'acadexy.signup/1'\" packages/shared/src/signup.ts && grep -q \"SIGNUP_PRIVACY_VERSION = 'registro-1.0'\" packages/shared/src/signup.ts"
LABEL="ARQUITECTURA v2.51 + decision 60 + roadmap B28"; check bash -c "grep -q 'Versión 2.51' docs/ARQUITECTURA.md && grep -q 'Cambios v2.51 (B28)' docs/ARQUITECTURA.md && grep -q '^60\. \*\*Registro desde el sitio' docs/ARQUITECTURA.md && grep -q '^| \*\*B28\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md + modules README + cloudflare-pages.md mention B28"; check bash -c "grep -q 'Signup (B28)' AGENTS.md && grep -q 'b28-signup-intake.md' docs/modules/README.md && grep -q 'Registro de academias (B28)' docs/deploy/cloudflare-pages.md"
LABEL="no API, web, database, email, dependency or lockfile changes"; check git diff --quiet HEAD -- apps/api apps/web apps/e2e packages/database packages/email package.json pnpm-lock.yaml turbo.json pnpm-workspace.yaml biome.json apps/site/package.json packages/shared/package.json
LABEL="site CSP unchanged in B28 (Turnstile comes with F32)"; check git diff --quiet HEAD -- apps/site/public/_headers apps/site/Caddyfile
LABEL="no .env tracked"; check bash -c "[ -z \"\$(git ls-files | grep '\.env$' | grep -v '\.example$' || true)\" ]"
allowed='^(functions/api/registro\.ts|apps/site/src/server/registro(\.spec)?\.ts|packages/shared/src/signup(\.spec)?\.ts|packages/shared/src/index\.ts|AGENTS\.md|docs/ARQUITECTURA\.md|docs/deploy/cloudflare-pages\.md|docs/modules/README\.md|docs/modules/b28-signup-intake\.md|scripts/verify-b28\.sh|b28(-fix[0-9]+)?\.patch|apply-b28(-fix[0-9]+)?\.sh|verify-b28\.log|security-audit-b28\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only B28 files changed" || add_fail "only B28 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests + compiled Pages Function)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "shared: signup.spec.ts" "pnpm --filter @alq/shared exec vitest run src/signup.spec.ts"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 10 ] && add_pass "shared: 10+ signup tests ($line)" || add_fail "shared: 10+ signup tests" "$line"
run_cmd "site: registro.spec.ts" "pnpm --filter @alq/site exec vitest run src/server"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 15 ] && add_pass "site: 15+ function tests ($line)" || add_fail "site: 15+ function tests" "$line"
# Run from $TMP: wrangler writes a .wrangler/ cache in its working directory (never in the repo).
run_cmd "wrangler pages functions build" "cd '$TMP' && CI=1 WRANGLER_SEND_METRICS=false npx --yes wrangler@4 pages functions build --outdir '$TMP/fn' '$ROOT/functions'"
LABEL="no .wrangler/ left in the repo"; check test ! -e .wrangler
LABEL="compiled bundle exists"; check test -s "$TMP/fn/index.js"
cat >"$TMP/smoke.mjs" <<'JS'
const mod = await import(process.argv[2]);
const env = { RESEND_API_KEY: 'x', TURNSTILE_SECRET_KEY: 'y', ALLOWED_ORIGINS: 'https://acadexy.app',
  SIGNUP_MAIL_FROM: 'a', SIGNUP_MAIL_TO: 'b', ASSETS: { fetch: () => new Response('asset') } };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const call = (init) => mod.default.fetch(new Request('https://acadexy.app/api/registro', init), env, ctx);
const get = await call({ method: 'GET' });
const evil = await call({ method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
const page = await mod.default.fetch(new Request('https://acadexy.app/'), env, ctx);
console.log(`GET=${get.status} EVIL=${evil.status} PAGE=${await page.text()} NOSTORE=${evil.headers.get('cache-control')}`);
JS
run_cmd "compiled Function answers (fake env, no network)" "node '$TMP/smoke.mjs' '$TMP/fn/index.js'"
LABEL="compiled: GET 405, foreign origin 403 no-store, pages served as assets"; check grep -q 'GET=405 EVIL=403 PAGE=asset NOSTORE=no-store' "$TMP/out"
fi

# ---------------------------------------------------------------------------
if want 3; then
section "3. DEFINITION OF DONE (clean state, root)"
run_cmd "clean build artifacts" "rm -rf apps/*/.next apps/*/dist packages/*/dist .turbo apps/*/.turbo packages/*/.turbo && echo cleaned"
run_cmd "pnpm install --frozen-lockfile" "pnpm install --frozen-lockfile"
run_cmd "lint (root, includes functions/)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
set +e; pnpm test >"$TMP/test.out" 2>&1; code=$?; set -e
tail -n 40 "$TMP/test.out"; record "test (root)" "$code"
run_cmd "build (root)" "pnpm build"
fi

# ---------------------------------------------------------------------------
if want 4; then
section "4. SECURITY STATIC CHECKS"
LABEL="no secret values or the Gmail inbox hard-coded in code"; check bash -c "! grep -nE 're_[A-Za-z0-9]{12,}|0x4AAA|gafdatec@gmail\.com' $FN functions/api/registro.ts packages/shared/src/signup.ts"
LABEL="errors never echo values (fields = paths only)"; check grep -q "i.path.join('.')" $FN
LABEL="logs: only submission id + mail status"; check bash -c "[ \"\$(grep -c 'console\.' $FN)\" = 2 ] && grep -q 'registro: \${input.submissionId} mail=\${status}' $FN && grep -q 'registro: missing env \${missing}' $FN"
LABEL="Resend call idempotent per submission"; check grep -q "'Idempotency-Key': \`signup-\${input.submissionId}\`" $FN
LABEL="Turnstile checks action and hostname"; check bash -c "grep -q 'out.action === TURNSTILE_ACTION' $FN && grep -q 'hosts.includes(out.hostname)' $FN"
LABEL="single-line text rejects control characters"; check grep -q 'must be a single line of text' packages/shared/src/signup.ts
LABEL="no eval / new Function / innerHTML"; check bash -c "! grep -nE 'eval\(|new Function|innerHTML' $FN packages/shared/src/signup.ts"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
