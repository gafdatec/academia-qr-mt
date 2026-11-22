#!/usr/bin/env bash
# =============================================================================
# F22 verification (subscription screens: "Mi plan", license activation with the legal documents,
# billing and contract data, plan banner and "service suspended" screen; web plus the audit F22-A
# API fix: masked documents for GENERAL_ADMIN, legal preview SYSTEM_ADMIN only; decision 39), run by the HUMAN from the repo root:
#   bash scripts/verify-f22.sh 2>&1 | tee verify-f22.log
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
E2E_TESTS=49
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

MP="$S/app/(admin)/admin/mi-plan"
SUBL="$S/lib/subscription"
SUBC="$S/components/subscription"
NEW_WEB="$MP/page.tsx $MP/my-plan-screen.tsx $MP/plan-status-card.tsx $MP/plan-details.tsx $MP/contract-cards.tsx $MP/activate-license-dialog.tsx $MP/accept-legal-dialog.tsx $MP/academy-profile-dialog.tsx $MP/my-plan-screen.spec.tsx $SUBL/labels.ts $SUBL/subscription-api.ts $SUBL/academy-profile-form.ts $SUBL/upgrade.ts $SUBL/subscription.spec.ts $SUBC/subscription-gate.tsx $SUBC/subscription-gate.spec.tsx $SUBC/legal-document-view.tsx $SUBC/legal-acceptance-fields.tsx $S/test/subscription-fixtures.ts"

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker --version 2>&1 | head -1)"
echo; git log --oneline -3 | cut -c1-100; echo; git status --short
pass_if "base is the B17 close commit (HEAD = test(b17) ce2777f) with F22 applied on top" '[ "$(git rev-parse --short=7 HEAD)" = "ce2777f" ] && [ -f "$MP/my-plan-screen.tsx" ] && ! git ls-files --error-unmatch "$MP/my-plan-screen.tsx" >/dev/null 2>&1' "$(git log -1 --format='%h %s' | cut -c1-60)"
fi

if want 2; then
section "2. F22 FILES + DOCS"
for f in $NEW_WEB $E2E/tests/my-plan.spec.ts $E2E/src/system-admin.ts docs/modules/f22-subscription-screens.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.31 (F22 note, older notes kept, decision 39, roadmap row)" 'grep -q "Versión 2.31" docs/ARQUITECTURA.md && grep -q "Cambios v2.31 (F22)" docs/ARQUITECTURA.md && grep -q "Cambios v2.30 (B17)" docs/ARQUITECTURA.md && grep -q "Cambios v2.29 (F21)" docs/ARQUITECTURA.md && grep -q "^39\. \*\*Pantallas del plan" docs/ARQUITECTURA.md && grep -q "^38\. \*\*Clientes sin RUC" docs/ARQUITECTURA.md && grep -q "^| \*\*F22\*\* | .*Implementado en F22" docs/ARQUITECTURA.md'
pass_if "F22 module doc IN REVIEW; AGENTS.md has the F22 plan convention (F21 one kept); railway.md points to Mi plan" 'grep -q "Status: IN REVIEW" docs/modules/f22-subscription-screens.md && grep -q "Plan (F22)" AGENTS.md && grep -q "Scanner (F21)" AGENTS.md && grep -q "Activar licencia\" (F22)" docs/deploy/railway.md'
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
for pair in "@alq/api:182" "@alq/shared:189" "@alq/web:755" "@alq/email:8" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in subscription.spec.ts my-plan-screen.spec.tsx subscription-gate.spec.tsx admin-nav.spec.ts admin-shell.spec.tsx contrast.spec.ts; do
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
pass_if "no drift (empty migration): F22 has no schema change" 'grep -q "This is an empty migration" "$TMP/out"'
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 59; then SUMMARY+=("PASS  test:int all passed, >= 59 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 59, all passed)"); fi
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 299; then SUMMARY+=("PASS  api e2e all passed, >= 299 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 299, all passed)"); fi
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
  for t in "administrador del sistema: ve la prueba gratis, los planes y la activación" "ve el estado del plan sin activar ni ver datos de facturación" "administrador del sistema: revisa y carga el Excel de la plantilla" "escáner con la cámara del celular: registra la asistencia"; do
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
ALLOWED='^(apps/web/src/|apps/e2e/tests/(my-plan|imports|reader|scanner)\.spec\.ts$|apps/e2e/src/system-admin\.ts$|apps/api/src/modules/subscription/(academy-profile\.service|subscription\.controller|legal\.controller)\.ts$|apps/api/test/b17-license\.e2e-spec\.ts$|apps/e2e/playwright\.config\.ts$|docs/|AGENTS\.md$|scripts/verify-f22\.sh$|verify-f22\.log$|apply-f22\.sh$|lefthook\.yml$)'
pass_if "changes only in the web, the audit F22-A API fix, the my-plan/imports/reader/scanner e2e specs + helper, docs, AGENTS.md and the verify script" '[ -z "$(git status --porcelain --untracked-files=all | awk "{print \$NF}" | grep -vE "$ALLOWED")" ]' "$(git status --porcelain --untracked-files=all | awk '{print $NF}' | grep -vE "$ALLOWED" | tr '\n' ' ')"
pass_if "API: only the audit F22-A fix (3 subscription files + b17-license e2e); no shared, schema, migration, dependency or config changes" 'git diff --quiet HEAD -- packages package.json pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json biome.json turbo.json .github docker apps/web/next.config.ts && [ -z "$(git ls-files -o --exclude-standard packages $API)" ] && [ "$(git diff --name-only HEAD -- $API | sort | tr "\n" " ")" = "$API/src/modules/subscription/academy-profile.service.ts $API/src/modules/subscription/legal.controller.ts $API/src/modules/subscription/subscription.controller.ts $API/test/b17-license.e2e-spec.ts " ]'
pass_if "audit F22-A: GENERAL_ADMIN gets masked documents; legal preview is SYSTEM_ADMIN only (legal.read)" 'grep -q "maskDocument(rest.documentNumber)" $API/src/modules/subscription/academy-profile.service.ts && grep -q "this.profiles.get(can(ctx.role, .academy., .write.))" $API/src/modules/subscription/subscription.controller.ts && grep -B2 -A2 "@Get(.preview.)" $API/src/modules/subscription/legal.controller.ts | grep -q "@Permission(.legal., .read.)" && grep -q "documentNumber: .\*\*\*\*\*\*\*\*086." $API/test/b17-license.e2e-spec.ts'
pass_if "playwright.config: only my-plan added to the desktop project (line wrapped by Biome)" '[ "$(git diff HEAD --numstat -- $E2E/playwright.config.ts | cut -f1,2)" = "$(printf "2\t1")" ] && grep -q "(auth|billing|f15|f16|imports|reports|layout|wide|dialogs|reader|my-plan)" $E2E/playwright.config.ts'
pass_if "reader.spec waits for the offline copy before typing; scanner.spec expects the real label (Tardanza)" '[ "$(grep -c "await rosterReady(page);" $E2E/tests/reader.spec.ts)" = "2" ] && grep -q "(Presente|Tardanza) · " $E2E/tests/scanner.spec.ts && ! grep -q "(Presente|Tarde) · " $E2E/tests/scanner.spec.ts'
pass_if "imports.spec: only the system admin helper moved to src/system-admin.ts" 'grep -q "export async function systemAdminPage" $E2E/src/system-admin.ts && grep -q "from .../src/system-admin.;" $E2E/tests/imports.spec.ts && ! grep -q "async function systemAdminPage" $E2E/tests/imports.spec.ts'
pass_if "Mi plan in the nav for every staff role (subscription.read); only Mi plan stays open while suspended" 'grep -q "href: ./admin/mi-plan." $S/lib/navigation/admin-nav.ts && grep -q "resource: .subscription., action: .read." $S/lib/navigation/admin-nav.ts && grep -q "isNavItemActive(pathname, MY_PLAN_HREF)" $SUBC/subscription-gate.tsx'
pass_if "gate off with the offline session; 402 re-reads the status without a loop" 'grep -q "enabled={!offlineSession}" $S/components/shell/admin-shell.tsx && grep -q "planCheck && error.code === .SUBSCRIPTION_SUSPENDED." $S/lib/query-client.ts && grep -q "root !== queryKeys.subscription.all\[0\]" $S/lib/query-client.ts'
pass_if "activation sends the SHA-256 of what was shown; license text never stored or logged" 'grep -q "contentHash: d.contentHash" $SUBC/legal-acceptance-fields.tsx && ! grep -rnE "localStorage|sessionStorage|indexedDB|console\." $MP $SUBL $SUBC'
pass_if "subscription data never travels with x-site-id" '! grep -n "siteId" $SUBL/subscription-api.ts'
pass_if "upgrade and copy links open in a new tab with noopener" '[ "$(grep -c "target=\"_blank\"" $MP/plan-details.tsx $MP/contract-cards.tsx | awk -F: "{s+=\$2} END {print s}")" = "$(grep -c "rel=\"noopener noreferrer\"" $MP/plan-details.tsx $MP/contract-cards.tsx | awk -F: "{s+=\$2} END {print s}")" ]'
pass_if "catalog shows prices with IGV in integer cents; upgrade requests only for higher plans (or the trial)" 'grep -q "moneyToCents(price) \* (100 + IGV_PERCENT)" $SUBL/upgrade.ts && grep -q "al mes con IGV" $MP/plan-details.tsx && grep -q "upgrade: .Mejorar a." $MP/plan-details.tsx && grep -q "hire: .Contratar." $MP/plan-details.tsx && ! grep -q "downgrade: " $MP/plan-details.tsx'
pass_if "license history marks in force / about to end / expired / replaced" 'grep -q "Vigente" $SUBL/upgrade.ts && grep -q "Vencida · en gracia" $SUBL/upgrade.ts && grep -q "Reemplazada" $SUBL/upgrade.ts && grep -q "licenseBadge(l, i === 0" $MP/plan-details.tsx'
pass_if "B17 error codes have Spanish messages" '( for c in SUBSCRIPTION_SUSPENDED PLAN_STUDENT_LIMIT LICENSE_INVALID LICENSE_INSTANCE_MISMATCH LICENSE_OUTDATED LICENSE_CUSTOMER_MISMATCH LICENSE_NOT_CONFIGURED ACADEMY_PROFILE_REQUIRED LEGAL_DOCUMENT_CHANGED LEGAL_ACCEPTANCE_REQUIRED LEGAL_TEMPLATE_INCOMPLETE; do grep -q "^  $c:" $S/lib/api/errors.ts || exit 1; done )'
ls_users="$(grep -rlE 'localStorage' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "localStorage users unchanged - nothing new stored" '! git diff HEAD -U0 -- $S | grep -E "^\+" | grep -q "localStorage\." ' "$ls_users"
pass_if "UI colors: only semantic tokens in the new web files" '! grep -nE "bg-white|text-white|text-navy-|bg-navy-|text-brand-|bg-brand-" $NEW_WEB'
pass_if "e2e tests: no .only, no fixed waits" '! grep -rnE "\.only\(|waitForTimeout" $E2E/tests'
fetchers="$(grep -rlE '(^|[^A-Za-z.])fetch\(' $S --include='*.ts' --include='*.tsx' | grep -v '\.spec\.' | grep -v "^$S/test/" | sort | tr '\n' ' ')"
pass_if "only lib/api/client.ts calls fetch() in the web" '[ "$fetchers" = "$S/lib/api/client.ts " ]'
danger="$(grep -rlE 'dangerouslySetInnerHTML' $S --include='*.tsx' | grep -v '\.spec\.' | sort | tr '\n' ' ')"
pass_if "dangerouslySetInnerHTML only in the root layout and the legal text (escaped by legalMarkdownToHtml)" '[ "$danger" = "$S/app/layout.tsx $SUBC/legal-document-view.tsx " ] && grep -q "legalMarkdownToHtml(doc.content)" $SUBC/legal-document-view.tsx'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
