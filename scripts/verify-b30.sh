#!/usr/bin/env bash
# =============================================================================
# B30 verification (signed plan catalog of the Panel Acadexy in the site and the installations,
# decision 64), run by the HUMAN from the repo root AFTER `bash apply-b30.sh`:
#   bash scripts/verify-b30.sh 2>&1 | tee verify-b30.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), applies the B30 migration to the DEV database and checks drift,
# rebuilds the TEST database (test:int), runs the api e2e suite on it and, if the panel repo is
# at ~/projects/acadexy-panel (or PANEL_DIR), runs its contract check (ACAT1) against this repo.
# Never calls Cloudflare, Railway or the network (the e2e replace the catalog download).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
MOD=apps/api/src/modules/subscription
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7} "
SITE=apps/site
PANEL_DIR="${PANEL_DIR:-$HOME/projects/acadexy-panel}"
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

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
SVC=$MOD/plan-catalog.service.ts
FN=$SITE/src/server/catalogo.ts
MIG=$DBP/prisma/migrations/20261128000000_b30_plan_catalog/migration.sql

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base 0669471 (F33 closed), B30 applied on top and not committed" '[ "$(git rev-parse --short=7 HEAD)" = 0669471 ] && [ -f docs/modules/b30-plan-catalog.md ] && ! git ls-files --error-unmatch docs/modules/b30-plan-catalog.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B30 FILES AND DOCS"
for f in $SHR/src/catalog.ts $SHR/src/catalog.spec.ts $SVC $MOD/plan-catalog.service.spec.ts $API/src/infra/config/env.catalog.spec.ts \
         $API/test/b30-plan-catalog.e2e-spec.ts $MIG $DBP/test/b30-checks.int.spec.ts $FN $SITE/src/server/catalogo.spec.ts \
         $SITE/src/lib/live-catalog.ts $SITE/src/lib/live-catalog.spec.ts functions/api/catalogo.ts docs/modules/b30-plan-catalog.md scripts/verify-b30.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
for f in $SHR/src/catalog.ts $SVC $FN $SITE/src/lib/live-catalog.ts; do
  n=$(wc -l <"$f"); pass_if "$f < 300 lines ($n)" '[ "$n" -lt 300 ]' "$n"
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b30(-fix[0-9]+)?\.sh|verify-b30(-[a-z0-9]+)?\.log|b30(-fix[0-9]+)?\.patch|security-audit-[bB]30\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(AGENTS\.md|apps/api/\.env\.example|apps/api/src/infra/config/env(\.schema|\.catalog\.spec)\.ts|apps/api/src/modules/notifications/maintenance\.service\.ts|apps/api/src/modules/subscription/(subscription-core\.module|subscription-detail\.service|subscription\.cache\.spec|subscription\.service|trial-limit\.spec|plan-catalog\.service(\.spec)?)\.ts|apps/api/test/(b30-plan-catalog\.e2e-spec|b17-license\.e2e-spec|support/create-test-app|support/subscription)\.ts|apps/site/src/components/(Hero|Pricing|signup/StartSection)\.tsx|apps/site/src/lib/(plans|live-catalog(\.spec)?)\.ts|apps/site/src/server/catalogo(\.spec)?\.ts|functions/api/catalogo\.ts|apps/web/src/app/\(admin\)/admin/mi-plan/(my-plan-screen(\.spec)?|plan-details)\.tsx|apps/web/src/test/subscription-fixtures\.ts|docs/(ARQUITECTURA\.md|deploy/cloudflare-pages\.md|modules/README\.md|modules/b30-plan-catalog\.md)|packages/database/prisma/schema\.prisma|packages/database/prisma/migrations/20261128000000_b30_plan_catalog/migration\.sql|packages/database/test/b30-checks\.int\.spec\.ts|packages/shared/src/(index|notifications|subscription|catalog(\.spec)?)\.ts|scripts/verify-b30\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B30 files changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.55 (B30 note, roadmap row, decision 64; v2.54 kept)" 'grep -q "Versión 2.55" docs/ARQUITECTURA.md && grep -q "Cambios v2.55 (B30)" docs/ARQUITECTURA.md && grep -q "Cambios v2.54 (F33)" docs/ARQUITECTURA.md && grep -q "^| \*\*B30\*\* |" docs/ARQUITECTURA.md && grep -q "^64\. \*\*Precios y topes desde el Panel Acadexy" docs/ARQUITECTURA.md'
pass_if "AGENTS.md + modules README + Cloudflare guide mention B30" 'grep -q "Plan catalog (B30)" AGENTS.md && grep -q "b30-plan-catalog.md" docs/modules/README.md && grep -q "^## Catálogo firmado (B30)" docs/deploy/cloudflare-pages.md && grep -q "Workers KV Storage" docs/deploy/cloudflare-pages.md'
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
for pair in "@alq/api:237" "@alq/shared:230" "@alq/web:826" "@alq/email:16" "@alq/site:59"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: catalog, plan-catalog.service, catalogo and live-catalog specs ran" 'for s in catalog.spec.ts plan-catalog.service.spec.ts catalogo.spec.ts live-catalog.spec.ts env.catalog.spec.ts; do nocolor "$TMP/unit.out" | grep -q "$s" || exit 1; done'
step "build (root)"            pnpm build
pass_if "site build exported (out/index.html)" '[ -s apps/site/out/index.html ]'
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (B30 migration)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or already had 20261128000000_b30_plan_catalog" '! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION + API E2E (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 72; then SUMMARY+=("PASS  test:int all passed, >= 72 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 72, all passed)"); fi
pass_if "int ran b30-checks" 'nocolor "$TMP/out" | grep -q "b30-checks.int.spec.ts"'
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 326; then SUMMARY+=("PASS  api e2e all passed, >= 326 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 326, all passed)"); fi
pass_if "e2e ran b30-plan-catalog, b24-trial-limit and health" 'for s in b30-plan-catalog b24-trial-limit health; do nocolor "$TMP/out" | grep -q "$s.e2e-spec.ts" || exit 1; done'
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
pass_if "signature verified before use (api + site Function)" 'grep -q "verifyCatalogSignature(parsed, publicKey)" $SVC && grep -q "verifyCatalogSignature(parsed, publicKey)" $FN'
pass_if "download: no redirects, timeout, size capped" 'grep -q "redirect: .error." $SVC && grep -q "AbortSignal.timeout" $SVC && grep -q "CATALOG_MAX_LENGTH" $SVC'
pass_if "CATALOG_URL must be https" 'grep -A1 "CATALOG_URL: z" $API/src/infra/config/env.schema.ts | grep -qF "protocol: /^https\$/"'
pass_if "versions only go up (compare-and-set lt)" 'grep -q "catalogVersion: { lt: version }" $SVC'
pass_if "token never logged (api + site)" '! grep -nE "(logger\.[a-z]+|console\.[a-z]+)\(.*token" $SVC $FN'
pass_if "migration: singleton CHECK, ACAT1 regex, RLS on plan_catalog_state" 'grep -q "ENABLE ROW LEVEL SECURITY" $MIG && grep -q "ACAT1" $MIG && grep -qiE "CHECK *\(.?id.? *= *1\)" $MIG'
pass_if "paid limit still from the license first (limitFor + licenseIn)" 'grep -q "return this.limitFor(await this.licenseIn(db))" $MOD/subscription.service.ts && grep -q "trialStudentLimit(): number | null" $MOD/subscription.service.ts'
pass_if "no license, legal, _headers (CSP) or seo changes" 'git diff --quiet HEAD -- packages/shared/src/license.ts packages/shared/src/legal scripts/license apps/site/public/_headers apps/site/src/lib/seo.ts'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "no private key or Cloudflare token in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|cfat_[A-Za-z0-9]{20,}"'
step "pnpm audit --prod"       pnpm audit --prod
fi

if want 7; then
section "7. PANEL CONTRACT CHECK (ACAT1 + ALQL1 against this working tree)"
if [ -f "$PANEL_DIR/scripts/contracts/check-academia-qr.mjs" ]; then
  step "panel @acp/contracts build" pnpm -C "$PANEL_DIR" --filter @acp/contracts build
  step "@alq/shared build"          pnpm --filter @alq/shared build
  step "check-academia-qr.mjs"      node "$PANEL_DIR/scripts/contracts/check-academia-qr.mjs" "$ROOT"
  pass_if "contract 1.1.0: 0 FAIL, catalog sample verified" 'grep -qE "^contract 1\.1\.0 .* 0 FAIL" "$TMP/out" && grep -q "PASS  catalog: academia-qr verifies the sample" "$TMP/out"'
else SUMMARY+=("FAIL  panel repo not found at $PANEL_DIR (set PANEL_DIR)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
