#!/usr/bin/env bash
# =============================================================================
# B27 verification (branch guard: lefthook pre-push + CI job branch-guard), run by the HUMAN
# from the repo root AFTER applying B27:
#   bash scripts/verify-b27.sh 2>&1 | tee verify-b27.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code and for origin: the hook scenarios run in throwaway repositories
# under /tmp. Section 3 deletes build artifacts and reinstalls (frozen lockfile).
# =============================================================================
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
declare -a SUMMARY=()
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
want() { [[ $SECTIONS == *" $1 "* ]]; }
GUARD="node scripts/git/branch-guard.mjs"

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
add_pass() { SUMMARY+=("PASS  $1"); }
add_fail() { SUMMARY+=("FAIL  $1${2:+ -> $2}"); }
check() { if "$@" >/dev/null 2>&1; then add_pass "$LABEL"; else add_fail "$LABEL"; fi; }
run_cmd() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  set +e; bash -c "$*" >"$TMP/out" 2>&1; local code=$?; set -e
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
}

# ---------------------------------------------------------------------------
if want 1; then
section "1. FILES AND STATIC CHECKS"
for f in scripts/git/branch-guard.mjs scripts/git/branch-guard-lib.mjs scripts/git/branch-guard.test.mjs \
  docs/modules/b27-branch-guard.md; do
  LABEL="exists: $f"; check test -s "$f"
done
for f in scripts/git/*.mjs; do
  n=$(wc -l <"$f"); [ "$n" -lt 300 ] && add_pass "$f < 300 lines ($n)" || add_fail "$f < 300 lines" "$n"
done
LABEL="lefthook.yml: pre-push branch-guard with stdin"; check bash -c "grep -q '^pre-push:' lefthook.yml && grep -q 'node scripts/git/branch-guard.mjs pre-push {1}' lefthook.yml && grep -q 'use_stdin: true' lefthook.yml"
LABEL="lefthook.yml: pre-commit biome kept"; check grep -q 'pnpm biome check --no-errors-on-unmatched' lefthook.yml
LABEL="ci.yml: job branch-guard (full history, tests + ci mode)"; check bash -c "grep -q '^  branch-guard:' .github/workflows/ci.yml && grep -q 'fetch-depth: 0' .github/workflows/ci.yml && grep -q 'node --test scripts/git/branch-guard.test.mjs' .github/workflows/ci.yml && grep -q 'node scripts/git/branch-guard.mjs ci' .github/workflows/ci.yml"
LABEL="ci.yml: triggers unchanged (main + academia/**, PR main)"; check bash -c "grep -qE 'branches: \[main, \"academia/\*\*\"\]' .github/workflows/ci.yml && grep -A1 'pull_request:' .github/workflows/ci.yml | grep -q 'branches: \[main\]'"
LABEL="ci.yml: still read-only token"; check bash -c "grep -A1 '^permissions:' .github/workflows/ci.yml | grep -q 'contents: read'"
LABEL="hook installed in this clone (.git/hooks/pre-push from lefthook)"; check bash -c "f=\"\$(git rev-parse --git-path hooks/pre-push)\"; test -x \"\$f\" && grep -qi lefthook \"\$f\""
LABEL="ARQUITECTURA v2.49 + decision 58 + roadmap B27"; check bash -c "grep -q 'Versión 2.49' docs/ARQUITECTURA.md && grep -q 'Cambios v2.49 (B27)' docs/ARQUITECTURA.md && grep -q '^58\. \*\*Guardia de ramas' docs/ARQUITECTURA.md && grep -q '^| \*\*B27\*\* |' docs/ARQUITECTURA.md"
LABEL="AGENTS.md + modules README + runbook + BRANDING mention B27"; check bash -c "grep -q 'Branch guard (B27' AGENTS.md && grep -q 'b27-branch-guard.md' docs/modules/README.md && grep -q 'Guardia de ramas (B27' docs/deploy/primera-instalacion.md && grep -q 'B27' docs/BRANDING.md"
LABEL="runbook: academy branch deleted from the GitHub web"; check grep -q 'desde la web (\*Branches\*' docs/deploy/primera-instalacion.md
LABEL="no API, web, database, email, shared, dependency or lockfile changes"; check git diff --quiet HEAD -- apps packages package.json pnpm-lock.yaml turbo.json pnpm-workspace.yaml biome.json
LABEL="no .env tracked"; check bash -c "[ -z \"\$(git ls-files | grep '\.env$' | grep -v '\.example$' || true)\" ]"
allowed='^(\.github/workflows/ci\.yml|AGENTS\.md|lefthook\.yml|docs/ARQUITECTURA\.md|docs/BRANDING\.md|docs/deploy/primera-instalacion\.md|docs/modules/README\.md|docs/modules/b27-branch-guard\.md|scripts/git/branch-guard(-lib)?\.mjs|scripts/git/branch-guard\.test\.mjs|scripts/verify-b27\.sh|b27(-fix[0-9]+)?\.patch|apply-b27(-fix[0-9]+)?\.sh|verify-b27\.log|security-audit-b27\.md)$'
others="$(git status --porcelain --untracked-files=all | sed -E 's/^.. //; s/^"(.*)"$/\1/' | grep -vE "$allowed" || true)"
[ -z "$others" ] && add_pass "only B27 files changed" || add_fail "only B27 files changed" "$(echo "$others" | tr '\n' ' ')"
fi

# ---------------------------------------------------------------------------
if want 2; then
section "2. BEHAVIOR (scenario tests + real git pushes to a throwaway origin)"
run_cmd "branch-guard.test.mjs (node --test)" "node --test scripts/git/branch-guard.test.mjs"
grep -qE '^(# |ℹ )pass 15$' "$TMP/out" && add_pass "15 scenarios passed" || add_fail "15 scenarios passed" "$(grep -E '^# (pass|fail)' "$TMP/out" | tr '\n' ' ')"

set +e; $GUARD >/dev/null 2>&1; c=$?; set -e
[ "$c" = 2 ] && add_pass "no mode -> usage, exit 2" || add_fail "no mode -> exit 2" "exit $c"
set +e; $GUARD pre-push </dev/null >/dev/null 2>&1; c=$?; set -e
[ "$c" = 2 ] && add_pass "pre-push without remote -> exit 2" || add_fail "pre-push without remote -> exit 2" "exit $c"

# This clone, as it is now: pushing main as is must pass (same tip as origin/main).
git fetch -q origin main || true
if git rev-parse -q --verify refs/remotes/origin/main >/dev/null; then
  O="$(git rev-parse refs/remotes/origin/main)"
  set +e; printf 'refs/heads/main %s refs/heads/main %s\n' "$O" "$O" | $GUARD pre-push origin >"$TMP/self" 2>&1; c=$?; set -e
  [ "$c" = 0 ] && add_pass "this repo: main at origin/main -> PASS" || add_fail "this repo: main -> PASS" "$(tr '\n' ' ' <"$TMP/self")"
else
  add_fail "this repo: origin/main not found (git fetch origin)"
fi

# Real hook: lefthook from this repo, installed in a throwaway clone of a throwaway bare origin.
LH="$ROOT/node_modules/.bin/lefthook"
if [ ! -x "$LH" ]; then
  add_fail "lefthook binary (pnpm install first)" "$LH"
else
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 LEFTHOOK_BIN="$LH"
  export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
  H="$TMP/hook"; mkdir -p "$H"
  git init -q --bare -b main "$H/origin.git"
  git clone -q "$H/origin.git" "$H/dev" 2>/dev/null
  (
    cd "$H/dev"
    git switch -q -c main
    mkdir -p scripts/git packages/shared/src apps/api
    cp "$ROOT"/scripts/git/branch-guard*.mjs scripts/git/
    sed -n '/^pre-push:/,$p' "$ROOT/lefthook.yml" > lefthook.yml
    echo a > packages/shared/src/brand.ts; echo 1 > apps/api/x
    git add -A && git commit -qm init && git push -q origin main
    "$LH" install >/dev/null 2>&1
  )
  remote_tip() { git -C "$H/dev" ls-remote "$H/origin.git" "refs/heads/$1" | cut -c1-40; }
  push() { set +e; git -C "$H/dev" push "$@" >"$TMP/push" 2>&1; PUSH_EXIT=$?; set -e; }

  ( cd "$H/dev" && echo 2 > apps/api/x && git commit -qam two ); push origin main
  [ "$PUSH_EXIT" = 0 ] && [ "$(remote_tip main)" = "$(git -C "$H/dev" rev-parse HEAD)" ] \
    && add_pass "hook: fast-forward of main pushed" || add_fail "hook: fast-forward of main" "$(tail -3 "$TMP/push" | tr '\n' ' ')"

  before="$(remote_tip main)"
  ( cd "$H/dev" && git reset -q --hard HEAD~1 && echo 3 > apps/api/x && git commit -qam three ); push --force origin main
  [ "$PUSH_EXIT" != 0 ] && [ "$(remote_tip main)" = "$before" ] && grep -q 'reescribe el historial' "$TMP/push" \
    && add_pass "hook: git push --force to main blocked (origin unchanged)" || add_fail "hook: --force blocked" "$(tail -3 "$TMP/push" | tr '\n' ' ')"

  push origin --delete main
  [ "$PUSH_EXIT" != 0 ] && [ "$(remote_tip main)" = "$before" ] \
    && add_pass "hook: deleting main blocked" || add_fail "hook: deleting main blocked"

  ( cd "$H/dev" && git fetch -q origin && git reset -q --hard origin/main && git switch -q -c academia/ensayo \
    && echo b > packages/shared/src/brand.ts && git commit -qam brand ); push -u origin academia/ensayo
  [ "$PUSH_EXIT" = 0 ] && [ -n "$(remote_tip academia/ensayo)" ] \
    && add_pass "hook: academy branch with brand only pushed" || add_fail "hook: brand-only branch" "$(tail -3 "$TMP/push" | tr '\n' ' ')"

  abefore="$(remote_tip academia/ensayo)"
  ( cd "$H/dev" && echo 9 > apps/api/x && git commit -qam hack ); push origin academia/ensayo
  [ "$PUSH_EXIT" != 0 ] && [ "$(remote_tip academia/ensayo)" = "$abefore" ] && grep -q 'fuera de la marca' "$TMP/push" \
    && add_pass "hook: academy branch with apps/api change blocked" || add_fail "hook: outside change blocked" "$(tail -3 "$TMP/push" | tr '\n' ' ')"

  ( cd "$H/dev" && git reset -q --hard HEAD~1 && git switch -q main && git reset -q --hard origin/main \
    && git merge -q --no-ff --no-edit origin/academia/ensayo ); push origin main
  [ "$PUSH_EXIT" != 0 ] && [ "$(remote_tip main)" = "$before" ] && grep -q 'rama academia/ensayo' "$TMP/push" \
    && add_pass "hook: merging an academy branch into main blocked" || add_fail "hook: merge into main blocked" "$(tail -3 "$TMP/push" | tr '\n' ' ')"
  unset GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM LEFTHOOK_BIN
fi
fi

# ---------------------------------------------------------------------------
if want 3; then
section "3. DEFINITION OF DONE (clean state, root)"
run_cmd "clean build artifacts" "rm -rf apps/*/.next apps/*/dist packages/*/dist .turbo apps/*/.turbo packages/*/.turbo && echo cleaned"
run_cmd "pnpm install --frozen-lockfile" "pnpm install --frozen-lockfile"
run_cmd "lint (root, includes scripts/git)" "pnpm lint"
run_cmd "typecheck (root)" "pnpm typecheck"
set +e; pnpm test >"$TMP/test.out" 2>&1; code=$?; set -e
tail -n 40 "$TMP/test.out"; record "test (root)" "$code"
run_cmd "build (root)" "pnpm build"
LABEL="hook still installed after pnpm install"; check bash -c "grep -qi lefthook \"\$(git rev-parse --git-path hooks/pre-push)\""
fi

# ---------------------------------------------------------------------------
if want 4; then
section "4. SECURITY STATIC CHECKS"
LABEL="git runs without a shell (execFileSync only)"; check bash -c "! grep -nE 'execSync\(|exec\(|spawn\(.*shell|shell: *true' scripts/git/branch-guard.mjs scripts/git/branch-guard-lib.mjs"
LABEL="guard never writes to the repo (no push/commit/reset/update-ref/branch -D/fetch)"; check bash -c "! grep -nE \"git\\(\\[ *'(push|commit|reset|update-ref|fetch|checkout|switch|tag|rebase|branch)'|'-D'|'--force'\" scripts/git/branch-guard.mjs scripts/git/branch-guard-lib.mjs"
LABEL="guard has no network or file writes"; check bash -c "! grep -nE 'fetch\(|https?://|writeFile|appendFile|rmSync|unlink' scripts/git/branch-guard.mjs scripts/git/branch-guard-lib.mjs"
LABEL="CI job uses no secrets"; check bash -c "! sed -n '/^  branch-guard:/,/^  [a-z0-9-]*:\$/p' .github/workflows/ci.yml | grep -q 'secrets\.'"
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL' || true)"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
