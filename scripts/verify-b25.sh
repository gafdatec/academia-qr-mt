#!/usr/bin/env bash
# =============================================================================
# B25 verification (Acadexy as a product of Gafda E.I.R.L., Resend instead of Mailtrap and legal
# documents version 1.1; decisions 54 and 55), run by the HUMAN from the repo root AFTER
# `bash apply-b25.sh`:
#   bash scripts/verify-b25.sh 2>&1 | tee verify-b25.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile), checks that the DEV database has no drift (B25 has no migration),
# rebuilds the TEST database (test:int) and runs the api e2e suite on it.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
SHR=packages/shared
DBP=packages/database
LEG=packages/shared/src/legal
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
pass_if "base docs(f29) (F29 closed), B25 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(f29)" && [ -f docs/modules/b25-legal-v1-1.md ] && ! git ls-files --error-unmatch docs/modules/b25-legal-v1-1.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B25 FILES AND DOCS"
for f in $LEG/v1-1.ts packages/shared/src/product.ts apps/api/src/infra/mail/resend-provider.ts docs/modules/b25-legal-v1-1.md scripts/verify-b25.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $NF}' | grep -vE '^(apply-b25(-fix[0-9]+)?\.sh|verify-b25\.log|b25(-fix[0-9]+)?\.patch|security-audit-B25\.md|documentos-legales-v1\.1-revision\.pdf)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^((.+/)?\.env\.example|AGENTS\.md|packages/shared/src/(index|product|subscription\.spec)\.ts|packages/shared/src/legal/(v1-1|versions|render|params|versions\.spec|legal\.spec)\.ts|apps/api/src/infra/config/env\.(schema|schema\.spec|mail\.spec|storage\.spec)\.ts|apps/api/src/infra/logger/logger\.options\.spec\.ts|apps/api/src/infra/mail/(mail\.module|mail\.spec|resend-provider|mailtrap-provider)\.ts|apps/api/src/modules/subscription/legal-publications\.spec\.ts|apps/api/test/(b17-license\.e2e-spec|support/create-test-app|support/subscription)\.ts|apps/site/src/(components/Footer\.tsx|content/site(\.spec)?\.ts)|apps/web/src/app/\(admin\)/admin/mi-plan/(academy-profile-dialog|activate-license-dialog|contract-cards|plan-details|my-plan-screen\.spec)\.tsx|apps/web/src/lib/(api/errors|billing/debt-reminders(\.spec)?|email-outbox/labels|subscription/academy-profile-form)\.ts|scripts/(verify-b25\.sh|b14/compose\.yml)|docs/(ARQUITECTURA\.md|BRANDING\.md|deploy/railway\.md|modules/b25-legal-v1-1\.md))$' | grep -v '^$' || true)"
pass_if "only product, mail (Resend), legal 1.1, Mi plan / site texts, specs, verify, docs and .env.example changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.46 (B25 note, roadmap row, decisions 54 and 55; v2.45 kept)" 'grep -q "Versión 2.46" docs/ARQUITECTURA.md && grep -q "Cambios v2.46 (B25)" docs/ARQUITECTURA.md && grep -q "Cambios v2.45 (F29)" docs/ARQUITECTURA.md && grep -q "Implementado en B25" docs/ARQUITECTURA.md && grep -q "^54\. \*\*Documentos legales 1.1" docs/ARQUITECTURA.md && grep -q "^55\. \*\*Acadexy, producto de Gafda E.I.R.L., y Resend" docs/ARQUITECTURA.md'
pass_if "railway.md: Resend (variables and DNS) and contacto@acadexy.app" 'grep -q "RESEND_API_KEY" docs/deploy/railway.md && grep -q "notificaciones.acadexy.app" docs/deploy/railway.md && grep -q "Cloudflare Email Routing" docs/deploy/railway.md && ! grep -q "MAILTRAP_API_TOKEN" docs/deploy/railway.md'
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
for pair in "@alq/api:226" "@alq/shared:216" "@alq/web:818" "@alq/email:16" "@alq/site:17"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: versions, legal, legal-publications, mail and env.mail specs ran" 'for f in versions.spec.ts legal.spec.ts legal-publications.spec.ts mail.spec.ts env.mail.spec.ts; do nocolor "$TMP/unit.out" | grep -q "$f" || exit 1; done'
step "build (root)"            pnpm build
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (no migration in B25: no drift)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy: nothing new to apply (or the earlier ones)" '! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION + API E2E (TEST database)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 70; then SUMMARY+=("PASS  test:int all passed, >= 70 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 70, all passed)"); fi
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 321; then SUMMARY+=("PASS  api e2e all passed, >= 321 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 321, all passed)"); fi
pass_if "e2e ran b18-legal-versions and b17-license" 'nocolor "$TMP/out" | grep -q "b18-legal-versions.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b17-license.e2e-spec.ts"'
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
pass_if "1.0 of every document untouched (terms.ts, dpa.ts, privacy.ts, 1.0 hashes)" 'git diff --quiet HEAD -- $LEG/terms.ts $LEG/dpa.ts $LEG/privacy.ts && [ "$(git diff HEAD -- $LEG/versions.spec.ts | grep -cE "^-.*@1\.0")" = 0 ]'
pass_if "1.1 pinned for the three documents, effective 2027-01-01" '[ "$(grep -cE "^  .(terms|dpa|privacy)@1\.1.: ." $LEG/versions.spec.ts)" = 3 ] && grep -q "V1_1_EFFECTIVE_FROM = .2027-01-01." $LEG/v1-1.ts'
pass_if "80, 15, Acadexy and Resend location come from variables in the 1.1 bodies" 'grep -q "plan.trialStudents.: String(TRIAL_STUDENT_LIMIT)" $LEG/render.ts && grep -q "plan.trialDeleteDays.: String(UNPAID_TRIAL_DELETE_DAYS)" $LEG/render.ts && [ "$(grep -o "{{plan.trialDeleteDays}}" $LEG/v1-1.ts | wc -l)" -ge 3 ] && grep -q "{{plan.trialStudents}} alumnos" $LEG/v1-1.ts && grep -q "{{provider.productName}}" $LEG/v1-1.ts && grep -q "{{terms.resendLocation}}" $LEG/v1-1.ts && ! grep -qE "\*\*15 días|máximo de 80" $LEG/v1-1.ts'
pass_if "contact and company come from PRODUCT (no gafdatec@gmail.com in code)" 'grep -q "email: .contacto@acadexy.app." packages/shared/src/product.ts && [ -z "$(git grep -n "gafdatec@gmail.com" -- apps packages || true)" ] && grep -q "default(PRODUCT.email)" apps/api/src/infra/config/env.schema.ts && grep -q "email: PRODUCT.email" $LEG/params.ts'
pass_if "Mailtrap is gone from the code and .env.example (only Resend or log)" '[ ! -f apps/api/src/infra/mail/mailtrap-provider.ts ] && [ -z "$(git grep -n "MAILTRAP_\|mailtrap-sandbox" -- apps packages scripts/b14 ":(glob)**/.env.example" ":(glob).env.example" || true)" ] && grep -q "z.enum(\[.log., .resend.\])" apps/api/src/infra/config/env.schema.ts && grep -q "must be resend in production" apps/api/src/infra/config/env.schema.ts'
pass_if "Resend: outbox id as Idempotency-Key, bounded timeout, no address in errors" 'grep -q "Idempotency-Key.: .outbox-\${message.outboxId}" apps/api/src/infra/mail/resend-provider.ts && grep -q "AbortSignal.timeout(TIMEOUT_MS)" apps/api/src/infra/mail/resend-provider.ts && grep -q "safeReason(" apps/api/src/infra/mail/resend-provider.ts'
pass_if "no database or dependency changes" 'git diff --quiet HEAD -- packages/database package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
