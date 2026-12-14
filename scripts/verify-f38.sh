#!/usr/bin/env bash
# =============================================================================
# F38 verification (loading skeletons, sports loading animation, "Instalar app" button),
# run by the HUMAN from the repo root AFTER applying F38:
#   bash scripts/verify-f38.sh 2>&1 | tee verify-f38.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# Needs F37.
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
WEB=apps/web
LOAD=$WEB/src/components/loading
PWA=$WEB/src/components/pwa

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
LABEL="exists: loading components, css, install lib + components, loading.tsx, module doc"; check bash -c "for f in $LOAD/skeleton.tsx $LOAD/skeletons.tsx $LOAD/sport-loader.tsx $LOAD/sport-balls.tsx $LOAD/loading.css $WEB/src/lib/loading/sport-order.ts $WEB/src/lib/pwa/install.ts $PWA/install-app-card.tsx $PWA/install-help-dialog.tsx '$WEB/src/app/(admin)/admin/loading.tsx' '$WEB/src/app/(portal)/portal/loading.tsx' docs/modules/f38-loading-install.md; do test -s \"\$f\" || exit 1; done"
LABEL="no big centered spinner left on data screens (only camera, legal pages, reset password)"; check bash -c "left=\$(grep -rl 'Spinner className=\"size-8\"' $WEB/src --include=*.tsx | grep -v '\.spec\.' | sort | tr '\n' ' '); [ \"\$left\" = \"$WEB/src/app/(admin)/admin/escaner/camera-view.tsx $WEB/src/app/(auth)/restablecer-contrasena/page.tsx $WEB/src/components/legal/public-legal-screen.tsx \" ]"
LABEL="27 screens use the skeletons"; check bash -c "[ \$(grep -rlE '<(List|CardGrid|Dashboard|Record|Qr)Skeleton ' $WEB/src/app $WEB/src/components/notifications | wc -l) -ge 27 ]"
LABEL="SportLoader in AuthGate, / and /inicio"; check bash -c "grep -q '<SportLoader label=\"Cargando tu sesión\"' $WEB/src/lib/auth/auth-gate.tsx && grep -q '<SportLoader' $WEB/src/app/page.tsx && grep -q '<SportLoader label=\"Abriendo la aplicación\"' $WEB/src/app/inicio/page.tsx"
LABEL="loading.css imported once by the root layout; not in globals.css"; check bash -c "[ \$(grep -rc \"loading/loading.css\" $WEB/src/app/layout.tsx) -eq 1 ] && ! grep -q 'alq-skeleton\|alq-sport' $WEB/src/app/globals.css"
LABEL="loading.css: 150 ms delay, reduced-motion block, no hex colors"; check bash -c "f=$LOAD/loading.css; grep -q '150ms both' \$f && grep -q '@media (prefers-reduced-motion: reduce)' \$f && ! grep -qE '#[0-9a-fA-F]{3,8}\b' \$f"
LABEL="SportLoader has no minimum duration / timers"; check bash -c "! grep -qE 'setTimeout|setInterval|useEffect' $LOAD/sport-loader.tsx $LOAD/skeleton.tsx $LOAD/skeletons.tsx"
LABEL="install: one beforeinstallprompt listener (lib/pwa/install.ts) started in Providers"; check bash -c "[ \$(grep -rl \"'beforeinstallprompt'\" $WEB/src --include=*.ts --include=*.tsx | grep -v '\.spec\.' | wc -l) -eq 1 ] && grep -q 'startInstallCapture()' $WEB/src/app/providers.tsx"
LABEL="install button on login, portal home (dismissible) and user menu"; check bash -c "grep -q '<InstallAppCard' '$WEB/src/app/(auth)/ingresar/page.tsx' && grep -q '<InstallAppCard dismissible' '$WEB/src/app/(portal)/portal/portal-home.tsx' && grep -q 'Instalar app' $WEB/src/components/shell/user-menu.tsx"
LABEL="brand: optional sport with default football, BRAND_CONFIG untouched"; check bash -c "grep -q \"sport: z.enum(BRAND_SPORTS).default('football')\" packages/shared/src/brand.ts && ! sed -n '/export const BRAND_CONFIG/,/^};/p' packages/shared/src/brand.ts | grep -q 'sport'"
LABEL="no hex colors / bg-white in new components"; check bash -c "! grep -nE '#[0-9a-fA-F]{6}\b|bg-white|text-brand-' $LOAD/*.tsx $PWA/install-*.tsx"
LABEL="files under 300 lines"; check bash -c "for f in $LOAD/*.tsx $LOAD/*.css $WEB/src/lib/pwa/install.ts $PWA/install-*.tsx $WEB/src/components/shell/user-menu.tsx; do case \"\$f\" in *.spec.tsx) continue;; esac; [ \$(wc -l <\"\$f\") -lt 300 ] || exit 1; done"
LABEL="e2e pwa: Instalar app"; check grep -q "botón \"Instalar app\" (F38)" apps/e2e/tests/pwa.spec.ts
LABEL="ARQUITECTURA v2.66 + decision 74 + roadmap F38"; check bash -c "grep -q 'Versión 2.66' docs/ARQUITECTURA.md && grep -q 'Cambios v2.66 (F38)' docs/ARQUITECTURA.md && grep -q '^74\. \*\*Carga' docs/ARQUITECTURA.md && grep -q '^| \*\*F38\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md rule + modules README + BRANDING sport"; check bash -c "grep -q 'Loading (F38)' AGENTS.md && grep -q 'f38-loading-install.md' docs/modules/README.md && grep -q '\`sport\` (opcional, F38)' docs/BRANDING.md"
LABEL="no API, database, email, site or dependency changes"; check git diff --quiet HEAD -- apps/api apps/site packages/database packages/email functions scripts/deploy turbo.json pnpm-workspace.yaml biome.json package.json pnpm-lock.yaml apps/web/package.json
allowed='^(AGENTS\.md|apps/web/src/.*|apps/e2e/tests/pwa\.spec\.ts|packages/shared/src/brand(\.spec)?\.ts|docs/ARQUITECTURA\.md|docs/BRANDING\.md|docs/modules/README\.md|docs/modules/f38-loading-install\.md|scripts/verify-f38\.sh|f38(-fix[0-9]+)?\.patch|apply-f38(-fix[0-9]+)?\.sh|verify-f38\.log|security-audit-f38\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only F38 files changed" || add_fail "only F38 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (unit tests)"
run_cmd "build @alq/shared" "pnpm --filter @alq/shared build"
run_cmd "shared: brand sport" "pnpm --filter @alq/shared exec vitest run src/brand.spec.ts"
run_cmd "web: loading, install, user menu, PWA specs" "pnpm --filter @alq/web exec vitest run src/components/loading src/components/pwa src/lib/pwa src/components/shell"
line="$(vitest_count "$(cat "$TMP/out")")"
[[ "$line" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 70 ] && add_pass "web: 70+ loading/install/shell tests ($line)" || add_fail "web: 70+ loading/install/shell tests" "$line"
run_cmd "e2e: specs typecheck" "pnpm --filter @alq/e2e exec tsc --noEmit && echo typecheck ok"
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
w="$(nocolor <"$TMP/test.out" | grep -E 'web:test:.*Tests +[0-9]+ passed' | tail -1 || true)"
[[ "$w" =~ Tests\ +([0-9]+)\ passed ]] && [ "${BASH_REMATCH[1]}" -ge 900 ] && add_pass "web: 900+ tests ($w)" || add_fail "web: 900+ tests" "$w"
run_cmd "build (root)" "pnpm build"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
