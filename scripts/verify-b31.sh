#!/usr/bin/env bash
# =============================================================================
# B31 verification (sealed signup inbox for the Panel Acadexy: KV + /api/panel/registros,
# decision 65), run by the HUMAN from the repo root AFTER `bash apply-b31.sh`:
#   bash scripts/verify-b31.sh 2>&1 | tee verify-b31.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), compiles the Pages Functions with wrangler in a temp dir and runs
# them with fake KV and env. Never calls Cloudflare, Resend, Railway or the database.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
SHR=packages/shared
SITE=apps/site
INB=$SHR/src/inbox.ts
REG=$SITE/src/server/registro.ts
PAN=$SITE/src/server/panel-registros.ts
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5} "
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

vitest_ok() {
  local line re='Tests +([0-9]+) passed \(([0-9]+)\)'
  line="$(nocolor "$1" | grep -E '^ *Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base contains b569ca0 (B30 closed), B31 applied on top and not committed" 'git merge-base --is-ancestor b569ca0 HEAD && [ -f docs/modules/b31-signup-inbox.md ] && ! git ls-files --error-unmatch docs/modules/b31-signup-inbox.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B31 FILES AND DOCS"
for f in $INB $SHR/src/inbox.spec.ts $REG $SITE/src/server/registro.spec.ts $PAN $SITE/src/server/panel-registros.spec.ts \
         functions/api/panel/registros.ts docs/modules/b31-signup-inbox.md scripts/verify-b31.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for f in $INB $REG $PAN $SITE/src/server/registro.spec.ts; do
  n=$(wc -l <"$f"); pass_if "$f < 300 lines ($n)" '[ "$n" -lt 300 ]' "$n"
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b31(-fix[0-9]+)?\.sh|verify-b31(-[a-z0-9]+)?\.log|b31(-fix[0-9]+)?\.patch|security-audit-[bB]31\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(AGENTS\.md|apps/site/src/server/(registro|panel-registros)(\.spec)?\.ts|functions/api/panel/registros\.ts|packages/shared/src/(index|inbox(\.spec)?)\.ts|docs/(ARQUITECTURA\.md|deploy/cloudflare-pages\.md|modules/README\.md|modules/b31-signup-inbox\.md)|scripts/verify-b31\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B31 files changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.56 (B31 note, roadmap row, decision 65; v2.55 kept)" 'grep -q "Versión 2.56" docs/ARQUITECTURA.md && grep -q "Cambios v2.56 (B31)" docs/ARQUITECTURA.md && grep -q "Cambios v2.55 (B30)" docs/ARQUITECTURA.md && grep -q "^| \*\*B31\*\* |" docs/ARQUITECTURA.md && grep -q "^65\. \*\*Registros directo al panel, cifrados" docs/ARQUITECTURA.md'
pass_if "AGENTS.md + modules README + Cloudflare guide mention B31" 'grep -q "Signup inbox (B31)" AGENTS.md && grep -q "b31-signup-inbox.md" docs/modules/README.md && grep -q "^## Bandeja del panel (B31)" docs/deploy/cloudflare-pages.md && grep -qF "/api/panel/registros\"})" docs/deploy/cloudflare-pages.md'
pass_if "functions/api/panel/registros.ts only re-exports onRequest" '[ "$(grep -vE "^\s*(//|$)" functions/api/panel/registros.ts)" = "export { onRequest } from '"'"'../../../apps/site/src/server/panel-registros'"'"';" ]'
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
for pair in "@alq/api:237" "@alq/shared:236" "@alq/web:826" "@alq/email:16" "@alq/site:81"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: inbox, registro and panel-registros specs ran" 'for s in inbox.spec.ts registro.spec.ts panel-registros.spec.ts; do nocolor "$TMP/unit.out" | grep -q "$s" || exit 1; done'
step "build (root)"            pnpm build
pass_if "site build exported (out/index.html)" '[ -s apps/site/out/index.html ]'
fi

if want 4; then
section "4. COMPILED PAGES FUNCTIONS (wrangler, fake KV, no network)"
[ -s $SHR/dist/index.js ] || step "build @alq/shared" pnpm --filter @alq/shared build
# Run from $TMP: wrangler writes a .wrangler/ cache in its working directory (never in the repo).
step "wrangler pages functions build" bash -c "cd '$TMP' && CI=1 WRANGLER_SEND_METRICS=false npx --yes wrangler@4 pages functions build --outdir '$TMP/fn' '$ROOT/functions'"
pass_if "no .wrangler/ left in the repo" '[ ! -e .wrangler ]'
cat >"$TMP/smoke.mjs" <<'JS'
const mod = await import(process.argv[2]);
const shared = await import(process.argv[3]);
const store = new Map();
const puts = [];
const kv = {
  put: async (k, v, o) => { puts.push(o?.expirationTtl); store.set(k, v); },
  get: async (k) => store.get(k) ?? null,
  delete: async (k) => { store.delete(k); },
  list: async ({ prefix, limit }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })), list_complete: true }),
};
const token = 'dGVzdC10b2tlbi1vZi10aGUtcGFuZWwtMzItYnl0ZXM';
const hex = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, '0')).join('');
const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const pub = shared.bytesToBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
const env = { SIGNUP_INBOX_KV: kv, PANEL_INBOX_TOKEN_SHA256: await hex(token), INBOX_PUBLIC_KEY: pub,
  ASSETS: { fetch: () => new Response('asset') } };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const id = '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f';
const sealed = await shared.sealInbox({ plaintext: '{"hello":"Ñandú"}', recipientPublicKey: pub, id, createdAt: new Date() });
store.set(`signup:${id}`, JSON.stringify(sealed));
const call = (init) => mod.default.fetch(new Request('https://acadexy.app/api/panel/registros', init), env, ctx);
const auth = { Authorization: `Bearer ${token}` };
const noauth = await call({});
const browser = await call({ headers: { ...auth, Origin: 'https://evil.example' } });
const post = await call({ method: 'POST', headers: auth });
const got = await call({ headers: auth });
const body = await got.json();
const text = await shared.openInbox(shared.parseInboxEnvelope(body.items[0].envelope), pair.privateKey, pub);
const del = await call({ method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [id] }) });
const off = await mod.default.fetch(new Request('https://acadexy.app/api/panel/registros', { headers: auth }), { ASSETS: env.ASSETS }, ctx);
const reg = await mod.default.fetch(new Request('https://acadexy.app/api/registro', { method: 'GET' }), env, ctx);
console.log(`NOAUTH=${noauth.status} BROWSER=${browser.status} POST=${post.status} PULL=${got.status} ITEMS=${body.items.length} OPEN=${text} ACK=${del.status} LEFT=${store.size} OFF=${off.status} REG=${reg.status} NOSTORE=${got.headers.get('cache-control')} CORS=${got.headers.get('access-control-allow-origin')}`);
JS
step "compiled Functions answer (fake KV)" node "$TMP/smoke.mjs" "$TMP/fn/index.js" "$ROOT/$SHR/dist/index.js"
pass_if "compiled: 401 / 403 Origin / 405 / pull+open / ack / 404 unconfigured / registro still 405" 'grep -q "NOAUTH=401 BROWSER=403 POST=405 PULL=200 ITEMS=1 OPEN={\"hello\":\"Ñandú\"} ACK=200 LEFT=0 OFF=404 REG=405 NOSTORE=no-store CORS=null" "$TMP/out"'
fi

if want 5; then
section "5. STATIC SAFETY CHECKS"
pass_if "AES-256-GCM with AAD, HKDF-SHA-256, ECDH P-256, random IV" 'grep -q "additionalData: utf8(inboxAad(" $INB && grep -q "name: .HKDF., hash: .SHA-256." $INB && grep -q "namedCurve: .P-256." $INB && grep -q "getRandomValues(new Uint8Array(12))" $INB'
pass_if "registro seals the exact attachment text (one docText for both channels)" 'grep -q "const docText = JSON.stringify(doc, null, 2)" $REG && grep -q "content: toBase64(docText)" $REG && grep -q "storeInInbox(env, input.submissionId, docText, at)" $REG'
pass_if "KV entries expire (INBOX_TTL_SECONDS = 7 days)" 'grep -q "expirationTtl: INBOX_TTL_SECONDS" $REG && grep -q "INBOX_TTL_SECONDS = 7 \* 24 \* 60 \* 60" $INB'
pass_if "token: only its SHA-256 configured, constant-time compare" 'grep -q "PANEL_INBOX_TOKEN_SHA256" $PAN && grep -q "diff |= a.charCodeAt(i) ^ b.charCodeAt(i)" $PAN && ! grep -q "PANEL_INBOX_TOKEN?" $PAN'
pass_if "no CORS header and no cache on the panel route" '! grep -qi "access-control" $PAN && grep -q "no-store" $PAN'
pass_if "logs never include values, envelopes or tokens" '! grep -nE "console\.[a-z]+\(.*(envelope|value|token|docText|header)" $REG $PAN'
pass_if "no eval / new Function / innerHTML" '! grep -nE "eval\(|new Function|innerHTML" $INB $REG $PAN'
pass_if "no license, catalog, _headers (CSP) or app changes" 'git diff --quiet HEAD -- packages/shared/src/license.ts packages/shared/src/catalog.ts packages/shared/src/signup.ts apps/site/public/_headers apps/site/Caddyfile apps/api apps/web packages/database'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
pass_if "no private key or token in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|\"d\": *\"[A-Za-z0-9_-]{43}\"|cfat_[A-Za-z0-9]{20,}"'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
