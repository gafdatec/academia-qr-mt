#!/usr/bin/env bash
# =============================================================================
# F13 verification (Playwright e2e against the real system in apps/e2e + CI job `e2e` in
# parallel with `ci`; PWA polish: PNG icons and iPhone launch images generated with next/og,
# start page /inicio by role, "Hay una versión nueva" notice, precache review; decision 22),
# run by the HUMAN from the repo root:
#   bash scripts/verify-f13.sh 2>&1 | tee verify-f13.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). Section 5 needs Docker (`pnpm db:up`): it (re)creates a THROWAWAY
# database `academia_qr_e2e` (never the dev or test database), migrates and seeds it with the
# demo data, starts the built API on :4097 and the production web on :3097 and runs the whole
# Playwright suite; the database is dropped at the end. The first run downloads Playwright's
# Chromium (~150 MB) unless E2E_CHROME_PATH points to an installed Chrome.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
E2E=apps/e2e
S=$WEB/src
API_PORT=4097
WEB_PORT=3097
ORIGIN="http://localhost:$WEB_PORT"
E2E_DB=academia_qr_e2e
E2E_TESTS=18
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6} "
want() { [[ $SECTIONS == *" $1 "* ]]; }

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
pass_if() { if eval "$2"; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1${3:+ -> $3}"); fi; }
nocolor() { sed 's/\x1b\[[0-9;]*m//g' "$@"; }
env_value() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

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

# PNG width x height from the IHDR chunk.
png_size() { od -An -tu1 -j16 -N8 "$1" | awk '{printf "%dx%d", $1*16777216+$2*65536+$3*256+$4, $5*16777216+$6*65536+$7*256+$8}'; }

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker --version 2>&1 | head -1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the F12 close commit (HEAD = feat(f12) 7f5e313)" '[ "$(git rev-parse --short=7 HEAD)" = "7f5e313" ] && git log -1 --format=%s | grep -q "^feat(f12)"' "$(git log -1 --format='%h %s' | cut -c1-60)"
fi

if want 2; then
section "2. F13 FILES + DOCS"
for f in $E2E/package.json $E2E/tsconfig.json $E2E/playwright.config.ts $E2E/src/global-setup.ts $E2E/src/api.ts \
         $E2E/src/env.ts $E2E/src/fixtures.ts $E2E/src/lima.ts $E2E/src/qr-video.ts \
         $E2E/tests/auth.spec.ts $E2E/tests/scanner.spec.ts $E2E/tests/billing.spec.ts $E2E/tests/portal.spec.ts \
         $E2E/tests/reports.spec.ts $E2E/tests/pwa.spec.ts \
         $S/lib/pwa/brand-art.tsx $S/lib/pwa/assets.ts $S/lib/pwa/start.ts $S/lib/pwa/pwa.spec.ts \
         "$S/app/pwa/[asset]/route.tsx" $S/app/apple-icon.tsx $S/app/inicio/page.tsx $S/app/inicio/inicio.spec.tsx \
         $S/components/pwa/update-notice.tsx $S/components/pwa/update-notice.spec.tsx docs/modules/f13-e2e-pwa.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.17 (F13 changes, older notes kept, decision 22, apps/e2e in the tree)" 'grep -q "Versión 2.17" docs/ARQUITECTURA.md && grep -q "Cambios v2.17 (F13)" docs/ARQUITECTURA.md && grep -q "Cambios v2.16 (F12)" docs/ARQUITECTURA.md && grep -q "Cambios v2.15 (F11)" docs/ARQUITECTURA.md && grep -q "Implementado en F13" docs/ARQUITECTURA.md && grep -q "22. \*\*e2e y app instalable\*\*" docs/ARQUITECTURA.md && grep -q "e2e/  *# @alq/e2e" docs/ARQUITECTURA.md'
pass_if "F12 module doc closed; F13 module doc IN REVIEW; AGENTS.md has the e2e command" 'grep -q "Status: CLOSED" docs/modules/f12-a11y-dark-mode.md && grep -q "Status: IN REVIEW" docs/modules/f13-e2e-pwa.md && grep -q "pnpm --filter @alq/e2e e2e" AGENTS.md'
big="$(find $S $E2E/src $E2E/tests $E2E/playwright.config.ts -name '*.ts' -o -name '*.tsx' | grep -v node_modules | xargs wc -l | awk '$2 != "total" && $1 >= 300')"
pass_if "web and e2e source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules $WEB/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated $E2E/.e2e $E2E/test-results $E2E/playwright-report
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root, includes @alq/e2e)" pnpm typecheck
pass_if "typecheck ran @alq/e2e" 'nocolor "$TMP/out" | grep -q "@alq/e2e:typecheck"'
step "test (root, unit)"       pnpm test
pass_if "root test does NOT run Playwright (e2e is its own CI job)" '! nocolor "$TMP/out" | grep -qE "@alq/e2e:(test|e2e)|playwright test"'
step "build (root)"            pnpm build
step "web tests"               pnpm --filter @alq/web --fail-if-no-match test --reporter=default
if vitest_ok "$TMP/out" 476; then SUMMARY+=("PASS  web tests all passed, >= 476 ($VITEST_LINE)"); else SUMMARY+=("FAIL  web tests -> $VITEST_LINE (need >= 476, all passed)"); fi
for f in pwa.spec.ts update-notice.spec.tsx inicio.spec.tsx contrast.spec.ts scanner-offline.spec.tsx; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
fi

if want 4; then
section "4. STATIC CHECKS (PWA, e2e, CI)"
pass_if "service worker untouched (no skipWaiting of its own); /inicio precached; scanner/portal still precached" 'git diff --quiet HEAD -- $S/sw.ts && ! grep -qE "skipWaiting: *true" $S/sw.ts && grep -q "{ url: '"'"'/inicio'"'"', revision }" "$S/app/serwist/[path]/route.ts" && grep -q "{ url: '"'"'/admin/escaner'"'"', revision }" "$S/app/serwist/[path]/route.ts" && grep -q "{ url: '"'"'/portal/qr'"'"', revision }" "$S/app/serwist/[path]/route.ts"'
pass_if "manifest: id /, start_url from APP_START_PATH (/inicio), navy, maskable icon, 2 shortcuts" 'grep -q "id: '"'"'/'"'"'" $S/app/manifest.ts && grep -q "start_url: APP_START_PATH" $S/app/manifest.ts && grep -q "export const APP_START_PATH = '"'"'/inicio'"'"'" $S/lib/pwa/start.ts && grep -q "purpose: '"'"'maskable'"'"'" $S/app/manifest.ts && [ "$(grep -c "url: '"'"'/\(admin/escaner\|portal/qr\)'"'"'" $S/app/manifest.ts)" = "2" ]'
pass_if "PNG route static only (force-static, dynamicParams false, no request data)" 'grep -q "export const dynamic = '"'"'force-static'"'"'" "$S/app/pwa/[asset]/route.tsx" && grep -q "export const dynamicParams = false" "$S/app/pwa/[asset]/route.tsx" && grep -q "_request: Request" "$S/app/pwa/[asset]/route.tsx" && ! grep -qE "_request\.|headers\(|cookies\(" "$S/app/pwa/[asset]/route.tsx"'
pass_if "no PNG/binary images added to the repo (all generated at build)" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -iE "\.(png|jpe?g|webp|ico)$")" ]'
pass_if "update notice: reload only after the user taps Actualizar (controlling), never on its own" 'grep -q "messageSkipWaiting()" $S/components/pwa/update-notice.tsx && grep -q "addEventListener('"'"'controlling'"'"'" $S/components/pwa/update-notice.tsx && [ "$(grep -c "location.reload" $S/components/pwa/update-notice.tsx)" = "1" ] && grep -q "<UpdateNotice />" $S/app/providers.tsx'
pass_if "e2e deps: only @playwright/test, qrcode (+types/ts/config) as devDependencies, exact versions" 'node -e "const p=require(\"./$E2E/package.json\");const d=Object.keys(p.devDependencies||{}).sort().join(\",\");if(p.dependencies||d!==\"@alq/config,@playwright/test,@types/node,@types/qrcode,qrcode,typescript\"||p.devDependencies[\"@playwright/test\"]!==\"1.65.0\")process.exit(1)"'
pass_if "e2e tests: no .only, no fixed waits (waitForTimeout), Chromium only" '! grep -rnE "\.only\(|waitForTimeout|firefox|webkit" $E2E/tests $E2E/src $E2E/playwright.config.ts'
pass_if "e2e state (cookies, QR video), reports and traces are gitignored" 'grep -qx "apps/e2e/.e2e/" .gitignore && grep -qx "apps/e2e/test-results/" .gitignore && grep -qx "apps/e2e/playwright-report/" .gitignore'
pass_if "CI: job e2e in parallel (no needs), fresh DB + seed, Chromium install, uploads the report on failure, no repo secrets" 'node -e "
const y=require(\"fs\").readFileSync(\".github/workflows/ci.yml\",\"utf8\");
const e=y.slice(y.indexOf(\"\n  e2e:\"));
const ok=y.includes(\"\n  ci:\")&&e.length>10&&!/\n    needs:/.test(e)&&e.includes(\"db:deploy\")&&e.includes(\"db:seed\")&&e.includes(\"playwright install --with-deps chromium\")&&e.includes(\"pnpm --filter @alq/e2e e2e\")&&e.includes(\"actions/upload-artifact@v7\")&&e.includes(\"if: failure()\")&&!y.includes(\"secrets.\")&&y.includes(\"permissions:\n  contents: read\");
process.exit(ok?0:1)"'
pass_if "CI job ci unchanged (only the e2e job was added)" '[ -z "$(git diff HEAD -- .github/workflows/ci.yml | grep -E "^-[^-]")" ]'
fi

if want 5; then
section "5. E2E AGAINST THE REAL SYSTEM (throwaway DB $E2E_DB, API :$API_PORT, web :$WEB_PORT)"
PGU="$(env_value POSTGRES_USER .env)"; PGP="$(env_value POSTGRES_PASSWORD .env)"; PGPORT="$(env_value POSTGRES_PORT .env)"; PGPORT="${PGPORT:-5433}"
RP="$(env_value REDIS_PASSWORD .env)"; RPORT="$(env_value REDIS_PORT .env)"; RPORT="${RPORT:-6380}"
DB_URL="postgresql://$PGU:$PGP@localhost:$PGPORT/$E2E_DB"
# One -c per statement: DROP/CREATE DATABASE cannot run inside one implicit transaction.
psql_admin() { local args=(); for q in "$@"; do args+=(-c "$q"); done; "${COMPOSE[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "$PGU" -d postgres -q "${args[@]}"; }
if [ ! -f .env ] || [ -z "$PGU" ]; then
  SUMMARY+=("FAIL  root .env with POSTGRES_USER missing (run pnpm db:up first)")
elif curl -s -o /dev/null "http://127.0.0.1:$API_PORT/" || curl -s -o /dev/null "$ORIGIN/"; then
  SUMMARY+=("FAIL  port $API_PORT or $WEB_PORT already in use")
else
  step "docker: Postgres + Redis up" pnpm db:up
  step "fresh e2e database" psql_admin "DROP DATABASE IF EXISTS $E2E_DB WITH (FORCE);" "CREATE DATABASE $E2E_DB;"
  export SEED_ADMIN_EMAIL="admin.e2e@example.com" SEED_ADMIN_PASSWORD="e2e-local-admin-123" SEED_DEMO=true SEED_DEMO_PASSWORD="e2e-local-demo-123"
  step "migrate e2e database" env DIRECT_URL="$DB_URL" DATABASE_URL="$DB_URL" pnpm --filter @alq/database db:deploy
  pass_if "migrations applied" 'grep -qE "successfully applied|No pending migrations" "$TMP/out"'
  step "seed e2e database (demo data)" env DIRECT_URL="$DB_URL" DATABASE_URL="$DB_URL" NODE_ENV=development pnpm --filter @alq/database db:seed
  printf '\n$ API_INTERNAL_URL=http://127.0.0.1:%s pnpm --filter @alq/web build\n' "$API_PORT"
  (cd $WEB && API_INTERNAL_URL="http://127.0.0.1:$API_PORT" pnpm build >"$TMP/webbuild.log" 2>&1); wb=$?
  tail -n 25 "$TMP/webbuild.log"; record "web production build (API on :$API_PORT)" "$wb"
  pass_if "build: /inicio, /apple-icon, /pwa/* PNGs and every screen static; /serwist/sw.js generated" 'for r in /inicio /apple-icon /ingresar /admin/escaner /portal/qr /~offline /pwa/icon-192.png; do grep -qE "[○●] $r\$" "$TMP/webbuild.log" || exit 1; done; grep -q "/serwist/sw.js" "$TMP/webbuild.log"'
  PREFIX="e2e$(od -An -tx1 -N3 /dev/urandom | tr -d " \n"):"
  QRK="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
  (cd apps/api && NODE_ENV=test PORT=$API_PORT APP_URL="$ORIGIN" DATABASE_URL="$DB_URL" \
    REDIS_URL="redis://:$RP@localhost:$RPORT" REDIS_KEY_PREFIX="$PREFIX" LOG_LEVEL=warn \
    JWT_ACCESS_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(48).toString('base64'))")" \
    QR_SIGNING_PRIVATE_KEY="$QRK" STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" MAIL_PROVIDER=log \
    exec node dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/health/ready" 2>/dev/null | grep -q 200 && break; sleep 1; done
  c="$(curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/health/ready")"
  pass_if "web :$WEB_PORT → API :$API_PORT ready (database + redis)" '[ "$c" = "200" ]' "got $c; $(tail -3 "$TMP/api.log" | tr '\n' ' ')"
  curl -s "$ORIGIN/manifest.webmanifest" >"$TMP/manifest.json"
  pass_if "manifest served: id /, start_url /inicio, maskable, shortcuts" 'node -e "const m=require(\"$TMP/manifest.json\");process.exit(m.id===\"/\"&&m.start_url===\"/inicio\"&&m.icons.some(i=>i.purpose===\"maskable\")&&m.shortcuts.length===2?0:1)"'
  bad=""
  for f in icon-192.png:192x192 icon-512.png:512x512 icon-maskable-512.png:512x512 shortcut-96.png:96x96 apple-splash-1179x2556.png:1179x2556 apple-splash-750x1334.png:750x1334; do
    curl -s -o "$TMP/i.png" -D "$TMP/ih" "$ORIGIN/pwa/${f%%:*}"
    grep -qi "^content-type: image/png" "$TMP/ih" && [ "$(png_size "$TMP/i.png")" = "${f##*:}" ] || bad="$bad ${f%%:*}"
  done
  curl -s -o "$TMP/i.png" "$ORIGIN/apple-icon"; [ "$(png_size "$TMP/i.png")" = "180x180" ] || bad="$bad apple-icon"
  pass_if "PNG icons and launch images served with their real size" '[ -z "$bad" ]' "$bad"
  c="$(curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/pwa/..%2F..%2Fpackage.json")"; c2="$(curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/pwa/nope.png")"
  pass_if "unknown /pwa/* names are 404 (no path tricks)" '[ "$c" = "404" ] && [ "$c2" = "404" ]' "got $c / $c2"
  curl -s -D "$TMP/h" -o "$TMP/p.html" "$ORIGIN/ingresar"
  pass_if "head: apple-touch-icon, >= 10 apple-touch-startup-image, mobile-web-app-capable" 'grep -q "rel=\"apple-touch-icon\"" "$TMP/p.html" && [ "$(grep -o "apple-touch-startup-image" "$TMP/p.html" | wc -l)" -ge 10 ] && grep -q "name=\"apple-mobile-web-app-capable\" content=\"yes\"" "$TMP/p.html"'
  pass_if "CSP unchanged (script-src self + unsafe-inline, no unsafe-eval)" 'grep -i "^content-security-policy:" "$TMP/h" | grep -q "script-src '"'"'self'"'"' '"'"'unsafe-inline'"'"';" && ! grep -i "^content-security-policy:" "$TMP/h" | grep -q "unsafe-eval"'
  curl -s "$ORIGIN/serwist/sw.js" >"$TMP/sw.js"
  pass_if "SW precache: /inicio added; scanner, portal QR, offline page kept; never /api" 'grep -q "url:\"/inicio\"" "$TMP/sw.js" && grep -q "url:\"/admin/escaner\"" "$TMP/sw.js" && grep -q "url:\"/portal/qr\"" "$TMP/sw.js" && ! grep -q "url:\"/api" "$TMP/sw.js"'
  echo "precache entries: $(grep -o 'url:"' "$TMP/sw.js" | wc -l)"
  if [ -z "${E2E_CHROME_PATH:-}" ]; then step "playwright chromium" pnpm --filter @alq/e2e e2e:install; fi
  printf '\n$ pnpm --filter @alq/e2e e2e\n'
  (cd $E2E && E2E_BASE_URL="$ORIGIN" pnpm e2e >"$TMP/e2e.log" 2>&1); ec=$?
  nocolor "$TMP/e2e.log" | grep -vE '^\s*$' | tail -n 40; record "playwright e2e" "$ec"
  pass_if "e2e: all $E2E_TESTS tests passed (desktop + phone), none skipped or flaky" 'nocolor "$TMP/e2e.log" | grep -qE "^ *$E2E_TESTS passed" && ! nocolor "$TMP/e2e.log" | grep -qE "(failed|flaky|skipped)$"'
  for t in "registra la asistencia y avisa la cuota vencida" "registra el pago y abre su recibo" "se descarga en Excel y en CSV" "abre el escáner, también sin Internet" "debe cambiar la contraseña temporal"; do
    pass_if "e2e ran: $t" 'nocolor "$TMP/e2e.log" | grep -q "✓.*$t"'
  done
  if [ "$ec" -ne 0 ]; then echo "--- api.log (last 20)"; tail -n 20 "$TMP/api.log"; fi
  if grep -qiE "missing (system )?(dependencies|libraries)|error while loading shared libraries" "$TMP/e2e.log"; then
    SUMMARY+=("FAIL  Chromium cannot start on this system: run 'sudo pnpm --filter @alq/e2e exec playwright install-deps chromium' (or set E2E_CHROME_PATH) and verify again")
  fi
  kill "$API_PID" "$WEB_PID" 2>/dev/null; wait "$API_PID" "$WEB_PID" 2>/dev/null
  pkill -f "next start --port $WEB_PORT" 2>/dev/null; pkill -f "next-server.*$WEB_PORT" 2>/dev/null
  psql_admin "DROP DATABASE IF EXISTS $E2E_DB WITH (FORCE);" >/dev/null 2>&1
  "${COMPOSE[@]}" exec -T redis sh -c "redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning --scan --pattern '$PREFIX*' | xargs -r redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning del" >/dev/null 2>&1
  rm -rf $E2E/.e2e
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() in the web" '[ "$fetchers" = "$S/lib/api/client.ts " ]'
ls_users="$(grep -rlE 'localStorage' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "localStorage only for the theme preference; never document.cookie" '[ "$ls_users" = "$S/lib/theme/theme.ts " ] && ! grep -rn "document\.cookie" $S'
danger="$(grep -rlE 'dangerouslySetInnerHTML' $S --include='*.tsx' | sort | tr '\n' ' ')"
pass_if "dangerouslySetInnerHTML only in the root layout (THEME_SCRIPT)" '[ "$danger" = "$S/app/layout.tsx " ] && grep -q "__html: THEME_SCRIPT" $S/app/layout.tsx'
pass_if "no NEXT_PUBLIC_ variables; no eval / new Function" '! grep -rn "NEXT_PUBLIC_" $S && ! grep -rnE "[^a-zA-Z]eval\(|new Function\(" $S $E2E/src $E2E/tests --include="*.ts" --include="*.tsx" | grep -v "^$S/lib/theme/theme.spec.ts:"'
pass_if "e2e: no passwords or keys written in the code (taken from SEED_* env)" '! grep -rnE "(pass|secret|key)[A-Za-z]*: *'"'"'[^'"'"']{8,}'"'"'" $E2E/src $E2E/tests $E2E/playwright.config.ts | grep -v "passwordEnv: '"'"'SEED_"'
ALLOWED='^(apps/web/src/|apps/e2e/|docs/|AGENTS\.md$|\.github/workflows/ci\.yml$|\.gitignore$|\.kilocodeignore$|pnpm-lock\.yaml$|scripts/verify-f13\.sh$|verify-f13\.log$|apply-f13\.sh$|lefthook\.yml$)'
pass_if "changes only in apps/web/src, apps/e2e, docs, AGENTS.md, ci.yml, ignore files, lockfile, verify script" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$2}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $2}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "API, shared, database, email, root config, web package.json and next.config untouched" 'git diff --quiet HEAD -- apps/api packages package.json pnpm-workspace.yaml biome.json turbo.json apps/web/package.json apps/web/next.config.ts docker'
removed="$(git diff HEAD -- pnpm-lock.yaml | grep -E '^-[^-]' | grep -vE 'next@16\.4\.5|next: 16\.4\.5|version: (9\.5\.13|16\.4\.5)\(' || true)"
added_pkgs="$(git diff HEAD -- pnpm-lock.yaml | grep -E '^\+  [^ ].*:$' | sed -E "s/^\+  '?//; s/'?:$//" | grep -vE '^(apps/e2e|@playwright/test@1\.65\.0|playwright(-core)?@1\.65\.0|@serwist/turbopack@9\.5\.13\(.*|next@16\.4\.5\(@playwright/test@1\.65\.0\).*)$' || true)"
pass_if "lockfile: only the @alq/e2e importer + Playwright (next/serwist re-resolved with the optional Playwright peer)" '[ -z "$removed" ] && [ -z "$added_pkgs" ]' "removed: $(echo "$removed" | head -2 | tr '\n' ' ') added: $(echo "$added_pkgs" | tr '\n' ' ')"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
