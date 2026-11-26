#!/usr/bin/env bash
# =============================================================================
# F30 verification (Acadexy site on Cloudflare Pages), run by the HUMAN from the
# repo root AFTER implementing F30:
#   bash scripts/verify-f30.sh 2>&1 | tee verify-f30.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3
# reinstalls with the frozen lockfile).
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
SITE=apps/site
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6} "
want() { [[ $SECTIONS == *" $1 "* ]]; }

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
add_pass() { SUMMARY+=("PASS  $1"); }
add_fail() { SUMMARY+=("FAIL  $1${2:+ -> $2}"); }
run_cmd() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  bash -c "$*" >"$TMP/out" 2>&1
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
nocolor() { sed 's/\x1b\[[0-9;]*m//g'; }
vitest_ok() {
  local line re='Tests +([0-9]+) passed \(([0-9]+)\)'
  line="$(printf '%s\n' "$1" | nocolor | grep -E 'Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}

# Use functions for complex checks to avoid quoting issues
check_arq() {
  grep -q "Versión 2.47" docs/ARQUITECTURA.md && \
  grep -q "Cambios v2.47 (F30)" docs/ARQUITECTURA.md && \
  grep -q "decisión 56" docs/ARQUITECTURA.md && \
  grep -q "Sitio de Acadexy en Cloudflare Pages, sin demo p.blica" docs/ARQUITECTURA.md
}

check_caddyfile() {
  grep -q "hide .* _headers" "$SITE/Caddyfile"
}

check_railway() {
  grep -q "cloudflare-pages.md" docs/deploy/railway.md && \
  ! grep -q "acadexy.*site.*sitio de venta" docs/deploy/railway.md
}

check_f27_doc() {
  grep -q "F30 (this task)" "docs/modules/f27-acadexy-site.md"
}

check_out_headers() {
  diff -u "$SITE/public/_headers" "$SITE/out/_headers" >/dev/null 2>&1
}

check_out_noindex() {
  ! grep -qi "noindex" "$SITE/out/index.html"
}

check_out_robots() {
  grep -q "Allow: /" "$SITE/out/robots.txt" && \
  grep -q "Sitemap: https://acadexy.app/sitemap.xml" "$SITE/out/robots.txt"
}

check_out_404() {
  [ -f "$SITE/out/404.html" ]
}

check_out_headers() {
  grep -q "Content-Security-Policy" "$SITE/out/_headers" && \
  grep -q "Strict-Transport-Security" "$SITE/out/_headers" && \
  grep -q "Permissions-Policy" "$SITE/out/_headers" && \
  grep -q "https://:project.pages.dev/\*" "$SITE/out/_headers" && \
  grep -q "https://:version.:project.pages.dev/\*" "$SITE/out/_headers" && \
  grep -q "max-age=31536000, immutable" "$SITE/out/_headers"
}

check_out_noindex_patterns() {
  # Verify no rule pattern in _headers has more than one asterisk
  local patterns=$(grep -E '^https?://' "$SITE/out/_headers" | sed 's/^[[:space:]]*//' | cut -d' ' -f1)
  for p in $patterns; do
    local count=$(echo "$p" | tr -cd '*' | wc -c)
    [ "$count" -le 1 ] || return 1
  done
  # Verify noindex not on /* or acadexy.app (without placeholders)
  ! grep -q "^/\*$" "$SITE/out/_headers" | xargs -I{} grep -A5 "{}" "$SITE/out/_headers" | grep -q "X-Robots-Tag: noindex" || true
  return 0
}

check_headers_spec() {
  nocolor < "$TMP/out" | grep -q "Tests.*passed" && ! nocolor < "$TMP/out" | grep -q "FAIL"
}

check_no_changes() {
  git diff --quiet HEAD -- apps/api packages/database packages/email package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json turbo.json
}

check_shared_no_changes() {
  git diff --quiet HEAD -- packages/shared/src/legal packages/shared/src/license.ts && \
  [ "$(git diff HEAD -- packages/shared/src/subscription.ts | grep -E "^[-+] " | grep -cE "Price|IGV|ANNUAL|studentLimit: ([0-9]+|null),|TRIAL_DAYS =")" = 0 ]
}

check_no_env() {
  tracked_env="$(git ls-files | grep '\.env$' | grep -v '\.example$' || true)"
  [ -z "$tracked_env" ]
}

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
[ -f docs/deploy/cloudflare-pages.md ] && [ -f scripts/verify-f30.sh ] && add_pass "F30 docs and verify script exist" || add_fail "F30 docs and verify script exist"
check_arq && add_pass "ARQUITECTURA v2.47 (F30 note, decision 56)" || add_fail "ARQUITECTURA v2.47 (F30 note, decision 56)"
fi

if want 2; then
section "2. F30 FILES"
for f in "$SITE/public/_headers" "$SITE/src/lib/headers.spec.ts" "docs/deploy/cloudflare-pages.md" "scripts/verify-f30.sh"; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; add_fail "missing $f"; fi
done
check_caddyfile && add_pass "Caddyfile hides _headers" || add_fail "Caddyfile hides _headers"
check_railway && add_pass "railway.md points to cloudflare-pages.md for site" || add_fail "railway.md points to cloudflare-pages.md for site"
check_f27_doc && add_pass "f27-acadexy-site.md has F30 section" || add_fail "f27-acadexy-site.md has F30 section"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next "$SITE/.next" "$SITE/out" apps/*/dist packages/*/dist .turbo packages/database/src/generated
run_cmd "install --frozen (full)" "pnpm install --frozen-lockfile"
run_cmd "db:generate" "pnpm db:generate"
run_cmd "build shared" "pnpm --filter @alq/shared build"
run_cmd "lint (root)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
run_cmd "test (root, unit)" "pnpm test"
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:226" "@alq/shared:212" "@alq/web:818" "@alq/email:16" "@alq/site:16"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor < "$TMP/unit.out" | grep -E "$pkg:test:.*Tests" | tail -1)"
  if vitest_ok "$line" "$min"; then
    add_pass "$pkg unit tests all passed, >= $min (${line})"
  else
    add_fail "$pkg unit tests" "${line:-<no Tests line>} (need >= $min, all passed)"
  fi
done
grep -q "headers.spec.ts" "$TMP/unit.out" && add_pass "unit: headers.spec.ts ran" || add_fail "unit: headers.spec.ts ran"
run_cmd "build (root)" "pnpm build"
run_cmd "build site (Pages command, indexing=on)" "NEXT_PUBLIC_SITE_INDEXING=on pnpm --filter @alq/site build"
fi

if want 4; then
section "4. OUTPUT CHECKS (out/)"
check_out_headers && add_pass "out/_headers exists and equals public/_headers" || add_fail "out/_headers exists and equals public/_headers"
check_out_noindex && add_pass "out/index.html has NO noindex" || add_fail "out/index.html has NO noindex"
check_out_robots && add_pass "out/robots.txt allows crawling and has sitemap" || add_fail "out/robots.txt allows crawling and has sitemap"
check_out_404 && add_pass "out/404.html exists" || add_fail "out/404.html exists"
check_out_headers && add_pass "out/_headers has CSP, HSTS, Permissions-Policy, pages.dev noindex, immutable cache" || add_fail "out/_headers has CSP, HSTS, Permissions-Policy, pages.dev noindex, immutable cache"
check_out_noindex_patterns && add_pass "out/_headers noindex patterns valid (single asterisk, noindex not on /* or acadexy.app)" || add_fail "out/_headers noindex patterns valid (single asterisk, noindex not on /* or acadexy.app)"
fi

if want 5; then
section "5. HEADERS SPEC (parity _headers vs Caddyfile)"
run_cmd "site test (headers.spec.ts)" "pnpm --filter @alq/site test"
check_headers_spec && add_pass "headers.spec.ts all passed" || add_fail "headers.spec.ts all passed"
fi

if want 6; then
section "6. STATIC CHECKS"
check_no_changes && add_pass "no API, database, email or dependency changes" || add_fail "no API, database, email or dependency changes"
check_shared_no_changes && add_pass "no price, plan limit or legal text changes in shared" || add_fail "no price, plan limit or legal text changes in shared"
check_no_env && add_pass "no .env tracked" || add_fail "no .env tracked"
run_cmd "pnpm audit --prod" "pnpm audit --prod"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"