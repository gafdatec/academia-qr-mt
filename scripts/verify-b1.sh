#!/usr/bin/env bash
# =============================================================================
# B1 verification — run by the HUMAN from the repo root (not by the agent):
#   bash scripts/verify-b1.sh 2>&1 | tee verify-b1.log
# Read-only for source code. It only deletes build artifacts and node_modules.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()

section() { printf '\n==================== %s ====================\n' "$*"; }

# step <label> <command...> : runs, shows last 30 lines, records PASS/FAIL
step() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  # turbo exits 0 when no task ran; pnpm --filter exits 0 when nothing matched -> treat both as failures
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched|None of the selected packages has a' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  if [ "$code" -eq 0 ]; then SUMMARY+=("PASS  $label"); else SUMMARY+=("FAIL  $label (exit $code)"); fi
  return 0
}

show() { printf '\n--- %s\n' "$1"; if [ -f "$1" ]; then cat "$1"; else echo "(missing)"; fi; }

section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)"
echo "which -a pnpm:"; which -a pnpm || true
echo "pnpm -v (inside repo): $(pnpm -v 2>&1)"
echo "pnpm -v (outside repo): $(cd /tmp && pnpm -v 2>&1)"
echo "corepack: $(corepack --version 2>&1 || echo n/a)"
echo "docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo "gh: $(gh --version 2>&1 | head -1)"
echo; git log --oneline -5; echo; git status --short

section "2. INVENTORY (must be exactly one of each, at the root)"
find . \( -name pnpm-workspace.yaml -o -name pnpm-lock.yaml -o -name package-lock.json -o -name yarn.lock -o -name .npmrc \) \
  -not -path '*/node_modules/*' -not -path './.git/*' -not -path './.agents/*'
echo; grep -n '"packageManager"' package.json apps/*/package.json packages/*/package.json || true

section "3. KEY CONFIG FILES (actual content)"
for f in biome.json pnpm-workspace.yaml turbo.json package.json apps/web/package.json apps/web/next.config.ts \
         apps/web/tsconfig.json apps/api/package.json packages/database/package.json .github/workflows/ci.yml; do
  show "$f"
done
echo; git diff --stat

section "4. CLEAN STATE"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated
echo "cleaned"

section "5. PIPELINE (from the ROOT)"
step "install"                 pnpm install
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root)"             pnpm test
step "api test:e2e"            pnpm --filter @alq/api --fail-if-no-match test:e2e
step "build (root)"            pnpm build

section "6. WEB TYPECHECK FROM ITS OWN FOLDER (must not install anything)"
( cd apps/web && pnpm run typecheck ) >"$TMP/web" 2>&1; code=$?
tail -n 15 "$TMP/web"; echo "[exit $code]"
if [ "$code" -eq 0 ] && ! grep -qi "installing dependencies" "$TMP/web"; then SUMMARY+=("PASS  web typecheck from apps/web"); else SUMMARY+=("FAIL  web typecheck from apps/web"); fi

section "7. DOCKER + DATABASE"
step "docker compose up (--wait healthy)" pnpm db:up
pnpm db:ps
step "db:ping"                 pnpm --filter @alq/database --fail-if-no-match db:ping
if printf '%s\n' "${SUMMARY[@]}" | grep -qE '^FAIL  (docker|db:ping)'; then pnpm db:logs; fi

section "8. DEV SERVERS + HEALTH"
setsid pnpm dev >"$TMP/dev" 2>&1 &
DEV_PID=$!
api=""; web=""
for _ in $(seq 1 60); do
  api="$(curl -s --max-time 2 http://localhost:4000/api/v1/health || true)"
  web="$(curl -s --max-time 2 http://localhost:3000/api/v1/health || true)"
  if echo "$api" | grep -q '"status":"ok"' && echo "$web" | grep -q '"status":"ok"'; then break; fi
  sleep 2
done
echo "api:  $api"; echo "web:  $web"
kill -TERM -- "-$DEV_PID" 2>/dev/null || kill "$DEV_PID" 2>/dev/null
sleep 2
if echo "$api" | grep -q '"status":"ok"'; then SUMMARY+=("PASS  api health :4000"); else SUMMARY+=("FAIL  api health :4000"); grep '@alq/api' "$TMP/dev" | tail -n 40; fi
if echo "$web" | grep -q '"status":"ok"'; then SUMMARY+=("PASS  web→api rewrite :3000"); else SUMMARY+=("FAIL  web→api rewrite :3000"); fi

section "9. GITHUB ACTIONS"
gh api repos/gafdatec/academia-qr/actions/permissions 2>&1
gh api repos/gafdatec/academia-qr/actions/workflows --jq '.workflows[] | {name,path,state}' 2>&1
gh run list --limit 5 2>&1

section "10. SAFETY"
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
if [ -z "$tracked_env" ]; then SUMMARY+=("PASS  no .env tracked"); else SUMMARY+=("FAIL  .env tracked: $tracked_env"); fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
