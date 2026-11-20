#!/usr/bin/env bash
# =============================================================================
# F17 verification (bulk load screen over B15: upload, review, load, result and history;
# CSV of the issues; guardians without the data consent: filter, badge and dashboard notice;
# web only, no API change; decision 28), run by the HUMAN from the repo root:
#   bash scripts/verify-f17.sh 2>&1 | tee verify-f17.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). Section 4 needs Docker (`pnpm db:up`): drift check on the DEV
# database, RESETS the TEST database (test:int) and runs the API e2e on it. Section 5 (re)creates
# a THROWAWAY database `academia_qr_e2e`, seeds the demo data, starts the built API on :4097 and
# the production web on :3097 and runs the whole Playwright suite; the database is dropped at
# the end.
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
E2E_TESTS=43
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

CM="$S/app/(admin)/admin/carga-masiva"
NEW_WEB="$CM/page.tsx $CM/imports-screen.tsx $CM/upload-step.tsx $CM/review-step.tsx $CM/result-step.tsx \
  $CM/import-summary.tsx $CM/issues-table.tsx $CM/import-history.tsx $CM/imports-screen.spec.tsx \
  $S/app/(admin)/admin/consent-notice.tsx $S/app/(admin)/admin/consent-notice.spec.tsx \
  $S/lib/imports/imports-api.ts $S/lib/imports/import-file.ts $S/lib/imports/issues.ts \
  $S/lib/imports/imports.spec.ts $S/test/import-fixtures.ts"
TEMPLATE="$WEB/public/plantillas/Plantilla_carga_alumnos_apoderados.xlsx"
WORKBOOK="$E2E/fixtures/carga-e2e.xlsx"
# Text of every XML part under xl/ of a workbook (python3: unzip is not always installed)
xlsx_text() { python3 -c 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); print("".join(z.read(n).decode("utf-8", "replace") for n in z.namelist() if n.startswith("xl/") and n.endswith(".xml")))' "$1"; }

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker --version 2>&1 | head -1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the B15 close commit (HEAD = feat(b15) 0f738bf)" '[ "$(git rev-parse --short=7 HEAD)" = "0f738bf" ] && git log -1 --format=%s | grep -q "^feat(b15)"' "$(git log -1 --format='%h %s' | cut -c1-60)"
fi

if want 2; then
section "2. F17 FILES + DOCS"
for f in $NEW_WEB "$TEMPLATE" "$WORKBOOK" $E2E/tests/imports.spec.ts docs/modules/f17-imports-screen.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.25 (F17 changes, older notes kept, decision 28 extended, F17 implemented)" 'grep -q "Versión 2.25" docs/ARQUITECTURA.md && grep -q "Cambios v2.25 (F17)" docs/ARQUITECTURA.md && grep -q "Cambios v2.24 (B15)" docs/ARQUITECTURA.md && grep -q "Cambios v2.23 (F19)" docs/ARQUITECTURA.md && grep -q "^28\. \*\*Carga masiva desde Excel\*\*.*F17 (decisiones del usuario)" docs/ARQUITECTURA.md && grep -q "^| \*\*F17\*\* | .*Implementado en F17" docs/ARQUITECTURA.md && grep -q "Implementado en F17:" docs/ARQUITECTURA.md && grep -q "Implementado en F19:" docs/ARQUITECTURA.md'
pass_if "B15 module doc closed; F17 module doc implemented (pending verify/audit)" 'grep -q "Status: CLOSED" docs/modules/b15-imports.md && grep -q "Status: implemented; pending verify-f17" docs/modules/f17-imports-screen.md'
big="$(find $S $API/src $API/test packages/shared/src $E2E/tests \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 >= 300')"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules $WEB/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated $E2E/.e2e $E2E/test-results $E2E/playwright-report
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
for pair in "@alq/api:156" "@alq/shared:160" "@alq/web:593"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in imports-screen.spec.tsx imports.spec.ts consent-notice.spec.tsx guardians.spec.tsx admin-nav.spec.ts admin-shell.spec.tsx coach.spec.tsx list-params.spec.tsx; do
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
pass_if "no drift (empty migration): F17 has no schema change" 'grep -q "This is an empty migration" "$TMP/out"'
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 54; then SUMMARY+=("PASS  test:int all passed, >= 54 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 54, all passed)"); fi
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 280; then SUMMARY+=("PASS  api e2e all passed, >= 280 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 280, all passed)"); fi
pass_if "api e2e ran b15-imports (the endpoints this screen uses)" 'nocolor "$TMP/out" | grep -q "b15-imports.e2e-spec.ts"'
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
  (cd $WEB && exec node_modules/.bin/next start --port $WEB_PORT >"$TMP/web.log" 2>&1) &
  WEB_PID=$!
  for _ in $(seq 1 60); do curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/health/ready" 2>/dev/null | grep -q 200 && break; sleep 1; done
  c="$(curl -s -o /dev/null -w '%{http_code}' "$ORIGIN/api/v1/health/ready")"
  pass_if "web :$WEB_PORT → API :$API_PORT ready (database + redis)" '[ "$c" = "200" ]' "got $c; $(tail -3 "$TMP/api.log" | tr '\n' ' ')"
  if [ -z "${E2E_CHROME_PATH:-}" ]; then step "playwright chromium" pnpm --filter @alq/e2e e2e:install; fi
  printf '\n$ pnpm --filter @alq/e2e e2e\n'
  (cd $E2E && E2E_BASE_URL="$ORIGIN" pnpm e2e >"$TMP/e2e.log" 2>&1); ec=$?
  nocolor "$TMP/e2e.log" | grep -vE '^\s*$' | tail -n 30; record "playwright e2e" "$ec"
  pass_if "e2e: all $E2E_TESTS tests passed (desktop + phone), none skipped or flaky" 'nocolor "$TMP/e2e.log" | grep -qE "^ *$E2E_TESTS passed" && ! nocolor "$TMP/e2e.log" | grep -qE "(failed|flaky|skipped)$"'
  for t in "revisa y carga el Excel de la plantilla" "ve el aviso de apoderados sin autorización y no tiene la carga masiva" "debe cambiar la contraseña temporal antes de entrar" "no sideways scroll on the F19 screens" "no sideways scroll on the F18 screens" "registra el pago y abre su recibo" "aviso de grupos sin profesor en el inicio"; do
    pass_if "e2e ran: $t" 'nocolor "$TMP/e2e.log" | grep -qF "$t"'
  done
  if [ "$ec" -ne 0 ]; then echo "--- api.log (last 20)"; tail -n 20 "$TMP/api.log"; fi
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
ALLOWED='^(apps/web/src/|apps/web/public/plantillas/Plantilla_carga_alumnos_apoderados\.xlsx$|apps/e2e/tests/imports\.spec\.ts$|apps/e2e/fixtures/carga-e2e\.xlsx$|apps/e2e/playwright\.config\.ts$|docs/|scripts/verify-f17\.sh$|verify-f17\.log$|apply-f17\.sh$|lefthook\.yml$)'
pass_if "changes only in the web, the template, the imports e2e spec + workbook + its project, docs and the verify script" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$NF}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $NF}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "no API, shared, schema, migration, dependency or config changes" 'git diff --quiet HEAD -- $API packages package.json pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json biome.json turbo.json .github docker apps/landing apps/web/next.config.ts && [ -z "$(git ls-files -o --exclude-standard packages $API)" ]'
pass_if "playwright.config: only imports added to the desktop project" '[ "$(git diff HEAD --numstat -- $E2E/playwright.config.ts | cut -f1,2)" = "$(printf "1\t1")" ] && grep -q "(auth|billing|f15|f16|imports|reports|layout|wide)" $E2E/playwright.config.ts'
pass_if "the downloadable template is byte for byte the B15 template (no personal data)" 'cmp -s "$TEMPLATE" $API/test/fixtures/plantilla-vacia.xlsx'
pass_if "the e2e workbook only has fictitious rows: site LIM-01, DNIs 81000xxx, @example.com (+ the template's example row)" 'xlsx_text "$WORKBOOK" | grep -q "81000011" && [ -z "$(xlsx_text "$WORKBOOK" | grep -oE "[A-Za-z0-9._-]+@[A-Za-z0-9.-]+" | sort -u | grep -vE "@example\.com$|^(carlos\.quispe|maria\.huaman)@gmail\.com$")" ]'
pass_if "the screen is SYSTEM_ADMIN only (imports.write) in the sidebar and in the page" 'grep -q "permission: { resource: .imports., action: .write. }" $S/lib/navigation/admin-nav.ts && grep -q "can(me.role, .imports., .write.)" "$CM/imports-screen.tsx"'
pass_if "the Excel goes as a raw body re-typed to XLSX_CONTENT_TYPE, never with x-site-id" 'grep -q "new Blob(\[file\], { type: XLSX_CONTENT_TYPE })" $S/lib/imports/imports-api.ts && ! grep -q "siteId" $S/lib/imports/imports-api.ts'
pass_if "the load sends the sha256 of the preview (same file)" 'grep -q "fileName: importFileName(file), sha256" $S/lib/imports/imports-api.ts'
pass_if "CSV of the issues: BOM, ; separator, formula cells neutralized, no cell values" 'grep -qF "\\uFEFF" $S/lib/imports/issues.ts && grep -qF "/^[=+\\-@\\t\\r]/" $S/lib/imports/issues.ts && grep -q "\[i.sheet, i.row, i.column, LEVEL_LABELS\[i.level\], issueMessage(i)\]" $S/lib/imports/issues.ts'
pass_if "pending-consent notice only for roles that can record it (guardians.write)" 'grep -q "usePendingConsentCount(can(me.role, .guardians., .write.))" "$S/app/(admin)/admin/consent-notice.tsx"'
pass_if "the review state is never stored (no storage, no URL) in the imports screen" '! grep -rnE "localStorage|sessionStorage|replaceState|pushState" "$CM" $S/lib/imports --include=*.ts --include=*.tsx | grep -v "\.spec\." | grep -q .'
pass_if "rows per page: only 25/50/100 (API max 100), default 25" 'grep -q "PAGE_SIZES = \[25, 50, 100\] as const" $S/lib/layout/page-size.ts && grep -q "DEFAULT_PAGE_SIZE: PageSize = 25" $S/lib/layout/page-size.ts'
pass_if "breakpoints match Tailwind xl (80rem) and 2xl (96rem)" 'grep -q "WIDE_QUERY = .(min-width: 80rem)." $S/lib/layout/media-query.ts && grep -q "XWIDE_QUERY = .(min-width: 96rem)." $S/lib/layout/media-query.ts'
pass_if "the child's record renders each section once per layout (one ChildSections call)" '[ "$(grep -c "<ChildSections" "$S/app/(portal)/portal/alumno/child-record.tsx")" = "1" ]'
pass_if "list URL writes use history.replaceState(null, ...) (no history entry per filter)" 'grep -q "window.history.replaceState(null, .., url)" $S/lib/layout/list-params.ts && ! grep -q "pushState" $S/lib/layout/list-params.ts'
pass_if "the 6 lists with a search box keep its text in the tab (useSessionText), never in a URL param" '[ "$(grep -rl "useSessionText(" $S/app | wc -l)" = "6" ] && ! grep -rnE "(Param|enumParam|flagParam|dateParam|idParam)\(.(q|buscar|texto|busqueda)." $S'
pass_if "pages in React state only for the record's attendance history and the (transient) issues table" '[ "$(grep -rln "useState(1)" $S/app $S/components --include=*.tsx | grep -v spec | sort | tr "\n" " ")" = "$S/app/(admin)/admin/alumnos/ficha/student-attendance.tsx $CM/issues-table.tsx " ]'
pass_if "15 lists offer 25/50/100 rows (13 of F19 + issues table + imports history)" '[ "$(grep -rln "onPageSizeChange={" $S --include=*.tsx | grep -v spec | grep -v components/pagination.tsx | wc -l)" = "15" ]'
pass_if "back links read only a plain query string from sessionStorage" 'grep -qF "/^\\?[\\w%.~+=&-]*$/" $S/lib/layout/list-params.ts'
ss_users="$(grep -rlE 'sessionStorage' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "sessionStorage only for the active site and the lists (search text, back links)" '[ "$ss_users" = "$S/lib/layout/list-params.ts $S/lib/site/site-selection.ts $S/test/list-state.ts " ]' "$ss_users"
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() in the web" '[ "$fetchers" = "$S/lib/api/client.ts " ]'
danger="$(grep -rlE 'dangerouslySetInnerHTML' $S --include='*.tsx' | sort | tr '\n' ' ')"
pass_if "dangerouslySetInnerHTML only in the root layout (THEME_SCRIPT)" '[ "$danger" = "$S/app/layout.tsx " ]'
ls_users="$(grep -rlE 'localStorage' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "localStorage only for the theme, the scanner sound, the sidebar fold and the rows per page" '[ "$ls_users" = "$S/lib/attendance/scanner-sound.ts $S/lib/layout/page-size.ts $S/lib/layout/sidebar.ts $S/lib/theme/theme.ts " ]' "$ls_users"
pass_if "UI colors: only semantic tokens in the new web files (no bg-white / text-white / navy)" '! grep -nE "bg-white|text-white|text-navy-|bg-navy-" $NEW_WEB'
pass_if "e2e tests: no .only, no fixed waits" '! grep -rnE "\.only\(|waitForTimeout" $E2E/tests'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
