#!/usr/bin/env bash
# =============================================================================
# F28 verification (Acadexy logo, colors, demo brand and domain; decision 51), run by the HUMAN from the repo
# root AFTER `bash apply-f28.sh` (F27 closed):
#   bash scripts/verify-f28.sh 2>&1 | tee verify-f28.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). The images are built by the CI job `docker`.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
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

SITE=apps/site

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base docs(f27) (F27 closed), F28 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(f27)" && [ -f docs/modules/f28-acadexy-brand.md ] && ! git ls-files --error-unmatch docs/modules/f28-acadexy-brand.md >/dev/null 2>&1'
fi

if want 2; then
section "2. F28 FILES AND DOCS"
for f in $SITE/public/brand/logo.png $SITE/src/app/icon.png $SITE/src/app/apple-icon.png $SITE/public/og.png \
         $WEB/public/brand/logo.png docs/modules/f28-acadexy-brand.md scripts/verify-f28.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-f28(-fix[0-9]+)?\.sh|verify-f28\.log|f28(-fix[0-9]+)?\.patch|security-audit-F28\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/site/(public|src)/.+|apps/web/public/brand/.+|apps/web/src/app/globals\.css|apps/web/src/components/brand/wordmark\.tsx|apps/web/src/app/\(admin\)/admin/mi-plan/my-plan-screen\.spec\.tsx|apps/web/src/lib/subscription/subscription\.spec\.ts|apps/api/src/infra/config/env\.schema\.spec\.ts|packages/shared/src/brand\.ts|scripts/verify-f28\.sh|docs/(ARQUITECTURA\.md|BRANDING\.md|deploy/railway\.md|modules/README\.md|modules/f28-acadexy-brand\.md))$' | grep -v '^$' || true)"
pass_if "only the site, the demo brand (brand.ts, logo, palette defaults, wordmark), three spec texts, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.43 (F28 note, roadmap row, decision 51; v2.42 kept)" 'grep -q "Versión 2.43" docs/ARQUITECTURA.md && grep -q "Cambios v2.43 (F28)" docs/ARQUITECTURA.md && grep -q "Cambios v2.42 (F27)" docs/ARQUITECTURA.md && grep -q "Implementado en F28" docs/ARQUITECTURA.md && grep -q "^51\. \*\*Marca y dominio Acadexy" docs/ARQUITECTURA.md'
pass_if "railway.md: acadexy.app domains (site, demo, <INSTANCE_ID>, notificaciones)" 'grep -q "F28: dominio \`acadexy.app\`" docs/deploy/railway.md && grep -q "demo.acadexy.app" docs/deploy/railway.md && grep -q "<INSTANCE_ID>.acadexy.app" docs/deploy/railway.md && grep -q "notificaciones.acadexy.app" docs/deploy/railway.md'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/site/.next apps/site/out \
       apps/*/dist packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:215" "@alq/shared:209" "@alq/web:811" "@alq/email:16" "@alq/site:13"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: palette defaults and contrast specs ran (globals.css = Acadexy palette)" 'nocolor "$TMP/unit.out" | grep -q "brand-palette.spec.ts" && nocolor "$TMP/unit.out" | grep -q "contrast.spec.ts"'
step "build (root)"            pnpm build
pass_if "site export: logo, icons, share image and JSON-LD logo" '[ -f $SITE/out/brand/logo.png ] && [ -f $SITE/out/icon.png ] && [ -f $SITE/out/apple-icon.png ] && grep -q "/brand/logo.png" $SITE/out/index.html && grep -q "\"logo\":\"https://acadexy.app/brand/logo.png\"" $SITE/out/index.html'
fi

if want 4; then
section "4. STATIC CHECKS"
pass_if "demo brand is Acadexy (#0066fd, logo /brand/logo.png)" 'grep -q "name: '"'"'Acadexy'"'"'" packages/shared/src/brand.ts && grep -q "primaryColor: '"'"'#0066fd'"'"'" packages/shared/src/brand.ts && grep -q "src: '"'"'/brand/logo.png'"'"'" packages/shared/src/brand.ts'
pass_if "no old demo color left in globals.css" '! grep -qi "#3b4fd8\|#4b64d9\|#121669" $WEB/src/app/globals.css'
pass_if "logo files are PNG with transparency" 'for f in $SITE/public/brand/logo.png $WEB/public/brand/logo.png; do file "$f" | grep -q "PNG image data.*RGBA" || exit 1; done'
pass_if "site: blue buttons, yellow only for the fee card, no leftover btn-card" '! grep -rn "btn-card" $SITE/src && grep -q "\-\-brand: #0066fd" $SITE/src/app/globals.css'
pass_if "wordmark puts a light-background logo on a white plate (inverse and dark theme)" 'grep -q "bg-white" $WEB/src/components/brand/wordmark.tsx && grep -q "dark:bg-white" $WEB/src/components/brand/wordmark.tsx'
pass_if "API: only env.schema.spec.ts follows the brand name (fix 1)" '[ -z "$(git diff --name-only HEAD -- apps/api | grep -v "^apps/api/src/infra/config/env.schema.spec.ts$")" ] && grep -q "MAIL_FROM_NAME: BRAND.name" apps/api/src/infra/config/env.schema.spec.ts'
pass_if "no database, e2e or dependency changes" 'git diff --quiet HEAD -- apps/e2e packages/database packages/email package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json turbo.json'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
