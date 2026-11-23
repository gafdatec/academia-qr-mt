#!/usr/bin/env bash
# =============================================================================
# B21 verification (email sender per academy, decision 45), run by the HUMAN from the repo root
# AFTER `bash apply-b21.sh`:
#   bash scripts/verify-b21.sh 2>&1 | tee verify-b21.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile) and runs the api e2e suite on the TEST database.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
EML=packages/email
DBP=packages/database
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
pass_if "base docs(f24) (F24 closed), B21 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(f24)" && [ -f docs/modules/b21-mail-sender.md ] && ! git ls-files --error-unmatch docs/modules/b21-mail-sender.md >/dev/null 2>&1'
fi

if want 2; then
section "2. B21 FILES AND DOCS"
for f in $EML/src/layout.tsx $EML/src/render.tsx $EML/src/reply-footer.spec.ts \
         $API/src/infra/config/env.mail.spec.ts $API/src/infra/mail/mail-dispatcher.service.ts \
         docs/modules/b21-mail-sender.md scripts/verify-b21.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-b21(-fix[0-9]+)?\.sh|verify-b21\.log|b21(-fix[0-9]+)?\.patch|security-audit-B21\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(packages/email/src/(layout\.tsx|render\.tsx|reply-footer\.spec\.ts)|apps/api/src/infra/(mail/mail-dispatcher\.service\.ts|config/env\.mail\.spec\.ts|config/env\.schema\.ts)|apps/api/\.env\.example|scripts/verify-b21\.sh|docs/(ARQUITECTURA\.md|BRANDING\.md|deploy/railway\.md|modules/b21-mail-sender\.md))$' | grep -v '^$' || true)"
pass_if "only the email footer, one dispatcher line, two specs, .env.example, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.37 (B21 note, roadmap row, decision 45, 29 points to 45; v2.36 kept)" 'grep -q "Versión 2.37" docs/ARQUITECTURA.md && grep -q "Cambios v2.37 (B21)" docs/ARQUITECTURA.md && grep -q "Cambios v2.36 (F24)" docs/ARQUITECTURA.md && grep -q "Implementado en B21" docs/ARQUITECTURA.md && grep -q "^45\. \*\*Correo por academia" docs/ARQUITECTURA.md && grep -q "desde B21 ver la decisión 45" docs/ARQUITECTURA.md'
pass_if "railway.md: MAIL_FROM on the shared subdomain + MAIL_REPLY_TO row" 'grep -q "| \`MAIL_REPLY_TO\` |" docs/deploy/railway.md && grep -q "academia-x@notificaciones.example.com" docs/deploy/railway.md && ! grep -q "| \`MAIL_FROM\` | \`Academia Demo <support@academia.example.com>\` |" docs/deploy/railway.md'
pass_if "railway.md §5: one subdomain for every academy, new academy touches no DNS" 'grep -q "un solo subdominio de envío para todas las academias" docs/deploy/railway.md && grep -q "Academia nueva:\*\* no se toca el DNS" docs/deploy/railway.md'
pass_if "railway.md §8: four crons, no cron-email checkbox" 'grep -q "los \*\*cuatro\*\* cron" docs/deploy/railway.md && ! grep -q "\[ \] \`cron-email\`" docs/deploy/railway.md && ! grep -q "cinco" docs/deploy/railway.md'
pass_if "BRANDING.md step 3 mentions MAIL_REPLY_TO" 'grep -q "MAIL_REPLY_TO" docs/BRANDING.md'
pass_if "apps/api/.env.example documents MAIL_REPLY_TO" 'grep -q "MAIL_REPLY_TO" $API/.env.example'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/landing/out apps/*/dist \
       packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:207" "@alq/shared:201" "@alq/web:786" "@alq/email:16" "@alq/database:3"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
for f in reply-footer.spec.ts env.mail.spec.ts; do
  pass_if "unit: $f ran" 'nocolor "$TMP/unit.out" | grep -q "$f"'
done
step "build (root)"            pnpm build
fi

if want 4; then
section "4. API E2E (docker up, TEST database + Redis)"
step "docker compose up (--wait healthy)" pnpm db:up
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 312; then SUMMARY+=("PASS  api e2e all passed, >= 312 ($VITEST_LINE)"); else SUMMARY+=("FAIL  api e2e -> $VITEST_LINE (need >= 312, all passed)"); fi
pass_if "e2e ran notifications-email" 'nocolor "$TMP/out" | grep -q "notifications-email.e2e-spec.ts"'
pass_if "no migration changed" '[ -z "$(git status --short $DBP/prisma)" ]'
fi

if want 5; then
section "5. RENDER SMOKE (built @alq/email, both footers)"
[ -f "$EML/dist/index.js" ] || (pnpm --filter @alq/email build >/dev/null 2>&1)
cat >"$TMP/smoke.mjs" <<'JS'
const { renderEmail } = await import(process.argv[2]);
const p = {
  guardianFirstName: 'Rosa', studentFirstName: 'Mateo', studentLastName: 'Quispe',
  siteName: 'Lima Centro', groupName: 'Sub-10 A', sessionDate: '2026-11-11', localTime: '16:05',
  status: 'PRESENT', debt: { hasOverdue: false, overdueCharges: 0, overdueAmount: '0.00' },
};
const appUrl = 'https://asistencia.example.pe';
const off = await renderEmail('ATTENDANCE_CONFIRMATION', p, { appUrl });
const on = await renderEmail('ATTENDANCE_CONFIRMATION', p, { appUrl, canReply: true });
const NO = 'no respondas a este mensaje';
const YES = 'le llegará a la academia';
console.log(`default: no-reply=${off.text.includes(NO)} reply=${off.text.includes(YES)}`);
console.log(`canReply: no-reply=${on.text.includes(NO) || on.html.includes(NO)} reply=${on.text.includes(YES) && on.html.includes(YES)}`);
JS
node "$TMP/smoke.mjs" "$ROOT/$EML/dist/index.js" >"$TMP/smoke.out" 2>&1; echo "[exit $?]"; cat "$TMP/smoke.out"
pass_if "built email: default says no respondas, canReply invites to reply (html + text)" 'grep -q "^default: no-reply=true reply=false$" "$TMP/smoke.out" && grep -q "^canReply: no-reply=false reply=true$" "$TMP/smoke.out"' "$(tr '\n' ' ' <"$TMP/smoke.out")"
fi

if want 6; then
section "6. STATIC SAFETY CHECKS"
pass_if "dispatcher: canReply comes only from MAIL_REPLY_TO" 'grep -q "canReply: Boolean(this.config.MAIL_REPLY_TO)" $API/src/infra/mail/mail-dispatcher.service.ts'
pass_if "the Reply-To address never reaches the email package (only a boolean)" '! grep -rnE "replyTo|replyAddress|MAIL_REPLY_TO *[:=]" $EML/src'
pass_if "B21-A fix 1: control characters rejected in MAIL_FROM name and MAIL_FROM_NAME" '[ "$(grep -c "CONTROL_CHARS.test(" $API/src/infra/config/env.schema.ts)" = 2 ]'
pass_if "railway.md §5 lists the shared-reputation mitigations (B21-A MEDIO-03)" 'grep -q "Corte por academia" docs/deploy/railway.md && grep -q "MAIL_PROVIDER=log" docs/deploy/railway.md'
pass_if "no template changed (footer through the context only)" 'git diff --quiet HEAD -- $EML/src/templates'
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
