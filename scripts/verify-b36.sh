#!/usr/bin/env bash
# =============================================================================
# B36 verification (prices WITH IGV: S/ 69 · 119 · 179, PRICES_INCLUDE_IGV = true, ACAT1
# pricesIncludeIgv boolean; decision 73), run by the HUMAN from the repo root AFTER
# `bash apply-b36.sh`:
#   bash scripts/verify-b36.sh 2>&1 | tee verify-b36.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), rebuilds the TEST database (test:int) and runs the whole api e2e
# suite on it. Never touches the development or demo databases. Never calls the network
# (except pnpm install / audit).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7} "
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


if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "F36 closed in HEAD, B36 applied on top and not committed" 'git cat-file -e HEAD:docs/modules/f36-my-plan.md && [ -f docs/modules/b36-prices-with-igv.md ] && ! git ls-files --error-unmatch docs/modules/b36-prices-with-igv.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B36 FILES AND DOCS"
for f in $SHR/src/subscription.ts $SHR/src/catalog.ts $SHR/src/legal/params.ts docs/modules/b36-prices-with-igv.md scripts/verify-b36.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b36(-fix[0-9]+)?\.sh|verify-b36(-[a-z0-9]+)?\.log|b36(-fix[0-9]+)?\.patch|security-audit-[bB]36\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
allowed='^(packages/shared/src/(subscription|catalog|subscription\.spec|catalog\.spec)\.ts|packages/shared/src/legal/(params|legal\.spec)\.ts|apps/api/test/(b17-subscription|b30-plan-catalog)\.e2e-spec\.ts|apps/api/test/support/subscription\.ts|apps/site/src/(lib/(plans|seo|live-catalog)\.spec|server/catalogo\.spec|server/catalogo|lib/live-catalog)\.ts|apps/web/src/(test/subscription-fixtures\.ts|lib/subscription/subscription\.spec\.ts|components/subscription/legal-update-dialog\.spec\.tsx|app/\(admin\)/admin/(mi-plan/my-plan-screen|alumnos/ficha/student-enrollments)\.spec\.tsx)|apps/e2e/tests/my-plan\.spec\.ts|AGENTS\.md|docs/(ARQUITECTURA\.md|modules/README\.md|modules/b36-prices-with-igv\.md)|scripts/verify-b36\.sh)$'
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE "$allowed" | grep -v '^$' || true)"
pass_if "only B36 files changed" '[ -z "$outside" ]' "$outside"
pass_if "built-in REGULAR catalog with IGV: 89/890, 149/1490, 229/2290" 'grep -q "monthlyPrice: .89.00., annualPrice: .890.00." $SHR/src/subscription.ts && grep -q "monthlyPrice: .149.00." $SHR/src/subscription.ts && grep -q "annualPrice: .2290.00." $SHR/src/subscription.ts'
pass_if "founders offer: signed only, shown only while slots are left" 'grep -q "offer: CatalogOfferSchema.optional()," $SHR/src/catalog.ts && grep -q "if (!o || o.taken >= o.slots) return null;" $SHR/src/catalog.ts && grep -q "offer: catalogOfferOf(payload)," apps/site/src/server/catalogo.ts && grep -q "offer: readOffer(a.offer)," apps/site/src/lib/live-catalog.ts && grep -q "offer: null," apps/site/src/lib/live-catalog.ts'
pass_if "PRICES_INCLUDE_IGV = true" 'grep -q "^export const PRICES_INCLUDE_IGV = true;" $SHR/src/subscription.ts'
pass_if "ACAT1 pricesIncludeIgv is a boolean; readers show totals" 'grep -q "pricesIncludeIgv: z.boolean()," $SHR/src/catalog.ts && [ "$(grep -c "catalogTotalCents(payload" $SHR/src/catalog.ts)" = 3 ]'
pass_if "terms say the prices include IGV" 'grep -q "pricesIgv: .incluyen el IGV (18 %)" $SHR/src/legal/params.ts'
pass_if "no published legal template edited" 'git diff --quiet HEAD -- $SHR/src/legal/terms.ts $SHR/src/legal/dpa.ts $SHR/src/legal/privacy.ts $SHR/src/legal/v1-1.ts $SHR/src/legal/versions.spec.ts'
pass_if "ARQUITECTURA v2.64 (B36 note, roadmap row, decision 73; v2.63 kept)" 'grep -q "Versión 2.64" docs/ARQUITECTURA.md && grep -q "Cambios v2.64 (B36)" docs/ARQUITECTURA.md && grep -q "Cambios v2.63 (F36)" docs/ARQUITECTURA.md && grep -q "^| \*\*B36\*\* |" docs/ARQUITECTURA.md && grep -q "^73\. \*\*Precios con IGV incluido" docs/ARQUITECTURA.md'
pass_if "modules README and AGENTS mention B36" 'grep -q "b36-prices-with-igv.md" docs/modules/README.md && grep -q "B36 (decision 73)" AGENTS.md'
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
for pair in "@alq/database:15" "@alq/api:262" "@alq/shared:253" "@alq/web:861" "@alq/email:16" "@alq/site:100"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: catalog.spec and my-plan-screen.spec ran" 'nocolor "$TMP/unit.out" | grep -q "catalog.spec.ts" && nocolor "$TMP/unit.out" | grep -q "my-plan-screen.spec.tsx"'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER (no migration in B36)"
step "docker compose up (--wait healthy)" pnpm db:up
pass_if "no migration or schema change" '[ -z "$(git status --short --untracked-files=all -- $DBP/prisma/migrations $DBP/prisma/schema.prisma)" ]'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database, rebuilt)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 78; then SUMMARY+=("PASS  test:int all passed, >= 78 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 78, all passed)"); fi
fi

if want 6; then
section "6. API E2E (whole suite on the TEST database)"
step "api test:e2e"            env DATABASE_URL="$TEST_DB_URL" DIRECT_URL="$TEST_DB_URL" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 347; then SUMMARY+=("PASS  api e2e all passed, >= 347 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 347, all passed)"); fi
pass_if "e2e ran b17-subscription and b30-plan-catalog" 'nocolor "$TMP/out" | grep -q "b17-subscription.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b30-plan-catalog.e2e-spec.ts"'
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "no dependency changes (lockfile untouched)" 'git diff --quiet HEAD -- pnpm-lock.yaml pnpm-workspace.yaml package.json apps/*/package.json packages/*/package.json'
pass_if "no eval / new Function / secrets in the diff" '! git diff HEAD | grep -nE "^\+.*(eval\(|new Function)" && ! { git diff HEAD; git ls-files -o --exclude-standard | grep -v "\.log$" | xargs -r cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|cfat_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}"'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B36)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
