#!/usr/bin/env bash
# =============================================================================
# B37 + F39 verification (debt reminders by WhatsApp with wa.me; decision 75), run by the
# HUMAN from the repo root AFTER `bash apply-b37.sh`:
#   bash scripts/verify-b37.sh 2>&1 | tee verify-b37.log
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
WEB=apps/web
MOD=apps/api/src/modules/whatsapp-reminders
MIG=20261215000000_b37_whatsapp_reminders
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
echo; git log --oneline -3; echo; git status --short | head -n 80
pass_if "F38 closed in HEAD, B37 applied on top and not committed" 'git cat-file -e HEAD:docs/modules/f38-loading-install.md && [ -f docs/modules/b37-whatsapp-reminders.md ] && ! git ls-files --error-unmatch docs/modules/b37-whatsapp-reminders.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B37 + F39 FILES AND STATIC CHECKS"
for f in $SHR/src/whatsapp-reminders.ts $SHR/src/whatsapp-reminders.spec.ts $DBP/prisma/migrations/$MIG/migration.sql $DBP/test/b37-checks.int.spec.ts \
         $MOD/whatsapp-reminders.controller.ts $MOD/whatsapp-reminders.service.ts $MOD/whatsapp-settings.service.ts $MOD/debtors.service.ts $MOD/whatsapp.db.ts $MOD/whatsapp-message.ts $MOD/whatsapp-message.spec.ts \
         $API/test/b37-whatsapp-reminders.e2e-spec.ts $WEB/src/lib/billing/whatsapp.ts $WEB/src/lib/billing/whatsapp-api.ts $WEB/src/lib/billing/whatsapp.spec.ts \
         $WEB/src/components/billing/whatsapp-reminder-button.tsx $WEB/src/components/billing/whatsapp-reminders.spec.tsx "$WEB/src/app/(admin)/admin/pagos/debtors-panel.tsx" "$WEB/src/app/(admin)/admin/pagos/whatsapp-template-dialog.tsx" \
         apps/e2e/tests/f39.spec.ts docs/modules/b37-whatsapp-reminders.md docs/modules/f39-whatsapp-reminders.md scripts/verify-b37.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "migration: both tables with RLS, append-only trigger, singleton row" 'm=$DBP/prisma/migrations/$MIG/migration.sql; grep -q "whatsapp_settings ENABLE ROW LEVEL SECURITY" $m && grep -q "charge_reminders ENABLE ROW LEVEL SECURITY" $m && grep -q "charge_reminders_immutable_upd" $m && grep -q "INSERT INTO public.whatsapp_settings (id) VALUES (1);" $m'
pass_if "no applied migration edited" 'git diff --quiet HEAD -- $DBP/prisma/migrations'
pass_if "routes: settings PUT is academy.write, the rest billing.remind" 'c=$MOD/whatsapp-reminders.controller.ts; [ "$(grep -c "@Permission(.billing., .remind.)" $c)" = 4 ] && [ "$(grep -c "@Permission(.academy., .write.)" $c)" = 1 ] && [ "$(grep -c "@RateLimit" $c)" = 4 ]'
pass_if "audit and reminder rows never carry phone or text" '! sed -n "/action: .WHATSAPP_REMINDER./,/meta,/p" $MOD/whatsapp-reminders.service.ts | grep -v "//" | grep -qiE "phone|message|whatsapp:" && ! sed -n "/chargeReminder.createMany/,/skipDuplicates/p" $MOD/whatsapp-reminders.service.ts | grep -qiE "phone|message"'
pass_if "families never see the counter (toChargeDto staff flag)" 'grep -q "reminderCount: staff ? row._count.reminders : 0," $API/src/modules/billing/billing.mapper.ts && [ "$(grep -c "toChargeDto(c, today, staff)" $API/src/modules/billing/student-account.service.ts)" = 2 ]'
pass_if "web never builds wa.me links itself; link opens in a new tab safely" '[ -z "$(grep -rl "https://wa\.me" $WEB/src --include=*.ts --include=*.tsx | grep -v "\.spec\." | grep -v "test/" | grep -v "lib/subscription/upgrade.ts")" ] && grep -q "rel=\"noopener noreferrer\"" $WEB/src/components/billing/whatsapp-reminder-button.tsx'
pass_if "texts never say the reminder was sent (enviado)" '! cat $WEB/src/lib/billing/whatsapp.ts $WEB/src/components/billing/whatsapp-reminder-button.tsx "$WEB/src/app/(admin)/admin/pagos/debtors-panel.tsx" | grep -vE "^\s*(\*|//)" | grep -n "enviad"'
pass_if "e2e f39 in the desktop testMatch" 'grep -q "|f39|" apps/e2e/playwright.config.ts'
pass_if "files under 300 lines" 'for f in $SHR/src/whatsapp-reminders.ts $MOD/*.ts $WEB/src/lib/billing/whatsapp*.ts $WEB/src/components/billing/whatsapp-reminder-button.tsx "$WEB/src/app/(admin)/admin/pagos/debtors-panel.tsx" "$WEB/src/app/(admin)/admin/pagos/whatsapp-template-dialog.tsx"; do case "$f" in *.spec.ts) continue;; esac; [ $(wc -l <"$f") -lt 300 ] || exit 1; done'
pass_if "ARQUITECTURA v2.67 (note, roadmap B37/F39, decision 75; v2.66 kept)" 'grep -q "Versión 2.67" docs/ARQUITECTURA.md && grep -q "Cambios v2.67 (B37 + F39)" docs/ARQUITECTURA.md && grep -q "Cambios v2.66 (F38)" docs/ARQUITECTURA.md && grep -q "^| \*\*B37\*\* |" docs/ARQUITECTURA.md && grep -q "^| \*\*F39\*\* |" docs/ARQUITECTURA.md && grep -q "^75\. \*\*Recordatorio de cobro por WhatsApp" docs/ARQUITECTURA.md'
pass_if "modules README and AGENTS mention B37/F39" 'grep -q "b37-whatsapp-reminders.md" docs/modules/README.md && grep -q "f39-whatsapp-reminders.md" docs/modules/README.md && grep -q "WhatsApp reminders (B37/F39, decision 75)" AGENTS.md'
allowed='^(AGENTS\.md|docs/(ARQUITECTURA\.md|modules/README\.md|modules/(b37|f39)-whatsapp-reminders\.md)|scripts/verify-b37\.sh|packages/shared/src/(whatsapp-reminders(\.spec)?|auth|billing-dto|errors|index)\.ts|packages/database/prisma/(schema\.prisma|migrations/20261215000000_b37_whatsapp_reminders/migration\.sql)|packages/database/test/b37-checks\.int\.spec\.ts|apps/api/src/(app\.module|common/errors/problem\.mapper|modules/billing/(billing\.mapper|student-account\.service))\.ts|apps/api/src/modules/whatsapp-reminders/.*|apps/api/test/b37-whatsapp-reminders\.e2e-spec\.ts|apps/web/src/.*|apps/e2e/(playwright\.config\.ts|tests/f39\.spec\.ts)|b37(-fix[0-9]+)?\.patch|apply-b37(-fix[0-9]+)?\.sh|verify-b37\.log|security-audit-[bB]37\.md)$'
outside="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
pass_if "only B37/F39 files changed" '[ -z "$outside" ]' "$(echo "$outside" | tr '\n' ' ')"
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
for pair in "@alq/api:266" "@alq/shared:279" "@alq/web:915"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
pass_if "unit: whatsapp specs ran (shared, api, web)" 'for s in whatsapp-reminders.spec.ts whatsapp-message.spec.ts whatsapp.spec.ts whatsapp-reminders.spec.tsx; do nocolor "$TMP/unit.out" | grep -q "$s" || exit 1; done'
step "build (root)"            pnpm build
step "e2e specs typecheck"     bash -c "pnpm --filter @alq/e2e exec tsc --noEmit && echo typecheck ok"
fi

if want 4; then
section "4. DOCKER + DEV DATABASE (B37 migration)"
step "docker compose up (--wait healthy)" pnpm db:up
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied or already had $MIG" '! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 5; then
section "5. DATABASE INTEGRATION (TEST database, rebuilt)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 82; then SUMMARY+=("PASS  test:int all passed, >= 82 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 82, all passed)"); fi
pass_if "int ran b37-checks" 'nocolor "$TMP/out" | grep -q "b37-checks.int.spec.ts"'
fi

if want 6; then
section "6. API E2E (whole suite on the TEST database)"
step "api test:e2e"            env DATABASE_URL="$TEST_DB_URL" DIRECT_URL="$TEST_DB_URL" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 353; then SUMMARY+=("PASS  api e2e all passed, >= 353 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 353, all passed)"); fi
pass_if "e2e ran b37-whatsapp-reminders and b13-debt-reminders" 'nocolor "$TMP/out" | grep -q "b37-whatsapp-reminders.e2e-spec.ts" && nocolor "$TMP/out" | grep -q "b13-debt-reminders.e2e-spec.ts"'
fi

if want 7; then
section "7. STATIC SAFETY CHECKS"
pass_if "no dependency changes (lockfile untouched)" 'git diff --quiet HEAD -- pnpm-lock.yaml pnpm-workspace.yaml package.json apps/*/package.json packages/*/package.json'
pass_if "no eval / new Function / dangerouslySetInnerHTML / secrets in the diff" '! { git diff HEAD; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-b37\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -nE "^\+?.*(eval\(|new Function|dangerouslySetInnerHTML)" && ! { git diff HEAD; git ls-files -o --exclude-standard | grep -vE "\.log$|verify-b37\.sh$" | xargs -r -d "\n" cat; } 2>/dev/null | grep -qE "BEGIN [A-Z ]*PRIVATE KEY|re_[A-Za-z0-9]{20,}"'
pass_if "raw SQL only with Prisma tagged templates (no \$queryRawUnsafe)" '! grep -rn "queryRawUnsafe\|executeRawUnsafe" $MOD'
pnpm audit --prod >"$TMP/audit" 2>&1; audit_code=$?
tail -n 3 "$TMP/audit"
if [ "$audit_code" -eq 0 ]; then SUMMARY+=("PASS  pnpm audit --prod")
else SUMMARY+=("WARN  pnpm audit --prod: $(grep -E 'vulnerabilit(y|ies) found|Severity:' "$TMP/audit" | tr '\n' ' ') (existing packages, not B37)"); fi
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
