#!/usr/bin/env bash
# =============================================================================
# F32 verification (signup form /registro + privacy notice /legal/registro on the site), run by
# the HUMAN from the repo root AFTER applying F32:
#   bash scripts/verify-f32.sh 2>&1 | tee verify-f32.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Section 2 builds the static site and checks the exported pages and headers.
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
SITE=apps/site
SG=apps/site/src/components/signup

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
for f in $SITE/src/app/registro/page.tsx $SITE/src/app/legal/registro/page.tsx $SITE/src/app/signup.css \
  $SITE/src/lib/signup-form.ts $SITE/src/lib/signup-form.spec.ts $SITE/src/content/signup-privacy.ts \
  $SITE/src/components/PageTop.tsx $SG/SignupForm.tsx $SG/SignupSections.tsx $SG/StartSection.tsx \
  $SG/SignupDone.tsx $SG/Turnstile.tsx $SG/fields.tsx docs/modules/f32-signup-form.md; do
  LABEL="exists: $f"; check test -s "$f"
done
for f in $SG/*.tsx $SITE/src/lib/signup-form.ts; do
  n=$(wc -l <"$f"); [ "$n" -lt 300 ] && add_pass "$f < 300 lines ($n)" || add_fail "$f < 300 lines" "$n"
done
CSP_OK="script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com;"
LABEL="CSP: Turnstile script + frame in _headers and Caddyfile"; check bash -c "grep -qF \"$CSP_OK\" $SITE/public/_headers && grep -qF \"$CSP_OK\" $SITE/Caddyfile && grep -qF 'frame-src https://challenges.cloudflare.com;' $SITE/public/_headers && grep -qF 'frame-src https://challenges.cloudflare.com;' $SITE/Caddyfile"
LABEL="CSP: still no other third party, connect-src self, form-action none"; check bash -c "grep -qF \"connect-src 'self';\" $SITE/public/_headers && grep -qF \"form-action 'none'\" $SITE/public/_headers && [ \"\$(grep -o 'https://[a-z][a-z.]*' $SITE/public/_headers | sort -u | grep -v 'challenges.cloudflare.com' | wc -l)\" = 0 ]"
LABEL="form validates with the B28 schema"; check grep -q 'SignupInputSchema.safeParse' $SITE/src/lib/signup-form.ts
LABEL="form posts to /api/registro with the Turnstile token and the honeypot"; check bash -c "grep -q \"fetch('/api/registro'\" $SG/SignupForm.tsx && grep -q 'turnstileToken: token, website' $SG/SignupForm.tsx"
LABEL="Turnstile action signup, script only from challenges.cloudflare.com"; check bash -c "grep -q \"action: 'signup'\" $SG/Turnstile.tsx && grep -q 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit' $SG/Turnstile.tsx"
LABEL="trial CTAs go to /registro (Hero, Start, Footer, Pricing)"; check bash -c "grep -q 'href={REGISTER_PATH}' $SITE/src/components/Hero.tsx && grep -q 'href={REGISTER_PATH}' $SITE/src/components/Start.tsx && grep -q 'href={REGISTER_PATH}' $SITE/src/components/Footer.tsx && grep -q 'REGISTER_PATH}?plan=' $SITE/src/components/Pricing.tsx"
LABEL="privacy notice: Gafda, version registro-1.0 from shared"; check bash -c "grep -q 'SIGNUP_PRIVACY_VERSION' $SITE/src/content/signup-privacy.ts && grep -q 'Resend' $SITE/src/content/signup-privacy.ts"
LABEL="no innerHTML / dangerouslySetInnerHTML in the form"; check bash -c "! grep -rnE 'innerHTML|dangerouslySetInnerHTML' $SG $SITE/src/app/registro $SITE/src/app/legal"
LABEL="ARQUITECTURA v2.52 + decision 61 + roadmap F32"; check bash -c "grep -q 'Versión 2.52' docs/ARQUITECTURA.md && grep -q 'Cambios v2.52 (F32)' docs/ARQUITECTURA.md && grep -q '^61\. \*\*Formulario de registro en el sitio' docs/ARQUITECTURA.md && grep -q '^| \*\*F32\*\* |' docs/ARQUITECTURA.md"
LABEL="modules README lists f32-signup-form.md"; check grep -q 'f32-signup-form.md' docs/modules/README.md
LABEL="no API, database, email, function, dependency or lockfile changes"; check git diff --quiet HEAD -- apps/api apps/e2e packages/database packages/email functions package.json pnpm-lock.yaml turbo.json pnpm-workspace.yaml biome.json $SITE/package.json
LABEL="fix 1: DNI check character optional in the shared profile (validated only when sent)"; check bash -c "grep -q 'if (check && !isValidDniCheck(number, check))' packages/shared/src/academy-profile.ts && ! grep -q 'type the character printed after the DNI number' packages/shared/src/academy-profile.ts"
LABEL="fix 2: draft expires after 7 days and skips document numbers"; check bash -c "grep -q 'export const DRAFT_TTL_DAYS = 7;' $SITE/src/lib/signup-form.ts && grep -q \"DRAFT_SKIPPED: readonly FieldKey\[\] = \['documentNumber', 'ruc', 'repDocNumber'\]\" $SITE/src/lib/signup-form.ts && grep -q 'writeDraft(state)' $SG/SignupForm.tsx"
LABEL="fix 2: privacy notice covers the browser draft and WhatsApp"; check bash -c "grep -q 'En tu navegador y por WhatsApp' $SITE/src/content/signup-privacy.ts && grep -q 'WhatsApp LLC' $SITE/src/content/signup-privacy.ts"
LABEL="fix 1: no DNI check field in Mi plan nor in /registro"; check bash -c "! grep -rqE 'documentCheck|repDocCheck|Dígito' $SG $SITE/src/lib/signup-form.ts 'apps/web/src/app/(admin)/admin/mi-plan/academy-profile-dialog.tsx' apps/web/src/lib/subscription/academy-profile-form.ts"
allowed='^(apps/site/src/app/registro/page\.tsx|apps/site/src/app/legal/registro/page\.tsx|apps/site/src/app/signup\.css|apps/site/src/app/layout\.tsx|apps/site/src/app/sitemap\.ts|apps/site/src/lib/signup-form(\.spec)?\.ts|apps/site/src/lib/headers\.spec\.ts|apps/site/src/content/(site|signup-privacy)\.ts|apps/site/src/components/(PageTop|Hero|Start|Footer|Pricing)\.tsx|apps/site/src/components/signup/[A-Za-z]+\.tsx|apps/site/public/_headers|apps/site/Caddyfile|docs/ARQUITECTURA\.md|docs/deploy/cloudflare-pages\.md|docs/modules/README\.md|docs/modules/f32-signup-form\.md|scripts/verify-f32\.sh|packages/shared/src/academy-profile(\.spec)?\.ts|apps/web/src/lib/subscription/(academy-profile-form|subscription\.spec)\.ts|apps/web/src/app/\(admin\)/admin/mi-plan/(academy-profile-dialog|my-plan-screen\.spec)\.tsx|f32(-fix[0-9]+)?\.patch|apply-f32(-fix[0-9]+)?\.sh|verify-f32\.log|security-audit-f32\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F32 files changed" || add_fail "only F32 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (site tests + static export)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "site tests" "pnpm --filter @alq/site exec vitest run"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 52 ] && add_pass "site: 52+ tests ($line)" || add_fail "site: 52+ tests" "$line"
run_cmd "site build (indexing on, Turnstile test key)" "NEXT_PUBLIC_SITE_INDEXING=on NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA pnpm --filter @alq/site build"
LABEL="out/registro.html and out/legal/registro.html exported"; check bash -c "test -s $SITE/out/registro.html && test -s $SITE/out/legal/registro.html"
LABEL="registro page: form + canonical, no noindex"; check bash -c "grep -q 'Empieza con Acadexy' $SITE/out/registro.html && grep -q 'href=\"https://acadexy.app/registro\"' $SITE/out/registro.html && ! grep -qi noindex $SITE/out/registro.html"
LABEL="sitemap lists /registro and /legal/registro"; check bash -c "grep -q 'https://acadexy.app/registro' $SITE/out/sitemap.xml && grep -q 'https://acadexy.app/legal/registro' $SITE/out/sitemap.xml"
LABEL="out/_headers equals public/_headers"; check diff -q $SITE/public/_headers $SITE/out/_headers
LABEL="home: trial buttons point to /registro"; check bash -c "grep -q 'href=\"/registro\"' $SITE/out/index.html && grep -q 'href=\"/registro?plan=standard\"' $SITE/out/index.html"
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
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
