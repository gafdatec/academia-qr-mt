#!/usr/bin/env bash
# =============================================================================
# F12 verification (accessibility WCAG 2.2 AA + dark mode in apps/web: semantic color tokens
# with light and dark values, theme picker "Según el dispositivo / Claro / Oscuro" in the
# account menu, QR and receipt always light, field borders and focus ring >= 3:1, 44 px touch
# targets on touch screens, accessible names; decision 21: Playwright e2e and PWA polish move
# to F13), run by the HUMAN from the repo root:
#   bash scripts/verify-f12.sh 2>&1 | tee verify-f12.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile) and serves a production build of the web on :3099. F12 has no API
# change: no Docker, no database. At the end it deletes apps/web/.next.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
WEB_PORT=3099
ORIGIN="http://localhost:$WEB_PORT"
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6} "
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

S=$WEB/src
CSS=$S/app/globals.css
TH=$S/lib/theme
# Files whose elements are navy in both themes (they must carry `on-navy` where focusable).
NAVY_OK='components/shell/(admin-shell|mobile-nav|portal-shell)\.tsx|components/offline/offline-only-notice\.tsx|app/\(auth\)/layout\.tsx|components/ui/dialog\.tsx|app/\(admin\)/admin/escaner/camera-view\.tsx|app/\(admin\)/admin/attendance-week-chart\.tsx|components/shell/sidebar-nav\.tsx|components/brand/wordmark\.tsx'

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the F11 close commit (HEAD = feat(f11) b1961b1)" '[ "$(git rev-parse --short=7 HEAD)" = "b1961b1" ] && git log -1 --format=%s | grep -q "^feat(f11)"' "$(git log -1 --format='%h %s' | cut -c1-60)"
fi

if want 2; then
section "2. F12 FILES + DOCS"
for f in $TH/theme.ts $TH/use-theme.ts $TH/contrast.ts $TH/contrast.spec.ts $TH/theme.spec.ts \
         $S/components/ui/menu.ts $S/components/shell/user-menu.spec.tsx docs/modules/f12-a11y-dark-mode.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.16 (F12 changes, older notes kept, decision 21, F12/F13 in the roadmap)" 'grep -q "Versión 2.16" docs/ARQUITECTURA.md && grep -q "Cambios v2.16 (F12)" docs/ARQUITECTURA.md && grep -q "Cambios v2.15 (F11)" docs/ARQUITECTURA.md && grep -q "Cambios v2.14 (B12)" docs/ARQUITECTURA.md && grep -q "Implementado en F12" docs/ARQUITECTURA.md && grep -q "21. \*\*Accesibilidad y modo oscuro\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*F12\*\* | Accesibilidad (WCAG 2.2 AA" docs/ARQUITECTURA.md && grep -q "^| \*\*F13\*\* | e2e con Playwright" docs/ARQUITECTURA.md'
pass_if "F11 module doc closed; F12 module doc IN REVIEW; AGENTS.md has the color-token rule" 'grep -q "Status: CLOSED" docs/modules/f11-reports-audit.md && grep -q "Status: IN REVIEW" docs/modules/f12-a11y-dark-mode.md && grep -q "UI colors (F12): only the semantic tokens" AGENTS.md'
pass_if "no apps/web/AGENTS.md (agentRules: false)" '[ ! -e "$WEB/AGENTS.md" ] && grep -q "agentRules: false" $WEB/next.config.ts'
big="$(find $S -name '*.ts' -o -name '*.tsx' | xargs wc -l | awk '$2 != "total" && $1 >= 300')"
pass_if "web source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules $WEB/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
step "build (root)"            pnpm build
step "web tests"               pnpm --filter @alq/web --fail-if-no-match test --reporter=default
if vitest_ok "$TMP/out" 452; then SUMMARY+=("PASS  web tests all passed, >= 452 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 452, all passed)"); fi
for f in contrast.spec.ts theme.spec.ts user-menu.spec.tsx admin-shell.spec.tsx receipt-screen.spec.tsx qr-profile.spec.tsx; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
fi

if want 4; then
section "4. TOKENS, FOCUS AND TOUCH TARGETS (static)"
hard="$(grep -rnoE '(bg|ring)-white(\b[^/]|$)|text-navy-[2-9][0-9]+|border-navy-[0-9]+|bg-navy-100|accent-navy|outline-navy|bg-danger([^-]|$)' $S --include='*.tsx' --include='*.ts' | grep -v '\.spec\.' || true)"
pass_if "screens use semantic tokens: no bg-white/ring-white, text-navy-200+, border-navy-*, bg-navy-100, solid bg-danger" '[ -z "$hard" ]' "$(echo "$hard" | head -5 | tr '\n' ' ')"
navy="$(grep -rlE '(bg|text)-navy-[0-9]+' $S --include='*.tsx' | grep -v '\.spec\.' | sed "s|^$S/||" | grep -vE "^($NAVY_OK)$" || true)"
pass_if "fixed navy scale only in the areas that are navy in both themes" '[ -z "$navy" ]' "$navy"
pass_if "navy areas with focusable content carry on-navy (white focus ring)" 'grep -q "on-navy hidden w-64 bg-navy-900" $S/components/shell/admin-shell.tsx && grep -q "on-navy max-w-\[85vw\] bg-navy-900" $S/components/shell/mobile-nav.tsx && grep -q "on-navy absolute inset-x-0 bottom-0 bg-navy-900" "$S/app/(auth)/layout.tsx" && grep -q "on-navy gap-2 bg-navy-900" $S/components/shell/portal-shell.tsx $S/components/offline/offline-only-notice.tsx'
pass_if "globals.css: light tokens in @theme, dark block, on-navy, theme-light, reduced motion, focus ring from --color-focus" 'grep -q "^:root\[data-theme=\"dark\"\] {" $CSS && grep -q -- "--color-surface: #111b2f;" $CSS && grep -q "@utility on-navy" $CSS && grep -q "@utility theme-light" $CSS && grep -q "prefers-reduced-motion: reduce" $CSS && grep -q "outline: 3px solid var(--color-focus);" $CSS && ! grep -qE "!important *;" $CSS'
pass_if "form controls use border-field (>= 3:1), not the decorative line" 'grep -q "border border-field bg-surface" $S/components/ui/input.tsx && grep -q "border border-field bg-surface" $S/components/ui/select.tsx && grep -q "rounded border-field accent-primary" $S/components/ui/checkbox.tsx'
pass_if "QR (ficha + portal) and receipt are always light (theme-light)" 'grep -q "theme-light size-60" "$S/app/(admin)/admin/alumnos/ficha/student-qr.tsx" && grep -q "theme-light rounded-2xl" "$S/app/(portal)/portal/qr/qr-screen.tsx" && grep -q "print-receipt theme-light" $S/components/billing/receipt.tsx'
items="$(grep -rlE "data-\[highlighted\]:bg" $S --include='*.tsx' --include='*.ts' | sed "s|^$S/||" | sort | tr '\n' ' ')"
pass_if "every dropdown item uses menuItemClass (visible outline when highlighted)" '[ "$items" = "components/ui/menu.ts " ] && [ "$(grep -rl "menuItemClass" $S --include="*.tsx" | wc -l)" -ge 4 ] && grep -q "data-\[highlighted\]:outline-focus" $S/components/ui/menu.ts'
pass_if "44 px touch targets on touch screens (Button sm/link, chips, sync chip)" 'grep -q "sm: '"'"'min-h-9 px-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11'"'"'" $S/components/ui/button.tsx && grep -q "link: '"'"'min-h-6 px-0 pointer-coarse:min-h-11" $S/components/ui/button.tsx && grep -q "pointer-coarse:min-h-11" $S/components/filter-chips.tsx && grep -q "pointer-coarse:min-w-11" $S/components/offline/sync-chip.tsx'
pass_if "accessible name = visible text: no aria-label on the account trigger / portal logo; receipt page h1" '! grep -q "aria-label={\`Cuenta de" $S/components/shell/user-menu.tsx && ! grep -q "aria-label=\"Inicio del portal\"" $S/components/shell/portal-shell.tsx && grep -q "titleAs=\"h1\"" "$S/app/(admin)/admin/pagos/recibo/receipt-screen.tsx"'
pass_if "skip link in both shells and main#contenido focusable" 'for f in admin-shell portal-shell; do grep -q "href=\"#contenido\"" $S/components/shell/$f.tsx && grep -q "id=\"contenido\"" $S/components/shell/$f.tsx || exit 1; done'
fi

if want 5; then
section "5. PRODUCTION BUILD SERVED (:$WEB_PORT, static shells; no API needed)"
if curl -s -o /dev/null "$ORIGIN/"; then
  echo "!! port $WEB_PORT already in use"; SUMMARY+=("FAIL  port $WEB_PORT busy")
else
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:4099 pnpm --filter @alq/web build\n'
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:4099" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 40 "$TMP/webbuild.log"; record "web production build" "$wb"
  pass_if "build: every screen still static; /serwist/sw.js generated" 'for r in /ingresar /admin /admin/escaner /admin/sincronizacion /admin/pagos/recibo /admin/reportes /admin/auditoria /portal /portal/qr /~offline; do grep -qE "○ $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  chunks="$WEB/.next/static/chunks"
  pass_if "client bundle has the theme picker in Spanish" 'grep -rlq "Tema de la pantalla" $chunks && grep -rlq "Según el dispositivo" $chunks && grep -rlq "Oscuro" $chunks && grep -rlq "menú de la cuenta" $chunks'
  css="$(find $WEB/.next/static -name '*.css' | xargs cat 2>/dev/null)"
  printf '%s' "$css" >"$TMP/all.css"
  pass_if "built CSS: dark tokens, on-navy, theme-light, reduced motion, pointer-coarse targets" 'grep -q "data-theme=dark\]\|data-theme=\"dark\"\]" "$TMP/all.css" && grep -q -- "--color-surface:#111b2f" "$TMP/all.css" && grep -q "\.on-navy" "$TMP/all.css" && grep -q "\.theme-light" "$TMP/all.css" && grep -q "prefers-reduced-motion" "$TMP/all.css" && grep -q "pointer:coarse" "$TMP/all.css"'
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null "$ORIGIN/ingresar" && break; sleep 0.5; done
  c="$(curl -s -D "$TMP/h" -o "$TMP/p.html" -w '%{http_code}' "$ORIGIN/ingresar")"
  head_part="$(sed 's/<body.*//' "$TMP/p.html")"
  pass_if "page /ingresar: 200, lang es-PE, theme script inline in <head> before <body> (no flash)" '[ "$c" = "200" ] && grep -q "<html lang=\"es-PE\"" "$TMP/p.html" && printf "%s" "$head_part" | grep -qF "(function(){var k=\"alq-theme\"" && printf "%s" "$head_part" | grep -qF "beforeprint"' "got $c"
  pass_if "theme script holds no request or user data (same bytes on two pages)" '[ "$(grep -oE "\(function\(\)\{var k=\"alq-theme\"[^<]*" "$TMP/p.html")" = "$(curl -s "$ORIGIN/admin" | grep -oE "\(function\(\)\{var k=\"alq-theme\"[^<]*")" ]'
  pass_if "CSP unchanged: script-src self + unsafe-inline (theme script), no unsafe-eval in production" 'grep -i "^content-security-policy:" "$TMP/h" | grep -q "script-src '"'"'self'"'"' '"'"'unsafe-inline'"'"';" && ! grep -i "^content-security-policy:" "$TMP/h" | grep -q "unsafe-eval"'
  c="$(curl -s -o "$TMP/sw.js" -w '%{http_code}' "$ORIGIN/serwist/sw.js")"
  pass_if "SW precache unchanged (scanner, sync tray, portal QR, offline page; never /api)" '[ "$c" = "200" ] && grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && grep -q "url:\"/portal/qr\"" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js"' "got $c"
  kill "$WEB_PID" 2>/dev/null; wait "$WEB_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch()" '[ "$fetchers" = "$S/lib/api/client.ts " ]'
ls_users="$(grep -rlE 'localStorage' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "localStorage only for the theme preference (lib/theme/theme.ts); never document.cookie" '[ "$ls_users" = "$TH/theme.ts " ] && ! grep -rn "document\.cookie" $S'
danger="$(grep -rlE 'dangerouslySetInnerHTML' $S --include='*.tsx' | sort | tr '\n' ' ')"
pass_if "dangerouslySetInnerHTML only in the root layout, with the constant THEME_SCRIPT" '[ "$danger" = "$S/app/layout.tsx " ] && grep -q "__html: THEME_SCRIPT" $S/app/layout.tsx'
pass_if "no eval / new Function / innerHTML outside the theme script test" '! grep -rnE "[^a-zA-Z]eval\(|new Function\(|\.innerHTML" $S --include="*.ts" --include="*.tsx" | grep -v "^$TH/theme.spec.ts:"'
pass_if "no NEXT_PUBLIC_ variables read by the web" '! grep -rn "NEXT_PUBLIC_" $S'
blank="$(grep -rn 'target="_blank"' $S --include='*.tsx' | grep -v 'rel="noopener noreferrer"' || true)"
pass_if "every target=_blank link has rel=noopener noreferrer" '[ -z "$blank" ]' "$blank"
ALLOWED='^(apps/web/src/|docs/|AGENTS\.md$|scripts/verify-f12\.sh$|verify-f12\.log$|apply-f12\.sh$)'
pass_if "changes only in apps/web/src, docs, AGENTS.md and scripts/verify-f12.sh" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "API, shared, database, email, root config, web package.json, lockfile and next.config untouched (no new deps)" 'git diff --quiet HEAD -- apps/api packages package.json pnpm-lock.yaml pnpm-workspace.yaml biome.json turbo.json apps/web/package.json apps/web/next.config.ts .github'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
