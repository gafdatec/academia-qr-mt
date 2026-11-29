#!/usr/bin/env bash
# =============================================================================
# B32 verification (automatic license delivery from the Panel Acadexy: KV + /api/licencia +
# pull in the daily maintenance job, decision 66), run by the HUMAN from the repo root AFTER
# `bash apply-b32.sh` (and with PB8 already applied in the panel repo):
#   bash scripts/verify-b32.sh 2>&1 | tee verify-b32.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), rebuilds the TEST database (test:int) and runs the api e2e suite on
# it, compiles the Pages Functions with wrangler in a temp dir and runs /api/licencia with a fake
# KV, and runs the panel contract check (1.3.0) against this working tree (PANEL_DIR, default
# ~/projects/acadexy-panel). Never calls Cloudflare, Railway or the network.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
MOD=$API/src/modules/subscription
SITE=apps/site
DEL=$SHR/src/license-delivery.ts
SVC=$MOD/license-delivery.service.ts
ACT=$MOD/license-activation.service.ts
FN=$SITE/src/server/licencia.ts
PANEL_DIR="${PANEL_DIR:-$HOME/projects/acadexy-panel}"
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
pass_if "base contains 60fa72e (B31 closed), B32 applied on top and not committed" 'git merge-base --is-ancestor 60fa72e HEAD && [ -f docs/modules/b32-license-delivery.md ] && ! git ls-files --error-unmatch docs/modules/b32-license-delivery.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B32 FILES AND DOCS"
for f in $DEL $SHR/src/license-delivery.spec.ts $SHR/src/license-pull.ts $SVC $MOD/license-delivery.service.spec.ts \
         $API/src/infra/config/env.license.ts $API/src/infra/config/env.license.spec.ts $API/test/b32-license-delivery.e2e-spec.ts \
         $FN $SITE/src/server/licencia.spec.ts functions/api/licencia.ts docs/modules/b32-license-delivery.md scripts/verify-b32.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for f in $DEL $SVC $ACT $FN $SITE/src/server/licencia.spec.ts $MOD/license-delivery.service.spec.ts; do
  n=$(wc -l <"$f"); pass_if "$f < 300 lines ($n)" '[ "$n" -lt 300 ]' "$n"
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b32(-fix[0-9]+)?\.sh|verify-b32(-[a-z0-9]+)?\.log|b32(-fix[0-9]+)?\.patch|security-audit-[bB]32\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(AGENTS\.md|apps/api/\.env\.example|apps/api/src/infra/config/env(\.schema|\.license|\.license\.spec)\.ts|apps/api/src/modules/notifications/(maintenance\.service|notifications\.module)\.ts|apps/api/src/modules/subscription/(license-activation\.service|license-delivery\.service(\.spec)?|subscription\.module)\.ts|apps/api/test/(b32-license-delivery\.e2e-spec|support/create-test-app)\.ts|apps/site/src/server/licencia(\.spec)?\.ts|functions/api/licencia\.ts|packages/shared/src/(index|notifications|license-pull|license-delivery(\.spec)?)\.ts|docs/(ARQUITECTURA\.md|deploy/(cloudflare-pages|railway|primera-instalacion)\.md|modules/README\.md|modules/b32-license-delivery\.md)|scripts/verify-b32\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B32 files changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.57 (B32 note, roadmap row, decision 66; v2.56 kept)" 'grep -q "Versión 2.57" docs/ARQUITECTURA.md && grep -q "Cambios v2.57 (B32)" docs/ARQUITECTURA.md && grep -q "Cambios v2.56 (B31)" docs/ARQUITECTURA.md && grep -q "^| \*\*B32\*\* |" docs/ARQUITECTURA.md && grep -q "^66\. \*\*Licencias que llegan solas" docs/ARQUITECTURA.md'
pass_if "AGENTS.md, modules README and deploy guides mention B32" 'grep -q "License delivery (B32)" AGENTS.md && grep -q "b32-license-delivery.md" docs/modules/README.md && grep -q "^## Entrega de licencias (B32)" docs/deploy/cloudflare-pages.md && grep -q "LICENSE_DELIVERY_TOKEN" docs/deploy/railway.md && grep -q "Emitir y enviar" docs/deploy/primera-instalacion.md'
pass_if "functions/api/licencia.ts only re-exports onRequest" '[ "$(grep -vE "^\s*(//|$)" functions/api/licencia.ts)" = "export { onRequest } from '"'"'../../apps/site/src/server/licencia'"'"';" ]'
pass_if "license-delivery.ts = panel contract (only the base64url import differs)" '[ ! -f "$PANEL_DIR/packages/contracts/src/license-delivery.ts" ] || diff <(grep -vE "^(import|//| \*|/\*\*)" "$PANEL_DIR/packages/contracts/src/license-delivery.ts") <(grep -vE "^(import|//| \*|/\*\*)" $DEL) >/dev/null'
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
for pair in "@alq/api:247" "@alq/shared:240" "@alq/web:826" "@alq/email:16" "@alq/site:88"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: license-delivery, licencia, service and env specs ran" 'for s in license-delivery.spec.ts licencia.spec.ts license-delivery.service.spec.ts env.license.spec.ts; do nocolor "$TMP/unit.out" | grep -q "$s" || exit 1; done'
step "build (root)"            pnpm build
pass_if "site build exported (out/index.html)" '[ -s apps/site/out/index.html ]'
fi

if want 4; then
section "4. DOCKER (no migration in B32)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "no migration added by B32" '[ -z "$(git status --short --untracked-files=all -- $DBP)" ]'
fi

if want 5; then
section "5. DATABASE INTEGRATION + API E2E (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 72; then SUMMARY+=("PASS  test:int all passed, >= 72 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 72, all passed)"); fi
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 330; then SUMMARY+=("PASS  api e2e all passed, >= 330 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 330, all passed)"); fi
pass_if "e2e ran b32-license-delivery, b17-license and b30-plan-catalog" 'for s in b32-license-delivery b17-license b30-plan-catalog; do nocolor "$TMP/out" | grep -q "$s.e2e-spec.ts" || exit 1; done'
fi

if want 6; then
section "6. COMPILED PAGES FUNCTIONS (wrangler, fake KV, no network)"
[ -s $SHR/dist/index.js ] || step "build @alq/shared" pnpm --filter @alq/shared build
step "wrangler pages functions build" bash -c "cd '$TMP' && CI=1 WRANGLER_SEND_METRICS=false npx --yes wrangler@4 pages functions build --outdir '$TMP/fn' '$ROOT/functions'"
pass_if "no .wrangler/ left in the repo" '[ ! -e .wrangler ]'
cat >"$TMP/smoke.mjs" <<'JS'
const mod = await import(process.argv[2]);
const shared = await import(process.argv[3]);
const store = new Map();
const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } };
const token = 'dGVzdC1kZWxpdmVyeS10b2tlbi1vZi1sb3MtYW5kZXM';
const licenseId = '0193c0de-1a2b-7c3d-8e4f-5a6b7c8d9e01';
const envelope = await shared.sealLicense({ license: `ALQL1.${'a'.repeat(40)}.${'b'.repeat(86)}`,
  deliveryToken: token, instanceId: 'los-andes', licenseId, issuedAt: '2026-12-01T15:00:00.000Z' });
store.set('license:los-andes', JSON.stringify({ v: shared.LICENSE_DELIVERY_VERSION,
  tokenSha256: await shared.deliveryTokenSha256(token), envelope }));
const env = { LICENSE_KV: kv, ASSETS: { fetch: () => new Response('asset') } };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const url = 'https://acadexy.app/api/licencia?instance=los-andes';
const call = (init, e = env, u = url) => mod.default.fetch(new Request(u, init), e, ctx);
const auth = { Authorization: `Bearer ${token}` };
const noauth = await call({});
const wrong = await call({ headers: { Authorization: `Bearer ${'Z'.repeat(43)}` } });
const browser = await call({ headers: { ...auth, Origin: 'https://evil.example' } });
const none = await call({ headers: auth }, env, 'https://acadexy.app/api/licencia?instance=otra');
const got = await call({ headers: auth });
const body = await got.json();
const opened = await shared.openLicense(body.envelope, token);
const ack = await call({ method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ licenseId, result: 'ACTIVATED', code: null }) });
const stored = shared.parseLicenseAckRecord(store.get('license-ack:los-andes') ?? '');
const off = await call({ headers: auth }, { ASSETS: env.ASSETS });
const del = await call({ method: 'DELETE', headers: auth });
console.log(`NOAUTH=${noauth.status} WRONG=${wrong.status} BROWSER=${browser.status} NONE=${none.status} PULL=${got.status} OPEN=${opened.startsWith('ALQL1.')} ACK=${ack.status} STORED=${stored?.result} OFF=${off.status} DELETE=${del.status} NOSTORE=${got.headers.get('cache-control')} CORS=${got.headers.get('access-control-allow-origin')}`);
JS
step "compiled /api/licencia answers (fake KV)" node "$TMP/smoke.mjs" "$TMP/fn/index.js" "$ROOT/$SHR/dist/index.js"
pass_if "compiled: 401 / 401 / 403 Origin / 404 none / pull+open / ack stored / 404 off / 405" 'grep -q "NOAUTH=401 WRONG=401 BROWSER=403 NONE=404 PULL=200 OPEN=true ACK=200 STORED=ACTIVATED OFF=404 DELETE=405 NOSTORE=no-store CORS=null" "$TMP/out"'
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "seal: HKDF-SHA-256 + AES-GCM with AAD, random IV" 'grep -q "name: .HKDF.," $DEL && grep -q "hash: .SHA-256." $DEL && grep -q "additionalData: utf8(licenseDeliveryAad(" $DEL && grep -q "getRandomValues(new Uint8Array(12))" $DEL'
pass_if "site: Bearer compared by SHA-256 in constant time, no CORS, no-store" 'grep -q "diff |= a.charCodeAt(i) ^ b.charCodeAt(i)" $FN && grep -q "entry.tokenSha256" $FN && ! grep -qi "access-control" $FN && grep -q "no-store" $FN'
pass_if "site: refuses any Origin and acks only the license in KV" 'grep -q "request.headers.has(.Origin.)" $FN && grep -q "ack.data.licenseId !== licenseId" $FN'
pass_if "api: pull with no redirects, timeout, size cap; token only in the header" 'grep -q "redirect: .error." $SVC && grep -q "AbortSignal.timeout" $SVC && grep -q "MAX_BODY_BYTES" $SVC && grep -qF "Bearer \${request.token}" $SVC'
pass_if "api: activation only through activateFromSystem (same rules as LICENSE_TOKEN)" 'grep -q "activateFromSystem(license, .DELIVERY.)" $SVC && grep -q "activateFromSystem(token, .LICENSE_TOKEN.)" $ACT && grep -q "assertNotOutdated" $ACT && grep -q "assertSameCustomer" $ACT && grep -q "checkLicense(token, this.keys())" $ACT'
pass_if "token and license never logged (api + site)" '! grep -nE "(logger\.[a-z]+|console\.[a-z]+)\(.*\\\$\{[^}]*(token|license|envelope)" $SVC $FN $ACT'
pass_if "e2e never use the network (fetcher replaced, token emptied)" 'grep -q "LICENSE_DELIVERY_FETCHER" $API/test/support/create-test-app.ts && grep -q "LICENSE_DELIVERY_TOKEN: .." $API/test/support/create-test-app.ts'
pass_if "LICENSE_DELIVERY_URL https only, no query" 'grep -qF "protocol: /^https\$/" $API/src/infra/config/env.license.ts && grep -q "new URL(v).search" $API/src/infra/config/env.license.ts'
pass_if "no eval / new Function / innerHTML" '! grep -nE "eval\(|new Function|innerHTML" $DEL $SVC $FN'
pass_if "no database, web, license.ts, catalog.ts or CSP changes" 'git diff --quiet HEAD -- packages/database apps/web packages/shared/src/license.ts packages/shared/src/catalog.ts apps/site/public/_headers apps/site/Caddyfile'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
pass_if "no private key in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|\"d\": *\"[A-Za-z0-9_-]{43}\"|cfat_[A-Za-z0-9]{20,}"'
step "pnpm audit --prod"       pnpm audit --prod
fi

if want 8; then
section "8. PANEL CONTRACT CHECK (1.3.0 with PB8 applied in the panel)"
if [ -f "$PANEL_DIR/scripts/contracts/check-academia-qr.mjs" ]; then
  step "panel @acp/contracts build" pnpm -C "$PANEL_DIR" --filter @acp/contracts build
  step "@alq/shared build"          pnpm --filter @alq/shared build
  step "check-academia-qr.mjs"      node "$PANEL_DIR/scripts/contracts/check-academia-qr.mjs" "$ROOT"
  pass_if "contract 1.3.0: 0 FAIL, golden licenses and delivery sample verified here" 'grep -qE "^contract 1\.3\.0 .* 0 FAIL" "$TMP/out" && grep -q "PASS  delivery: academia-qr opens the sample" "$TMP/out" && grep -q "PASS  golden license basic-monthly-dni: academia-qr verifies it" "$TMP/out"'
else SUMMARY+=("FAIL  panel repo not found at $PANEL_DIR (set PANEL_DIR)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
