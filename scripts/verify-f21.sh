#!/usr/bin/env bash
# =============================================================================
# F21 verification (scanner answers in sight: flash over the camera with sound + vibration,
# "Entendido" for overdue fees and refusals, session counter, local repeat notice, start button,
# USB / Bluetooth readers in keyboard mode; web only, no API change; decision 32), run by the
# HUMAN from the repo root:
#   bash scripts/verify-f21.sh 2>&1 | tee verify-f21.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). Section 4 needs Docker (`pnpm db:up`): drift check on the DEV
# database, RESETS the TEST database (test:int) and runs the API e2e on it. Section 5 (re)creates
# a THROWAWAY database `academia_qr_e2e`, seeds the demo data, starts the built API on :4097 and
# the production web on :3097 (Kilo Code holds 4096) and runs the whole Playwright suite; the
# database is dropped at the end.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
E2E=apps/e2e
API=apps/api
DBP=packages/database
S=$WEB/src
API_PORT=4097
WEB_PORT=3097
ORIGIN="http://localhost:$WEB_PORT"
E2E_DB=academia_qr_e2e
E2E_TESTS=47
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

SC="$S/app/(admin)/admin/escaner"
LA="$S/lib/attendance"
NEW_WEB="$SC/scan-flash.tsx $SC/use-keyboard-scanner.ts $SC/use-scan-answers.ts $SC/scanner-feedback.spec.tsx $LA/keyboard-wedge.ts $LA/repeat-guard.ts $LA/scan-flash.ts $LA/scanner-f21.spec.ts $S/lib/use-screen-awake.ts"

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker --version 2>&1 | head -1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the F20 close commit (HEAD = feat(f20) 408f346) with F21 applied on top" '[ "$(git rev-parse --short=7 HEAD)" = "408f346" ] && git log -1 --format=%s | grep -q "^feat(f20)" && [ -f "$SC/scan-flash.tsx" ]' "$(git log -1 --format='%h %s' | cut -c1-60)"
fi

if want 2; then
section "2. F21 FILES + DOCS"
for f in $NEW_WEB $E2E/tests/reader.spec.ts docs/modules/f21-scanner-feedback.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.29 (F21 note, older notes kept, decision 32, roadmap row)" 'grep -q "Versión 2.29" docs/ARQUITECTURA.md && grep -q "Cambios v2.29 (F21)" docs/ARQUITECTURA.md && grep -q "Cambios v2.28 (F20)" docs/ARQUITECTURA.md && grep -q "Cambios v2.27 (B16)" docs/ARQUITECTURA.md && grep -q "^32\. \*\*Escáner con respuesta a la vista" docs/ARQUITECTURA.md && grep -q "^31\. \*\*Diálogos pulidos\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*F21\*\* | .*Implementado en F21" docs/ARQUITECTURA.md'
pass_if "F21 module doc IN REVIEW; AGENTS.md has the F21 scanner convention (F20 one kept)" 'grep -q "Status: IN REVIEW" docs/modules/f21-scanner-feedback.md && grep -q "Scanner (F21)" AGENTS.md && grep -q "Forms and dialogs (F20)" AGENTS.md'
big="$(find $S $API/src $API/test packages/shared/src $E2E/tests \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 >= 300')"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules $WEB/.next apps/landing/out apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated $E2E/.e2e $E2E/test-results $E2E/playwright-report
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
for pair in "@alq/api:173" "@alq/shared:160" "@alq/web:622" "@alq/email:7" "@alq/landing:50"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in scanner-f21.spec.ts scanner-feedback.spec.tsx scanner-screen.spec.tsx scanner-alarm.spec.tsx scanner-offline.spec.tsx scanner-payment.spec.tsx contrast.spec.ts; do
  pass_if "web tests ran $f" 'nocolor "$TMP/out" | grep -q "$f"'
done
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DATABASE + API E2E (dev drift, TEST database)"
TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:drift (dev)"          pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration): F21 has no schema change" 'grep -q "This is an empty migration" "$TMP/out"'
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 54; then SUMMARY+=("PASS  test:int all passed, >= 54 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 54, all passed)"); fi
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 283; then SUMMARY+=("PASS  api e2e all passed, >= 283 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 283, all passed)"); fi
fi

if want 5; then
section "5. PLAYWRIGHT AGAINST THE REAL SYSTEM (throwaway DB $E2E_DB, API :$API_PORT, web :$WEB_PORT)"
PGU="$(env_value POSTGRES_USER .env)"; PGP="$(env_value POSTGRES_PASSWORD .env)"; PGPORT="$(env_value POSTGRES_PORT .env)"; PGPORT="${PGPORT:-5433}"
RP="$(env_value REDIS_PASSWORD .env)"; RPORT="$(env_value REDIS_PORT .env)"; RPORT="${RPORT:-6380}"
DB_URL="postgresql://$PGU:$PGP@localhost:$PGPORT/$E2E_DB"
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
  tail -n 15 "$TMP/webbuild.log"; record "web production build (API on :$API_PORT)" "$wb"
  [ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)
  PREFIX="e2e$(od -An -tx1 -N3 /dev/urandom | tr -d " \n"):"
  QRK="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
  (cd $API && NODE_ENV=test PORT=$API_PORT APP_URL="$ORIGIN" DATABASE_URL="$DB_URL" \
    REDIS_URL="redis://:$RP@localhost:$RPORT" REDIS_KEY_PREFIX="$PREFIX" LOG_LEVEL=warn \
    JWT_ACCESS_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(48).toString('base64'))")" \
    QR_SIGNING_PRIVATE_KEY="$QRK" STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" MAIL_PROVIDER=log \
    EMAIL_ENABLED_TEMPLATES=ATTENDANCE_CONFIRMATION,PASSWORD_RESET,PAYMENT_OVERDUE \
    exec node dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  # B14: the same standalone server the Docker image and the CI run (output: 'standalone')
  (cd $WEB && cp -r public .next/standalone/apps/web/ && cp -r .next/static .next/standalone/apps/web/.next/ \
    && PORT=$WEB_PORT HOSTNAME=127.0.0.1 exec node .next/standalone/apps/web/server.js >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/health/ready" 2>/dev/null | grep -q 200 && break; sleep 1; done
  c="$(curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/health/ready")"
  pass_if "web :$WEB_PORT → API :$API_PORT ready (database + redis)" '[ "$c" = "200" ]' "got $c; $(tail -3 "$TMP/api.log" | tr '\n' ' ') $(tail -3 "$TMP/web.log" | tr '\n' ' ')"
  if [ -z "${E2E_CHROME_PATH:-}" ]; then step "playwright chromium" pnpm --filter @alq/e2e e2e:install; fi
  printf '\n$ pnpm --filter @alq/e2e e2e\n'
  (cd $E2E && E2E_BASE_URL="$ORIGIN" pnpm e2e >"$TMP/e2e.log" 2>&1); ec=$?
  nocolor "$TMP/e2e.log" | grep -vE '^\s*$' | tail -n 30; record "playwright e2e" "$ec"
  pass_if "e2e: all $E2E_TESTS tests passed (desktop + phone), none skipped or flaky" 'nocolor "$TMP/e2e.log" | grep -qE "^ *$E2E_TESTS passed" && ! nocolor "$TMP/e2e.log" | grep -qE "(failed|flaky|skipped)$"'
  for t in "F21 · la respuesta se ve sobre la cámara" "lector USB: registra con el QR tecleado por el lector" "lo tecleado despacio por una persona no es una lectura" "escáner con la cámara del celular: registra la asistencia" "la asistencia escaneada aparece en la lista"; do
    pass_if "e2e ran: $t" 'nocolor "$TMP/e2e.log" | grep -qF "$t"'
  done
  if [ "$ec" -ne 0 ]; then echo "--- api.log (last 20)"; tail -n 20 "$TMP/api.log"; echo "--- web.log (last 10)"; tail -n 10 "$TMP/web.log"; fi
  kill "$API_PID" "$WEB_PID" 2>/dev/null; wait "$API_PID" "$WEB_PID" 2>/dev/null
  pkill -f "standalone/apps/web/server.js" 2>/dev/null
  psql_admin "DROP DATABASE IF EXISTS $E2E_DB WITH (FORCE);" >/dev/null 2>&1
  "${COMPOSE[@]}" exec -T redis sh -c "redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning --scan --pattern '$PREFIX*' | xargs -r redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning del" >/dev/null 2>&1
  rm -rf $E2E/.e2e
fi
rm -rf "$WEB/.next"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
ALLOWED='^(apps/web/src/|apps/e2e/tests/(scanner|reader)\.spec\.ts$|apps/e2e/src/(env|global-setup)\.ts$|apps/e2e/playwright\.config\.ts$|docs/|AGENTS\.md$|scripts/verify-f21\.sh$|verify-f21\.log$|apply-f21\.sh$|lefthook\.yml$)'
pass_if "changes only in the web, the scanner/reader e2e specs + fixture, docs, AGENTS.md and the verify script" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$NF}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $NF}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "no API, shared, schema, migration, dependency or config changes" 'git diff --quiet HEAD -- $API packages package.json pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json biome.json turbo.json .github docker apps/landing apps/web/next.config.ts && [ -z "$(git ls-files -o --exclude-standard packages $API)" ]'
pass_if "playwright.config: only reader added to the desktop project" '[ "$(git diff HEAD --numstat -- $E2E/playwright.config.ts | cut -f1,2)" = "$(printf "1\t1")" ] && grep -q "(auth|billing|f15|f16|imports|reports|layout|wide|dialogs|reader)" $E2E/playwright.config.ts'
pass_if "e2e fixture: only scanQr added (the QR stays in the git-ignored .e2e folder)" '[ "$(git diff HEAD --numstat -- $E2E/src/global-setup.ts | cut -f1,2)" = "$(printf "1\t0")" ] && grep -q "scanQr: qr.payload" $E2E/src/global-setup.ts && grep -qE "^\.e2e|/\.e2e" $E2E/.gitignore .gitignore 2>/dev/null'
pass_if "one reading pipeline: camera and reader both call read() (local QR check before any request)" 'grep -q "read(text, .camera.)" "$SC/scanner.tsx" && grep -q "read(text, .reader.)" "$SC/scanner.tsx" && grep -q "await checkQrLocally(text, publicKey)" "$SC/scanner.tsx" && [ "$(grep -c "scan.mutate(" "$SC/scanner.tsx")" = "1" ]'
pass_if "reader: fields, Ctrl/Alt/Meta ignored; its Enter preventDefault; nothing stored" 'grep -q "isEditable(event.target)" "$SC/use-keyboard-scanner.ts" && grep -q "event.ctrlKey || event.metaKey || event.altKey" "$SC/use-keyboard-scanner.ts" && grep -q "event.preventDefault()" "$SC/use-keyboard-scanner.ts" && ! grep -nE "localStorage|sessionStorage|indexedDB|console\." "$SC/use-keyboard-scanner.ts" $LA/keyboard-wedge.ts'
pass_if "wedge limits: 50 ms gap, 20..512 characters" 'grep -q "WEDGE_MAX_GAP_MS = 50" $LA/keyboard-wedge.ts && grep -q "WEDGE_MIN_LENGTH = 20" $LA/keyboard-wedge.ts && grep -q "WEDGE_MAX_LENGTH = 512" $LA/keyboard-wedge.ts'
pass_if "repeat guard: 2 s silent, 30 s local notice (no request)" 'grep -q "REPEAT_SILENT_MS = 2000" $LA/repeat-guard.ts && grep -q "REPEAT_NOTICE_MS = 30_000" $LA/repeat-guard.ts && ! grep -rn "REPEAT_WINDOW_MS" $S'
pass_if "overdue fee (new record) and refusals wait for Entendido; red alarm keeps its own dialog" 'grep -q "if (rest.debt) return { ...stop(" $LA/scan-flash.ts && grep -q "if (scanAlarm(outcome)) return null;" $LA/scan-flash.ts && grep -q "Entendido" "$SC/scan-flash.tsx"'
pass_if "camera paused while a flash shows; opens only with Empezar a escanear" 'grep -q "paused={busy || flash !== null || alarm !== null || dialogOpen}" "$SC/scanner.tsx" && grep -q "useState(false);" "$SC/camera-view.tsx" && grep -q "Empezar a escanear" "$SC/camera-view.tsx"'
pass_if "scanner sounds: Web Audio only, no audio files or network" '! grep -nE "new Audio\(|\.(mp3|wav|ogg)\b|https?://" $LA/scanner-sound.ts'
ls_users="$(grep -rlE 'localStorage' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "localStorage users unchanged (theme, scanner sound, layout) - nothing new stored" '! git diff HEAD -U0 -- $S | grep -E "^\+" | grep -q "localStorage\." ' "$ls_users"
pass_if "new color tokens have contrast pairs (success-solid, warning-solid, info-solid)" '( for t in success-solid warning-solid info-solid; do grep -q "\[.on-primary., .$t., 4.5\]" $S/lib/theme/contrast.spec.ts || exit 1; [ "$(grep -c -- "--color-$t:" $S/app/globals.css)" = "2" ] || exit 1; done )'
pass_if "wake lock shared (scanner + family QR), released on cleanup" 'grep -q "useScreenAwake" "$SC/camera-view.tsx" && grep -q "useScreenAwake" "$S/app/(portal)/portal/qr/qr-screen.tsx" && grep -q "lock?.release()" $S/lib/use-screen-awake.ts'
pass_if "UI colors: only semantic tokens in the changed web files (camera box stays navy as before)" '! git diff HEAD -U0 -- $S | grep -E "^\+" | grep -vE "rounded-2xl bg-navy-950 sm:aspect-square|bg-navy-950/90 p-6" | grep -E "bg-white|text-white|text-navy-|bg-navy-" && ! grep -nE "bg-white|text-white|text-navy-|bg-navy-" $NEW_WEB'
pass_if "e2e tests: no .only, no fixed waits" '! grep -rnE "\.only\(|waitForTimeout" $E2E/tests'
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() in the web" '[ "$fetchers" = "$S/lib/api/client.ts " ]'
danger="$(grep -rlE 'dangerouslySetInnerHTML' $S --include='*.tsx' | sort | tr '\n' ' ')"
pass_if "dangerouslySetInnerHTML only in the root layout (THEME_SCRIPT)" '[ "$danger" = "$S/app/layout.tsx " ]'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
