#!/usr/bin/env bash
# =============================================================================
# B33 verification (buyer's web access to Gafda's electronic invoices: /comprobantes +
# POST /api/comprobantes + acadexy.receipt/1, decision 67), run by the HUMAN from the repo root
# AFTER `bash apply-b33.sh` (PB12 is already closed in the panel repo):
#   bash scripts/verify-b33.sh 2>&1 | tee verify-b33.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), rebuilds the TEST database (test:int) and runs the api e2e suite on
# it (B33 does not touch the API: regression only), compiles the Pages Functions with wrangler in
# a temp dir and runs /api/comprobantes with a fake KV, and runs the panel contract check (1.4.0,
# now strict for receipts) against this working tree (PANEL_DIR, default ~/projects/acadexy-panel).
# Never calls Cloudflare, Railway or the network.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
SITE=apps/site
REC=$SHR/src/receipt.ts
FN=$SITE/src/server/comprobantes.ts
LIB=$SITE/src/lib/receipt-lookup.ts
UI=$SITE/src/components/receipts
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
pass_if "base contains 0d03391 (B32 closed), B33 applied on top and not committed" 'git merge-base --is-ancestor 0d03391 HEAD && [ -f docs/modules/b33-receipt-lookup.md ] && ! git ls-files --error-unmatch docs/modules/b33-receipt-lookup.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B33 FILES AND DOCS"
for f in $REC $SHR/src/receipt.spec.ts $SHR/src/receipt.sample.json $FN $SITE/src/server/comprobantes.spec.ts \
         functions/api/comprobantes.ts $LIB $SITE/src/lib/receipt-lookup.spec.ts $UI/ReceiptLookup.tsx $UI/ReceiptResult.tsx \
         $SITE/src/app/comprobantes/page.tsx $SITE/src/app/receipts.css docs/modules/b33-receipt-lookup.md scripts/verify-b33.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for f in $REC $FN $LIB $UI/ReceiptLookup.tsx $UI/ReceiptResult.tsx $SITE/src/server/comprobantes.spec.ts; do
  n=$(wc -l <"$f"); pass_if "$f < 300 lines ($n)" '[ "$n" -lt 300 ]' "$n"
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b33(-fix[0-9]+)?\.sh|verify-b33(-[a-z0-9]+)?\.log|b33(-fix[0-9]+)?\.patch|security-audit-[bB]33\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(AGENTS\.md|apps/site/src/(app/(layout|sitemap)\.tsx?|app/receipts\.css|app/comprobantes/page\.tsx|components/Footer\.tsx|components/receipts/Receipt(Lookup|Result)\.tsx|content/site\.ts|lib/receipt-lookup(\.spec)?\.ts|server/comprobantes(\.spec)?\.ts)|functions/api/comprobantes\.ts|apps/api/test/support/create-test-app\.ts|packages/shared/src/(index\.ts|receipt(\.spec)?\.ts|receipt\.sample\.json)|docs/(ARQUITECTURA\.md|deploy/cloudflare-pages\.md|modules/README\.md|modules/b33-receipt-lookup\.md)|scripts/verify-b33\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B33 files changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.58 (B33 note, roadmap row, decision 67; v2.57 kept)" 'grep -q "Versión 2.58" docs/ARQUITECTURA.md && grep -q "Cambios v2.58 (B33)" docs/ARQUITECTURA.md && grep -q "Cambios v2.57 (B32)" docs/ARQUITECTURA.md && grep -q "^| \*\*B33\*\* |" docs/ARQUITECTURA.md && grep -q "^67\. \*\*El comprador ve sus comprobantes" docs/ARQUITECTURA.md'
pass_if "AGENTS.md, modules README and deploy guide mention B33" 'grep -q "Receipt lookup (B33)" AGENTS.md && grep -q "b33-receipt-lookup.md" docs/modules/README.md && grep -q "^## Consulta de comprobantes (B33)" docs/deploy/cloudflare-pages.md'
pass_if "functions/api/comprobantes.ts only re-exports onRequest" '[ "$(grep -vE "^\s*(//|$)" functions/api/comprobantes.ts)" = "export { onRequest } from '"'"'../../apps/site/src/server/comprobantes'"'"';" ]'
pass_if "receipt.ts = panel contract 1.4.0 (only the base64url import differs)" '[ -f "$PANEL_DIR/packages/contracts/src/receipt.ts" ] && diff <(grep -vE "^(import|//| \*|/\*\*)" "$PANEL_DIR/packages/contracts/src/receipt.ts") <(grep -vE "^(import|//| \*|/\*\*)" $REC) >/dev/null'
pass_if "receipt.sample.json = panel golden sample" '[ -f "$PANEL_DIR/packages/contracts/fixtures/receipt/sample.json" ] && cmp -s "$PANEL_DIR/packages/contracts/fixtures/receipt/sample.json" $SHR/src/receipt.sample.json'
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
for pair in "@alq/api:247" "@alq/shared:252" "@alq/web:826" "@alq/email:16" "@alq/site:98"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: receipt, comprobantes and receipt-lookup specs ran" 'for s in receipt.spec.ts comprobantes.spec.ts receipt-lookup.spec.ts; do nocolor "$TMP/unit.out" | grep -q "$s" || exit 1; done'
step "build (root)"            pnpm build
pass_if "site build exported (out/index.html, out/comprobantes.html)" '[ -s apps/site/out/index.html ] && [ -s apps/site/out/comprobantes.html ]'
fi

if want 4; then
section "4. DOCKER (no migration in B33)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "no migration added by B33" '[ -z "$(git status --short --untracked-files=all -- $DBP)" ]'
fi

if want 5; then
section "5. DATABASE INTEGRATION + API E2E (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 72; then SUMMARY+=("PASS  test:int all passed, >= 72 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 72, all passed)"); fi
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 330; then SUMMARY+=("PASS  api e2e all passed, >= 330 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 330, all passed)"); fi
pass_if "e2e ran b32-license-delivery and b30-plan-catalog (regression)" 'for s in b32-license-delivery b30-plan-catalog; do nocolor "$TMP/out" | grep -q "$s.e2e-spec.ts" || exit 1; done'
fi

if want 6; then
section "6. COMPILED PAGES FUNCTIONS (wrangler, fake KV, no network)"
[ -s $SHR/dist/index.js ] || step "build @alq/shared" pnpm --filter @alq/shared build
step "wrangler pages functions build" bash -c "cd '$TMP' && CI=1 WRANGLER_SEND_METRICS=false npx --yes wrangler@4 pages functions build --outdir '$TMP/fn' '$ROOT/functions'"
pass_if "no .wrangler/ left in the repo" '[ ! -e .wrangler ]'
cat >"$TMP/smoke.mjs" <<'JS'
const mod = await import(process.argv[2]);
const shared = await import(process.argv[3]);
const pepper = `${'P'.repeat(42)}A`;
const enc = (t) => shared.bytesToBase64Url(new TextEncoder().encode(t));
const payload = { v: shared.RECEIPT_VERSION, environment: 'PRODUCTION', issuer: { ruc: '20612538086', name: 'GAFDA E.I.R.L.' },
  type: '03', series: 'B001', number: 12, issueDate: '2026-12-04', currency: 'PEN', amountCents: 9322, igvCents: 1678,
  totalCents: 11000, customerDocumentType: 'DNI', customerDocument: '99000002', customerName: 'Prueba', description: 'Plan Básico',
  status: 'ACCEPTED', cancelledBy: null, reference: null, publishedAt: '2026-12-04T15:00:00.000Z', availableUntil: '2028-01-03',
  files: { pdf: enc('%PDF-1.7'), xml: enc('<Invoice/>'), cdr: null } };
const entry = await shared.sealReceipt({ pepper, payload });
const store = new Map([[shared.receiptKvKey('PRODUCTION', entry.id), JSON.stringify(entry)]]);
const kv = { get: async (k) => store.get(k) ?? null };
const env = { RECEIPT_KV: kv, RECEIPT_PEPPER: pepper, ALLOWED_ORIGINS: 'https://acadexy.app', ASSETS: { fetch: () => new Response('asset') } };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const lookup = { series: 'B001', number: 12, issueDate: '2026-12-04', totalCents: 11000, customerDocument: '99000002' };
const call = (body, headers = {}, e = env, method = 'POST') => mod.default.fetch(new Request('https://acadexy.app/api/comprobantes',
  { method, headers: { Origin: 'https://acadexy.app', 'Content-Type': 'application/json', ...headers }, body: method === 'POST' ? JSON.stringify(body) : undefined }), e, ctx);
const ok = await call(lookup);
const body = await ok.json();
const wrong = await call({ ...lookup, customerDocument: '99000003' });
const evil = await call(lookup, { Origin: 'https://evil.example' });
const off = await call(lookup, {}, { ASSETS: env.ASSETS, ALLOWED_ORIGINS: 'https://acadexy.app' });
const get = await call(null, {}, env, 'GET');
console.log(`FOUND=${ok.status} NAME=${body.receipt?.customerName} DOC=${'customerDocument' in (body.receipt ?? {})} WRONG=${wrong.status} EVIL=${evil.status} OFF=${off.status} GET=${get.status} NOSTORE=${ok.headers.get('cache-control')} CORS=${ok.headers.get('access-control-allow-origin')}`);
JS
step "compiled /api/comprobantes answers (fake KV)" node "$TMP/smoke.mjs" "$TMP/fn/index.js" "$ROOT/$SHR/dist/index.js"
pass_if "compiled: 200 found (no document echoed) / 404 wrong / 403 Origin / 503 off / 405 GET / no-store / no CORS" 'grep -q "FOUND=200 NAME=Prueba DOC=false WRONG=404 EVIL=403 OFF=503 GET=405 NOSTORE=no-store CORS=null" "$TMP/out"'
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "contract: HMAC pepper + HKDF + AES-GCM with AAD, random IV" 'grep -q "name: .HMAC., hash: .SHA-256." $REC && grep -q "name: .HKDF." $REC && grep -q "additionalData: aad(id, " $REC && grep -q "getRandomValues(new Uint8Array(12))" $REC'
pass_if "site: same-origin only, no CORS, no-store, KV read only" 'grep -q "origins.includes(request.headers.get(.Origin.)" $FN && ! grep -qi "access-control" $FN && grep -q "no-store" $FN && ! grep -q "\.put(" $FN'
pass_if "site: one 404 message for wrong and missing; document never echoed" 'grep -q "return fail(404, NOT_FOUND_MESSAGE)" $FN && [ "$(grep -c "fail(404" $FN)" = 1 ] && grep -q "customerDocument: _doc" $FN'
pass_if "site: lookup, pepper and files never logged" '! grep -nE "console\.[a-z]+\(.*(lookup|pepper|payload|receipt\.|files|\\\$\{)" $FN | grep -v "payload.environment"'
pass_if "page: no browser storage, no innerHTML, downloads from memory" '! grep -rnE "localStorage|sessionStorage|indexedDB|dangerouslySetInnerHTML|innerHTML" $UI $LIB $SITE/src/app/comprobantes && grep -q "URL.createObjectURL" $UI/ReceiptResult.tsx && grep -q "revokeObjectURL" $UI/ReceiptResult.tsx'
pass_if "page: same-origin fetch, no credentials" 'grep -q "fetch(./api/comprobantes." $UI/ReceiptLookup.tsx && grep -q "credentials: .omit." $UI/ReceiptLookup.tsx'
pass_if "money typed as text to cents (no parseFloat)" '! grep -nE "parseFloat|toFixed" $LIB'
pass_if "no eval / new Function" '! grep -nE "eval\(|new Function" $REC $FN $LIB $UI/*.tsx'
pass_if "e2e ignore the developer's CRON_SECRET (create-test-app only)" '[ "$(git diff --name-only HEAD -- apps/api)" = "apps/api/test/support/create-test-app.ts" ] && grep -q "CRON_SECRET: .." apps/api/test/support/create-test-app.ts'
pass_if "no database, api source, web, other shared contracts or CSP changes" 'git diff --quiet HEAD -- packages/database apps/api/src apps/web packages/shared/src/license-delivery.ts packages/shared/src/catalog.ts packages/shared/src/inbox.ts apps/site/public/_headers apps/site/Caddyfile'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
pass_if "no private key in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|cfat_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}"'
# B33 adds no dependency (checked above): advisories in existing packages are reported, not blocking.
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B33)"); fi
fi

if want 8; then
section "8. PANEL CONTRACT CHECK (1.4.0, receipts now strict)"
if [ -f "$PANEL_DIR/scripts/contracts/check-academia-qr.mjs" ]; then
  step "panel @acp/contracts build" pnpm -C "$PANEL_DIR" --filter @acp/contracts build
  step "@alq/shared build"          pnpm --filter @alq/shared build
  step "check-academia-qr.mjs"      node "$PANEL_DIR/scripts/contracts/check-academia-qr.mjs" "$ROOT"
  pass_if "contract 1.4.0: 0 FAIL, receipts opened here and wrong document refused" 'grep -qE "^contract 1\.4\.0 .* 0 FAIL" "$TMP/out" && grep -q "PASS  receipt: academia-qr opens what the panel seals" "$TMP/out" && grep -q "PASS  receipt: academia-qr refuses a wrong document" "$TMP/out" && ! grep -q "INFO  receipt" "$TMP/out"'
else SUMMARY+=("FAIL  panel repo not found at $PANEL_DIR (set PANEL_DIR)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
